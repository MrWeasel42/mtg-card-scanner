using System.Globalization;
using System.Text;
using System.Text.Json;
using CardScanner.Core.Catalog;
using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Collection;

/// <summary>One line of the collection: a printing in one finish, condition, store and location, with a quantity.</summary>
public sealed record InventoryItem(long Id, string CardId, string Name, string SetCode, string SetName, string Number, string Rarity,
    string Finish, string Condition, string Lang, int Qty, decimal? Price, string Store, string Location, IReadOnlyList<string> Tags,
    string AddedAt, string SessionName, string Note, bool Altered, bool Misprint, string ImageUrl,
    bool Signed = false, string SignedBy = "", string Grade = "");

/// <summary>Which lines: blank / null = any. The same filters as the machine app's collection page.</summary>
public sealed record InventoryFilter
{
    public string Text { get; init; } = "";
    public string? Set { get; init; }
    public string? Rarity { get; init; }
    public string? Finish { get; init; }
    public string? Condition { get; init; }
    public string? Store { get; init; }
    public string? Location { get; init; }
    public string? Lang { get; init; }
    public string? Tag { get; init; }
    public string? Type { get; init; }
    /// <summary>graded, signed, altered or misprint.</summary>
    public string? Special { get; init; }
    /// <summary>W, U, B, R, G (several = all of them), C (colorless, not a land) or L (lands).</summary>
    public string? Color { get; init; }
    public decimal? MinPrice { get; init; }
    public decimal? MaxPrice { get; init; }
    public IReadOnlyCollection<long>? Ids { get; init; }

    /// <summary>Nothing narrowed down: it would pick the whole collection.</summary>
    public bool IsEverything => string.IsNullOrWhiteSpace(Text) && MinPrice is null && MaxPrice is null && Ids is null
        && new[] { Set, Rarity, Finish, Condition, Store, Location, Lang, Tag, Type, Color, Special }.All(string.IsNullOrEmpty);
}

/// <summary>What a bulk edit does. Null = leave as is.</summary>
public sealed record InventoryChanges
{
    public string? Condition { get; init; }
    public string? Finish { get; init; }
    public string? Store { get; init; }
    public string? Location { get; init; }
    public int? Qty { get; init; }
    public decimal? PriceSet { get; init; }
    public decimal? PriceFactor { get; init; }
    public string AddTags { get; init; } = "";
    public string RemoveTags { get; init; } = "";
    public bool? Signed { get; init; }
    /// <summary>Who signed it; goes with Signed.</summary>
    public string SignedBy { get; init; } = "";
    public bool IsNothing => this == new InventoryChanges();
}

/// <summary>IsClose: nothing matched the search text as typed, so these are the closest card names.</summary>
public sealed record InventoryPage(List<InventoryItem> Items, int Lines, int Cards, decimal Value, bool IsClose = false);
public sealed record InventoryFacets(List<string> Stores, List<string> Locations, List<string> Sets, List<string> Tags,
    List<string> Conditions, List<string> Finishes, List<string> Langs);
/// <summary>Basics: cheap basic lands that were left out (see BasicLands).</summary>
public sealed record CommitResult(int Added, int NeedsReview, int Basics = 0, int Proxies = 0);
/// <summary>A collection line ready for the export formats.</summary>
public sealed record InventoryExportRow(CardInfo Card, string Finish, string Condition, bool Altered, bool Misprint, int Qty,
    string Location = "", string LocationKind = "box", bool Signed = false, string SignedBy = "");

/// <summary>
/// The collection: every card you've added from a session, kept between sessions (data folder\inventory.sqlite). The
/// same table and behavior as the machine app's inventory.py: the same card (printing, finish, condition, language,
/// store and location) is one line with a quantity.
/// </summary>
public sealed partial class Inventory : IDisposable
{
    private readonly SqliteConnection _con;

    /// <summary>Something was added, edited or deleted on this PC (not by the cloud sync). Any thread.</summary>
    public static event Action? Changed;

