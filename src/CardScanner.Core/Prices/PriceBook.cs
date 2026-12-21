using System.Globalization;
using System.Text.Json;
using CardScanner.Core.Catalog;
using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Prices;

/// <summary>One seller's price for a printing, per finish.</summary>
public sealed record SellerPrice(decimal? Nonfoil, decimal? Foil, decimal? Etched, string Currency = "USD")
{
    /// <summary>The finish asked for, else the nearest sensible one.</summary>
    public decimal? Pick(string? finish) => finish switch
    {
        "foil" => Foil ?? Nonfoil, "etched" => Etched ?? Foil ?? Nonfoil, _ => Nonfoil ?? Foil,
    };

    /// <summary>In US dollars; null when it's in euros and there is no rate.</summary>
    public decimal? Usd(string? finish, decimal? usdPerEur) =>
        Pick(finish) is not { } v ? null : Currency != "EUR" ? v : usdPerEur is { } r ? Math.Round(v * r, 2) : null;
}

/// <summary>Every seller's price for one card at the moment it was scanned, and which one counts. The same record the
/// machine keeps (machine/sorter/pricing.py), so all of them can be exported later.</summary>
public sealed record PriceSnapshot(DateTime Time, string Source, IReadOnlyList<string> AverageOf, decimal? UsdPerEur,
                                   IReadOnlyDictionary<string, SellerPrice> BySource)
{
    public decimal? Of(string source, string? finish) => BySource.TryGetValue(source, out var p) ? p.Usd(finish, UsdPerEur) : null;

    /// <summary>The mean over the chosen sellers that have a price.</summary>
    public decimal? Average(string? finish)
    {
        var have = AverageOf.Select(s => Of(s, finish)).OfType<decimal>().ToList();
        return have.Count > 0 ? Math.Round(have.Average(), 2) : null;
    }

    public decimal? Marked(string? finish) => Source == PriceBook.AverageKey ? Average(finish) : Of(Source, finish);
}

public sealed record PriceUpdate(int CardKingdom, int ManaPool, decimal? UsdPerEur);

/// <summary>
/// Other sellers' prices, kept in prices.sqlite by Scryfall id. TCGplayer's market price comes with the card database;
/// Card Kingdom and Mana Pool publish whole price lists (downloaded); Cardmarket (euros) is looked up per card at
/// Scryfall. A seller that can't be reached just has no price: nothing here ever stops a scan.
/// </summary>
public sealed class PriceBook(string path, HttpClient http)
{
    public const string AverageKey = "average", Default = "tcgplayer";
    public static readonly (string Key, string Name)[] Sources =
        [("tcgplayer", "TCGplayer"), ("cardkingdom", "Card Kingdom"), ("cardmarket", "Cardmarket"), ("manapool", "Mana Pool")];
    public static string NameOf(string key) => key == AverageKey ? "Average" : Sources.FirstOrDefault(s => s.Key == key).Name ?? "";

    private static readonly TimeSpan Fresh = TimeSpan.FromDays(1);
    private readonly Lock _gate = new();
    private DateTime _offlineUntil;

    private SqliteConnection Open()
    {
        var con = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        con.Open();
        using var c = con.CreateCommand();
        c.CommandText = """
            CREATE TABLE IF NOT EXISTS prices (id TEXT, source TEXT, nonfoil REAL, foil REAL, etched REAL, currency TEXT, updated REAL, PRIMARY KEY (id, source));
            CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT, updated REAL);
            """;
        c.ExecuteNonQuery();
        return con;
    }

    private static double Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();

    // ---------------------------------------------------------------- reading
    private Dictionary<string, (SellerPrice Price, double Updated)> Entries(string id)
    {
        var found = new Dictionary<string, (SellerPrice, double)>();
        if (!File.Exists(path)) return found;
        lock (_gate)
        {
            using var con = Open();
            using var c = con.CreateCommand();
            c.CommandText = "SELECT source, nonfoil, foil, etched, currency, updated FROM prices WHERE id = $id";
            c.Parameters.AddWithValue("$id", id);
            using var r = c.ExecuteReader();
            decimal? D(int i) => r.IsDBNull(i) ? null : Math.Round((decimal)r.GetDouble(i), 2);
            while (r.Read()) found[r.GetString(0)] = (new SellerPrice(D(1), D(2), D(3), r.GetString(4)), r.GetDouble(5));
        }
        return found;
    }