    private static readonly Dictionary<string, string> Sorts = new()
    {
        ["name"] = "name COLLATE NOCASE", ["price"] = "price", ["added"] = "added_at", ["set"] = "set_code COLLATE NOCASE, number",
        ["qty"] = "qty", ["value"] = "price * qty", ["rarity"] = "rarity",
    };

    public Inventory(string path)
    {
        _con = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        _con.Open();
        // not deterministic: a new catalog can bring new alternate names
        _con.CreateFunction("card_rank", (string? name, string? set, string? number, string? q) => NameSearch.CardRank(name ?? "", set, number, q ?? ""));
        _con.CreateFunction("alt_name", (string? set, string? number) => NameSearch.AltOf(set, number));
        _con.CreateFunction("listed_basic", (string? set, string? number) => BasicLands.Listed(set, number));
        Run("""
            CREATE TABLE IF NOT EXISTS items (
                id INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT, name TEXT, set_code TEXT, set_name TEXT, number TEXT,
                rarity TEXT, colors TEXT, type_line TEXT, mana_value REAL, finish TEXT, condition TEXT, lang TEXT,
                qty INTEGER, price REAL, store TEXT DEFAULT '', location TEXT DEFAULT '', tags TEXT DEFAULT '',
                added_at TEXT, updated_at TEXT, session_id TEXT, session_name TEXT, note TEXT DEFAULT '',
                altered INTEGER DEFAULT 0, misprint INTEGER DEFAULT 0, card_json TEXT);
            CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);
            CREATE INDEX IF NOT EXISTS idx_items_card ON items(card_id);
            """, []);
        PrepareCloud();
    }

    public void Dispose() => _con.Dispose();

    // ---------------------------------------------------------------- helpers
    private static string Now() => DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture);

    /// <summary>"bulk, box1; Bulk" → ["bulk", "box1"].</summary>
    public static List<string> SplitTags(string? text)
    {
        var list = new List<string>();
        foreach (var t in (text ?? "").Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            if (!list.Contains(t, StringComparer.OrdinalIgnoreCase)) list.Add(t);
        return list;
    }

    private SqliteCommand Command(string sql, IReadOnlyList<object?> args, SqliteTransaction? tx = null)
    {
        var c = _con.CreateCommand();
        c.Transaction = tx;
        c.CommandText = sql;
        for (int i = 0; i < args.Count; i++)
            c.Parameters.AddWithValue("$" + (i + 1), args[i] switch { null => DBNull.Value, decimal d => (double)d, var v => v });
        return c;
    }

    private int Run(string sql, IReadOnlyList<object?> args, SqliteTransaction? tx = null)
    {
        using var c = Command(sql, args, tx);
        return c.ExecuteNonQuery();
    }

    private static string Str(SqliteDataReader r, int i) => r.IsDBNull(i) ? "" : r.GetString(i);
    private static decimal? Dec(SqliteDataReader r, int i) => r.IsDBNull(i) ? null : Math.Round((decimal)r.GetDouble(i), 2);

    // ---------------------------------------------------------------- adding
    /// <summary>Adds the session's usable cards: not marked wrong or "printing not listed", not still waiting for
    /// review. Cards added before are skipped, so it is safe to run twice. Marks the added cards as committed; the
    /// caller saves the session. Cheap basic lands are left out (see BasicLands), unless they go in a deck's box. Proxies only go on the list of proxies (see QueueProxies). A bin with a binder of its own (<paramref name="bins"/>) puts its cards there.
    /// <paramref name="from"/>: the pack or box they came out of.</summary>
    public CommitResult Commit(IReadOnlyList<SessionCard> cards, string sessionId, string sessionName, string store = "",
                               string location = "", string tags = "", CardScanner.Core.Sorting.BinSetup? bins = null,
                               OpenedBox? from = null)
    {
        store = store.Trim();
        location = location.Trim();
        var tagList = SplitTags(tags);
        int waiting = 0, basics = 0;
        var rule = Basics;
        var deckBoxes = Binders().Where(b => b.Kind == "deckbox").Select(b => b.Name.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var added = new List<SessionCard>();
        var proxies = new List<SessionCard>();
        using (var tx = _con.BeginTransaction())
        {
            foreach (var c in cards)
            {
                if (c.Committed || c.Card is null || c.LeftOut) continue;
                if (c.WaitsForReview) { waiting++; continue; }
                if (c.Proxy) { proxies.Add(c); continue; }
                var place = bins?.TargetOf(c.Bin)?.Name.Trim() ?? location;
                if (BasicLands.StaysOut(c, rule) && !deckBoxes.Contains(place)) { basics++; continue; }
                AddOne(c, store, place, tagList, sessionId, sessionName, from, tx);
                added.Add(c);
            }
            QueueWished(added, tx, c => bins?.TargetOf(c.Bin)?.Name.Trim() ?? location);
            QueueProxies(proxies, tx);
            tx.Commit();
        }
        foreach (var c in added.Concat(proxies)) c.Committed = true;             // only once they're really stored
        if (added.Count + proxies.Count > 0) Changed?.Invoke();
        return new CommitResult(added.Count, waiting, basics, proxies.Count);
    }

    private void AddOne(SessionCard c, string store, string location, List<string> tags, string sid, string sname, OpenedBox? from, SqliteTransaction tx)
    {
        var card = c.Card!;
        using (var find = Command("SELECT id, tags FROM items WHERE card_id = $1 AND finish = $2 AND condition = $3 AND lang = $4 " +
                                  "AND store = $5 AND location = $6 AND altered = $7 AND misprint = $8 " +
                                  "AND COALESCE(signed, 0) = $9 AND COALESCE(signed_by, '') = $10 COLLATE NOCASE " +
                                  "AND grade IS NULL " +                                  // a card in a slab is its own line
                                  "AND COALESCE(for_trade, 0) = 0 " +                     // nor does a new card go up for trade by itself
                                  // copies you got another way (a trade, a box) keep their own line, with what they cost
                                  "AND COALESCE(acquired_ref, '') = $11 AND ($11 <> '' OR (acquired_at IS NULL AND acquired_how IS NULL))",
                   [card.Id, c.Finish, c.Condition, card.Lang, store, location, c.Altered ? 1 : 0, c.Misprint ? 1 : 0, c.Signed ? 1 : 0, c.Signed ? c.SignedBy.Trim() : "", from?.Id ?? ""], tx))
        using (var r = find.ExecuteReader())
            if (r.Read())
            {
                long id = r.GetInt64(0);
                var merged = SplitTags(string.Join(",", SplitTags(Str(r, 1)).Concat(tags)));
                r.Close();
                Run("UPDATE items SET qty = qty + 1, price = COALESCE($1, price), tags = $2, updated_at = $3 WHERE id = $4",
                    [c.Price, string.Join(",", merged), Now(), id], tx);
                return;
            }
        Run("INSERT INTO items (card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, condition, " +
            "lang, qty, price, store, location, tags, added_at, updated_at, session_id, session_name, note, altered, misprint, card_json, signed, signed_by, acquired_at, acquired_how, acquired_ref, acquired_value) " +
            "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1,$13,$14,$15,$16,$17,$17,$18,$19,'',$20,$21,$22,$23,$24,$25,$26,$27,$28)",
            [card.Id, card.Name, card.SetCode.ToLowerInvariant(), card.SetName, card.CollectorNumber, card.Rarity, card.Colors, card.TypeLine,
             card.ManaValue, c.Finish, c.Condition, card.Lang, c.Price, store, location, string.Join(",", tags), Now(), sid, sname,
             c.Altered ? 1 : 0, c.Misprint ? 1 : 0, CardJson.Write(card), c.Signed ? 1 : 0, c.Signed ? c.SignedBy.Trim() : "",
             from?.Day, from is null ? null : "opened", from?.Id, from is null ? null : c.Price], tx);
    }

    // ---------------------------------------------------------------- reading
    private (string Sql, List<object?> Args, List<string> Close) Where(InventoryFilter f, SqliteTransaction? tx = null)
    {
        var sql = new List<string> { "1=1" };
        if (string.IsNullOrEmpty(f.Location) && f.Ids is null) sql.Add("NOT " + BasicLands.Sql(BasicsNow(tx)));     // a deck's box or a binder still shows the ones in it
        var args = new List<object?>();
        List<string> close = [];
        string P(object? v) { args.Add(v); return "$" + args.Count; }
        if (f.Text.Trim() is { Length: > 0 } q)
        {
            var p = P($"%{q}%");
            var typed = $"(name LIKE {p} OR set_code LIKE {p} OR set_name LIKE {p} OR tags LIKE {p} OR note LIKE {p} OR signed_by LIKE {p} OR grade LIKE {p} OR card_rank(name, set_code, number, {P(q)}) < {NameSearch.NotInName})";
            if (!Any(typed, args, tx)) close = NameSearch.Close(q, Names(tx));     // nothing as typed: a slip of the keys?
            var names = string.Join(",", close.Select(n => P(n)));
            sql.Add(close.Count == 0 ? typed : $"(name IN ({names}) OR alt_name(set_code, number) IN ({names}))");
        }
        foreach (var (v, col) in new[] { (f.Set, "set_code"), (f.Rarity, "rarity"), (f.Finish, "finish"), (f.Condition, "condition"),
                                         (f.Store, "store"), (f.Location, "location"), (f.Lang, "lang") })
            if (!string.IsNullOrEmpty(v)) sql.Add($"{col} = {P(v)} COLLATE NOCASE");
        if (f.Special is "signed" or "altered" or "misprint") sql.Add($"{f.Special} = 1");
        if (f.Special == "graded") sql.Add("grade IS NOT NULL");
        if (!string.IsNullOrEmpty(f.Tag)) sql.Add($"(',' || LOWER(tags) || ',') LIKE {P($"%,{f.Tag.ToLowerInvariant()},%")}");
        if (!string.IsNullOrWhiteSpace(f.Type)) sql.Add($"type_line LIKE {P($"%{f.Type.Trim()}%")}");
        if (f.Color?.ToUpperInvariant() is { Length: > 0 } color)
        {
            if (color == "C") sql.Add("(colors = '' OR colors IS NULL) AND type_line NOT LIKE '%Land%'");
            else if (color == "L") sql.Add("type_line LIKE '%Land%'");
            else foreach (char ch in color.Where("WUBRG".Contains)) sql.Add($"colors LIKE {P($"%{ch}%")}");
        }
        if (f.MinPrice is { } lo) sql.Add($"price >= {P(lo)}");
        if (f.MaxPrice is { } hi) sql.Add($"price <= {P(hi)}");
        // ids are numbers, so they go in as they are (a big selection would run out of parameters)
        if (f.Ids is not null) sql.Add($"id IN ({string.Join(",", f.Ids)})");
        return (string.Join(" AND ", sql), args, close);
    }

    private bool Any(string where, List<object?> args, SqliteTransaction? tx)
    {
        using var c = Command($"SELECT EXISTS (SELECT 1 FROM items WHERE {where})", args, tx);
        return Convert.ToInt64(c.ExecuteScalar()) != 0;
    }

    /// <summary>Every card name in the collection once, and the alternate names printed on its cards.</summary>
    private List<string> Names(SqliteTransaction? tx)
    {
        using var c = Command("SELECT name FROM items WHERE name IS NOT NULL UNION SELECT alt_name(set_code, number) FROM items WHERE alt_name(set_code, number) <> ''", [], tx);
        using var r = c.ExecuteReader();
        var list = new List<string>();
        while (r.Read()) list.Add(r.GetString(0));
        return list;
    }

    public InventoryPage Query(InventoryFilter f, string sort = "name", bool descending = false, int limit = 100, int offset = 0)
    {
        var (where, args, close) = Where(f);
        int lines, cards;
        decimal value;
        using (var c = Command($"SELECT COUNT(*), COALESCE(SUM(qty), 0), COALESCE(SUM(price * qty), 0.0) FROM items WHERE {where}", args))
        using (var r = c.ExecuteReader())
        {
            r.Read();
            (lines, cards, value) = (r.GetInt32(0), r.GetInt32(1), Math.Round((decimal)r.GetDouble(2), 2));
        }
        var order = Sorts.GetValueOrDefault(sort, Sorts["name"]) + (descending ? " DESC" : " ASC");
        if (f.Text.Trim() is { Length: > 0 } q)                      // the closest name first; the chosen sort within that
        {
            if (close.Count > 0) order = "CASE " + string.Concat(close.Select((n, i) => { args.Add(n); return $"WHEN ${args.Count} IN (name, alt_name(set_code, number)) THEN {i} "; })) + $"END, {order}";
            else
            {
                args.Add(q);
                order = $"card_rank(name, set_code, number, ${args.Count}), {order}";
            }
        }
        var items = new List<InventoryItem>();
        using (var c = Command("SELECT id, card_id, name, set_code, set_name, number, rarity, finish, condition, lang, qty, price, store, " +
                               "location, tags, added_at, session_name, note, altered, misprint, card_json, signed, signed_by, grade " +
                               $"FROM items WHERE {where} ORDER BY {order}, id LIMIT {Math.Clamp(limit, 1, 1000)} OFFSET {Math.Max(0, offset)}", args))
        using (var r = c.ExecuteReader())
            while (r.Read())
                items.Add(new InventoryItem(r.GetInt64(0), Str(r, 1), Str(r, 2), Str(r, 3), Str(r, 4), Str(r, 5), Str(r, 6), Str(r, 7),
                    Str(r, 8), Str(r, 9), r.GetInt32(10), Dec(r, 11), Str(r, 12), Str(r, 13), SplitTags(Str(r, 14)), Str(r, 15), Str(r, 16),
                    Str(r, 17), r.GetInt64(18) != 0, r.GetInt64(19) != 0, CardJson.Read(Str(r, 20))?.ImageUrl ?? "",
                    !r.IsDBNull(21) && r.GetInt64(21) != 0, Str(r, 22), Str(r, 23)));
        return new InventoryPage(items, lines, cards, value, close.Count > 0);
    }

    /// <summary>The values to pick from in the filters.</summary>
    public InventoryFacets Facets()
    {
        List<string> Column(string col)
        {
            using var c = Command($"SELECT DISTINCT {col} FROM items WHERE {col} != '' ORDER BY {col} COLLATE NOCASE", []);
            using var r = c.ExecuteReader();
            var list = new List<string>();
            while (r.Read()) list.Add(r.GetString(0));
            return list;
        }
        var tags = Column("tags").SelectMany(SplitTags).Distinct().OrderBy(t => t, StringComparer.OrdinalIgnoreCase).ToList();
        var locations = Column("location").Concat(Binders().Select(b => b.Name)).Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(l => l, StringComparer.OrdinalIgnoreCase).ToList();
        return new InventoryFacets(Column("store"), locations, Column("set_code"), tags, Column("condition"), Column("finish"), Column("lang"));
    }

    // ---------------------------------------------------------------- changing
    private List<long> IdsOf(InventoryFilter f, SqliteTransaction tx)
    {
        var (where, args, _) = Where(f, tx);
        using var c = Command($"SELECT id FROM items WHERE {where}", args, tx);
        using var r = c.ExecuteReader();
        var ids = new List<long>();
        while (r.Read()) ids.Add(r.GetInt64(0));
        return ids;
    }

    /// <summary>Changes every line the filter picks. Returns how many. A quantity of 0 removes the line. A line whose finish
    /// changes takes that finish's price: priceOf(card id, finish), null = blank. Prices of graded cards
    /// stay as they are: they come from sales of that grade, or your own value, in the web app.
    /// everyCopy false: just one copy of each line changes, the others stay as they are. A quantity above what a line has adds
    /// copies, and only those get the other changes. Same as bulk_edit in inventory.py.</summary>
    public int Edit(InventoryFilter f, InventoryChanges ch, Func<string, string, decimal?>? priceOf = null, bool everyCopy = true)
    {
        if (ch.IsNothing) return 0;
        using var tx = _con.BeginTransaction();
        // picked once, up front: a change to what the filter looks at (say, the location) mustn't lose the lines halfway
        var picked = IdsOf(f, tx);
        var (ids, carved) = Copies(picked, ch, everyCopy, tx);
        var list = string.Join(",", ids);
        void Set(string expr, object? v) => Run($"UPDATE items SET {expr} WHERE id IN ({list})", [v], tx);
        if (ch.Condition is { } cond) Set("condition = $1", cond);
        if (ch.Finish is { } fin)
        {
            var other = new List<(long Id, string Card)>();
            using (var c = Command($"SELECT id, card_id FROM items WHERE id IN ({list}) AND finish IS NOT $1 AND grade IS NULL", [fin], tx))
            using (var r = c.ExecuteReader())
                while (r.Read()) other.Add((r.GetInt64(0), Str(r, 1)));
            foreach (var (id, card) in other) Run("UPDATE items SET price = $1 WHERE id = $2", [priceOf?.Invoke(card, fin), id], tx);
            Set("finish = $1", fin);
        }
        if (ch.Store is { } store) Set("store = $1", store);
        if (ch.Location is { } loc) Set("location = $1", loc);
        if (ch.PriceSet is { } price) Set("price = CASE WHEN grade IS NULL THEN $1 ELSE price END", price);
        if (ch.PriceFactor is { } factor) Set("price = CASE WHEN grade IS NULL THEN ROUND(price * $1, 2) ELSE price END", factor);
        if (ch.Signed is { } signed)
        {
            Set("signed = $1", signed ? 1 : 0);
            Set("signed_by = $1", signed ? ch.SignedBy.Trim() : "");
        }
        var add = SplitTags(ch.AddTags);
        var remove = SplitTags(ch.RemoveTags);
        if (add.Count + remove.Count > 0)
            foreach (var id in ids)
            {
                string old;
                using (var c = Command("SELECT tags FROM items WHERE id = $1", [id], tx)) old = c.ExecuteScalar() as string ?? "";
                var tags = SplitTags(old).Where(t => !remove.Contains(t, StringComparer.OrdinalIgnoreCase)).Concat(add);
                Run("UPDATE items SET tags = $1 WHERE id = $2", [string.Join(",", SplitTags(string.Join(",", tags))), id], tx);
            }
        Set("updated_at = $1", Now());
        foreach (var (copy, from) in carved) Uncarve(copy, from, tx);
        Run("DELETE FROM items WHERE qty <= 0", [], tx);
        tx.Commit();
        Changed?.Invoke();
        return picked.Count;
    }

    /// <summary>Which lines an edit goes to, once the copies that stay as they are have a line of their own.</summary>
    private (List<long> Ids, List<(long Copy, long From)> Carved) Copies(List<long> picked, InventoryChanges ch, bool everyCopy, SqliteTransaction tx)
    {
        bool other = ch with { Qty = null, SignedBy = "" } != new InventoryChanges();
        var ids = new List<long>();
        var carved = new List<(long, long)>();
        foreach (var id in picked)
        {
            int have;
            using (var c = Command("SELECT qty FROM items WHERE id = $1", [id], tx)) have = Convert.ToInt32(c.ExecuteScalar() is long q ? q : 0L);
            if (ch.Qty is { } want)
            {
                want = Math.Max(0, want);
                if (other && have > 0 && want > have) { ids.Add(Carve(id, want - have, tx)); carved.Add((ids[^1], id)); continue; }
                Run("UPDATE items SET qty = $1, updated_at = $2 WHERE id = $3", [want, Now(), id], tx);
                have = want;
            }
            if (!other) continue;
            if (everyCopy || have <= 1) { ids.Add(id); continue; }
            ids.Add(Carve(id, 1, tx));
            carved.Add((ids[^1], id));
            Run("UPDATE items SET qty = qty - 1, updated_at = $1 WHERE id = $2", [Now(), id], tx);
        }
        return (ids, carved);
    }

    /// <summary>What makes a line that card: everything but how many, and what the sync keeps about it.</summary>
    private List<string> CopyColumns(SqliteTransaction tx)
    {
        var cols = new List<string>();
        using var c = Command("SELECT name FROM pragma_table_info('items')", [], tx);
        using var r = c.ExecuteReader();
        while (r.Read())
            if (r.GetString(0) is var n && n is not ("id" or "qty" or "dirty") && !n.StartsWith("cloud_", StringComparison.Ordinal)) cols.Add(n);
        return cols;
    }

    /// <summary>A line of its own for more copies of a line's card. The sync sends it as a new one.</summary>
    private long Carve(long id, int qty, SqliteTransaction tx)
    {
        var cols = string.Join(", ", CopyColumns(tx));
        Run($"INSERT INTO items (qty, {cols}) SELECT $1, {cols} FROM items WHERE id = $2", [qty, id], tx);
        using var c = Command("SELECT last_insert_rowid()", [], tx);
        return (long)c.ExecuteScalar()!;
    }

    /// <summary>A copy that came out the same as the line it's from goes back on it.</summary>
    private void Uncarve(long copy, long from, SqliteTransaction tx)
    {
        var same = string.Join(" AND ", CopyColumns(tx).Where(n => n != "updated_at").Select(n => $"a.{n} IS b.{n}"));
        using (var c = Command($"SELECT COUNT(*) FROM items a, items b WHERE a.id = $1 AND b.id = $2 AND {same}", [copy, from], tx))
            if (c.ExecuteScalar() is not 1L) return;
        Run("UPDATE items SET qty = qty + (SELECT qty FROM items WHERE id = $1) WHERE id = $2", [copy, from], tx);
        Run("DELETE FROM items WHERE id = $1", [copy], tx);
    }

    /// <summary>everyCopy false: takes one copy off each line.</summary>
    public int Delete(InventoryFilter f, bool everyCopy = true)
    {
        if (!everyCopy)
        {
            using var tx = _con.BeginTransaction();
            var ids = IdsOf(f, tx);
            foreach (var id in ids) Run("UPDATE items SET qty = qty - 1, updated_at = $1 WHERE id = $2", [Now(), id], tx);
            Run("DELETE FROM items WHERE qty <= 0", [], tx);
            tx.Commit();
            if (ids.Count > 0) Changed?.Invoke();
            return ids.Count;
        }
        var (where, args, _) = Where(f);
        int n = Run($"DELETE FROM items WHERE {where}", args);
        if (n > 0) Changed?.Invoke();
        return n;
    }

    /// <summary>The cards to build packs from (<see cref="PackBuilder"/>). Cards in deck boxes and lists of the synced
    /// collection only count when that location is asked for.</summary>
    public List<(PackCard Card, int Qty)> PackLines(InventoryFilter f)
    {
        var spoken = f.Location is null
            ? Binders().Where(b => b.Kind is "deckbox" or "list").Select(b => b.Name).ToHashSet(StringComparer.OrdinalIgnoreCase) : [];
        var (where, args, _) = Where(f);
        using var c = Command($"SELECT name, set_code, number, rarity, price, location, qty FROM items WHERE {where} AND grade IS NULL", args);
        using var r = c.ExecuteReader();
        var list = new List<(PackCard, int)>();
        while (r.Read())
            if (!spoken.Contains(Str(r, 5))) list.Add((new PackCard(Str(r, 0), Str(r, 1), Str(r, 2), Str(r, 3), Dec(r, 4) ?? 0, Str(r, 5)), r.GetInt32(6)));
        return list;
    }

    // ---------------------------------------------------------------- export
    public List<InventoryExportRow> ExportRows(InventoryFilter f)
    {
        var (where, args, _) = Where(f);
        var kinds = Binders().GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().Kind, StringComparer.OrdinalIgnoreCase);
        using var c = Command($"SELECT card_json, finish, condition, altered, misprint, qty, location, signed, signed_by FROM items WHERE {where} ORDER BY name COLLATE NOCASE, id", args);
        using var r = c.ExecuteReader();
        var rows = new List<InventoryExportRow>();
        while (r.Read())
            if (CardJson.Read(Str(r, 0)) is { } card)
                rows.Add(new InventoryExportRow(card, Str(r, 1), Str(r, 2), r.GetInt64(3) != 0, r.GetInt64(4) != 0, r.GetInt32(5), Str(r, 6), kinds.GetValueOrDefault(Str(r, 6), "box"),
                    !r.IsDBNull(7) && r.GetInt64(7) != 0, Str(r, 8)));
        return rows;
    }
}