    private (string Value, double Updated)? Meta(string key)
    {
        if (!File.Exists(path)) return null;
        lock (_gate)
        {
            using var con = Open();
            using var c = con.CreateCommand();
            c.CommandText = "SELECT v, updated FROM meta WHERE k = $k";
            c.Parameters.AddWithValue("$k", key);
            using var r = c.ExecuteReader();
            return r.Read() ? (r.GetString(0), r.GetDouble(1)) : null;
        }
    }

    /// <summary>US dollars per euro; null if it was never fetched.</summary>
    public decimal? Rate => Meta("usdPerEur") is { } m && decimal.TryParse(m.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var r) && r > 0 ? r : null;
    /// <summary>When the price lists were last downloaded.</summary>
    public DateTime? Updated => Meta("lists") is { } m ? DateTimeOffset.FromUnixTimeSeconds((long)m.Updated).LocalDateTime : null;

    public PriceSnapshot Snapshot(CardInfo card, string source, IReadOnlyList<string> averageOf)
    {
        var by = Entries(card.Id).Where(e => e.Key != Default).ToDictionary(e => e.Key, e => e.Value.Price);
        by[Default] = new SellerPrice(card.PriceUsd, card.PriceUsdFoil, card.PriceUsdEtched);
        var known = averageOf.Where(a => Sources.Any(s => s.Key == a)).ToList();
        return new PriceSnapshot(DateTime.Now, source == AverageKey || Sources.Any(s => s.Key == source) ? source : Default,
            known.Count > 0 ? known : [.. Sources.Select(s => s.Key)], Rate, by);
    }

    // ---------------------------------------------------------------- writing
    public int Put(IEnumerable<(string Id, decimal? Nonfoil, decimal? Foil, decimal? Etched)> rows, string source, string currency = "USD")
    {
        lock (_gate)
        {
            using var con = Open();
            using var tx = con.BeginTransaction();
            using var c = con.CreateCommand();
            c.Transaction = tx;
            c.CommandText = "INSERT OR REPLACE INTO prices VALUES ($id, $s, $n, $f, $e, $c, $t)";
            foreach (var p in new[] { "$id", "$n", "$f", "$e" }) c.Parameters.Add(new SqliteParameter(p, null));
            c.Parameters.AddWithValue("$s", source);
            c.Parameters.AddWithValue("$c", currency);
            c.Parameters.AddWithValue("$t", Now);
            static object V(decimal? d) => d is > 0 ? (double)d : DBNull.Value;
            int n = 0;
            foreach (var r in rows)
            {
                (c.Parameters["$id"].Value, c.Parameters["$n"].Value, c.Parameters["$f"].Value, c.Parameters["$e"].Value) = (r.Id, V(r.Nonfoil), V(r.Foil), V(r.Etched));
                n += c.ExecuteNonQuery();
            }
            tx.Commit();
            return n;
        }
    }

    public void PutMeta(string key, string value)
    {
        lock (_gate)
        {
            using var con = Open();
            using var c = con.CreateCommand();
            c.CommandText = "INSERT OR REPLACE INTO meta VALUES ($k, $v, $t)";
            c.Parameters.AddWithValue("$k", key);
            c.Parameters.AddWithValue("$v", value);
            c.Parameters.AddWithValue("$t", Now);
            c.ExecuteNonQuery();
        }
    }

    // ---------------------------------------------------------------- fetching
    private async Task<JsonDocument> GetAsync(string url, TimeSpan timeout, CancellationToken ct)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limit.CancelAfter(timeout);
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Add("User-Agent", "SchmidtTCG/1.0");
        req.Headers.Add("Accept", "application/json");
        using var resp = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, limit.Token);
        resp.EnsureSuccessStatusCode();
        await using var s = await resp.Content.ReadAsStreamAsync(limit.Token);
        return await JsonDocument.ParseAsync(s, cancellationToken: limit.Token);
    }

    private static bool Expected(Exception ex) =>
        ex is HttpRequestException or OperationCanceledException or JsonException or IOException or KeyNotFoundException or InvalidOperationException or SqliteException;

    /// <summary>Cardmarket's price for one card, unless a price from today is already here. Gives up after 2 seconds, and
    /// after a failure doesn't try again for 5 minutes, so scanning offline doesn't wait on it.</summary>
    public async Task LookUpCardmarketAsync(string id, CancellationToken ct = default)
    {
        if (!Guid.TryParse(id, out _) || DateTime.UtcNow < _offlineUntil) return;
        try
        {
            if (Entries(id).TryGetValue("cardmarket", out var e) && Now - e.Updated < Fresh.TotalSeconds) return;
            using var doc = await GetAsync($"https://api.scryfall.com/cards/{id}", TimeSpan.FromSeconds(2), ct);
            var p = doc.RootElement.GetProperty("prices");
            Put([(id, Number(p, "eur"), Number(p, "eur_foil"), Number(p, "eur_etched"))], "cardmarket", "EUR");
        }
        catch (Exception ex) when (Expected(ex)) { _offlineUntil = DateTime.UtcNow.AddMinutes(5); }
    }

    /// <summary>Downloads the price lists and today's euro rate. Each can fail on its own (0 / null).</summary>
    public async Task<PriceUpdate> UpdateAsync(CancellationToken ct = default)
    {
        async Task<int> List(string url, string source, Func<JsonElement, List<(string, decimal?, decimal?, decimal?)>> read)
        {
            try
            {
                using var doc = await GetAsync(url, TimeSpan.FromMinutes(2), ct);
                return Put(read(doc.RootElement), source);
            }
            catch (Exception ex) when (Expected(ex)) { return 0; }
        }
        async Task<decimal?> Euro()
        {
            try
            {
                using var doc = await GetAsync("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD", TimeSpan.FromSeconds(10), ct);
                var r = doc.RootElement.GetProperty("rates").GetProperty("USD").GetDecimal();
                PutMeta("usdPerEur", r.ToString(CultureInfo.InvariantCulture));
                return r;
            }
            catch (Exception ex) when (Expected(ex)) { return null; }
        }
        var ck = Task.Run(() => List("https://api.cardkingdom.com/api/v2/pricelist", "cardkingdom", ReadCardKingdom), ct);
        var mp = Task.Run(() => List("https://manapool.com/api/v1/prices/singles", "manapool", ReadManaPool), ct);
        var eur = Euro();
        await Task.WhenAll(ck, mp, eur);
        if (ck.Result > 0 || mp.Result > 0) PutMeta("lists", "1");
        return new PriceUpdate(ck.Result, mp.Result, eur.Result);
    }

    private static decimal? Number(JsonElement e, string name) => !e.TryGetProperty(name, out var v) ? null : v.ValueKind switch
    {
        JsonValueKind.Number => v.GetDecimal(),
        JsonValueKind.String when decimal.TryParse(v.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) => d,
        _ => null,
    };
    private static string Text(JsonElement e, string name) => e.TryGetProperty(name, out var v) ? v.ToString() : "";
    private static IEnumerable<JsonElement> Rows(JsonElement root) =>
        root.ValueKind == JsonValueKind.Array ? root.EnumerateArray() : root.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Array ? d.EnumerateArray() : [];

    /// <summary>One row per finish ("is_foil": "true"), put together per printing; the cheapest of several wins.</summary>
    internal static List<(string, decimal?, decimal?, decimal?)> ReadCardKingdom(JsonElement root)
    {
        var all = new Dictionary<string, (decimal? N, decimal? F)>();
        foreach (var e in Rows(root))
        {
            if (Text(e, "scryfall_id") is not { Length: > 0 } id || Number(e, "price_retail") is not (> 0 and var p)) continue;
            var have = all.GetValueOrDefault(id);
            static decimal Low(decimal? a, decimal b) => a is { } x && x < b ? x : b;
            all[id] = Text(e, "is_foil").ToLowerInvariant() is "true" or "1" or "yes" ? (have.N, Low(have.F, p)) : (Low(have.N, p), have.F);
        }
        return [.. all.Select(x => (x.Key, x.Value.N, x.Value.F, (decimal?)null))];
    }

    internal static List<(string, decimal?, decimal?, decimal?)> ReadManaPool(JsonElement root) =>
        [.. Rows(root).Where(e => Text(e, "scryfall_id").Length > 0).Select(e => (Text(e, "scryfall_id"),
            Number(e, "price_cents") / 100, Number(e, "price_cents_foil") / 100, Number(e, "price_cents_etched") / 100))];
}
