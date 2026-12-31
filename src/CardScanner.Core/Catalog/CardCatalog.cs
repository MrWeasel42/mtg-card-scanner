using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Catalog;

/// <summary>One printing of a card, as stored in the catalog.</summary>
public sealed record CardInfo(
    string Id,
    string Name,
    string SetCode,
    string SetName,
    string CollectorNumber,
    string ReleasedAt,
    string Frame,
    string Finishes,
    string PromoTypes,
    string SpecialFoil,
    decimal? PriceUsd,
    decimal? PriceUsdFoil,
    decimal? PriceUsdEtched,
    string ImageUrl,
    string Rarity = "",
    string Colors = "",
    string TypeLine = "",
    string Lang = "en",
    string TcgplayerId = "",
    string TcgplayerEtchedId = "")
{
    /// <summary>The language printed on the card, as CSV exports name it ("English", "Japanese", "Klingon"...).</summary>
    public string LanguageName => LanguageNames.TryGetValue(Lang, out var n) ? n : Lang;
    private static readonly Dictionary<string, string> LanguageNames = new()
    {
        ["en"] = "English", ["ja"] = "Japanese", ["de"] = "German", ["fr"] = "French", ["it"] = "Italian", ["es"] = "Spanish",
        ["pt"] = "Portuguese", ["ru"] = "Russian", ["ko"] = "Korean", ["zhs"] = "Chinese Simplified", ["zht"] = "Chinese Traditional",
        ["ph"] = "Phyrexian", ["kl"] = "Klingon", ["qkl"] = "Klingon", ["tlh"] = "Klingon", ["qya"] = "Quenya", ["la"] = "Latin",
    };

    /// <summary>Rarity of this exact printing: common, uncommon, rare, mythic, special or bonus.</summary>
    public string RarityLabel => Rarity is { Length: > 0 } r ? char.ToUpperInvariant(r[0]) + r[1..] : "";
    public string SetLabel => $"{SetName} ({SetCode.ToUpperInvariant()}) #{CollectorNumber}";
    public bool IsListReprint => SetCode is "plst" or "ulst";
    /// <summary>One of a few hundred, with its own number stamped on it; otherwise it looks like the regular one.</summary>
    public bool IsSerialized => PromoTypes.Contains("serialized");

    // What the newer bin rules look at. Null / blank on older catalogs that don't have the column.
    public string SetType { get; init; } = "";
    public decimal? ManaValue { get; init; }
    public bool? Reserved { get; init; }
    /// <summary>Formats the card is legal in, comma separated ("modern,legacy").</summary>
    public string? Legal { get; init; }
    public string? Layout { get; init; }
    public string BorderColor { get; init; } = "";
    public bool FullArt { get; init; }
    public string FrameEffects { get; init; } = "";
    public bool? GameChanger { get; init; }
    /// <summary>Formats the card is banned in, comma separated.</summary>
    public string? Banned { get; init; }
    /// <summary>From one of the oldest Standard sets, so it rotates out next (a best guess from the catalog).</summary>
    public bool? RotatesNext { get; init; }
    public string? BestPriceText => PriceUsd is { } p ? $"${p:0.00}" : PriceUsdFoil is { } f ? $"${f:0.00} foil" : null;
}

/// <summary>A printing with an alternate name on it: that name, the card's real name, and the printing's id.</summary>
public sealed record AltName(string Alt, string Name, string Id);

/// <summary>One set, for the set picker: code (upper case), name, Scryfall set type, release date, card count.</summary>
public sealed record SetEntry(string Code, string Name, string Type, string Released, int Cards)
{
    public string Year => Released.Length >= 4 ? Released[..4] : "";
}

/// <summary>What a card says and does: its text, numbers and rulings (blank on catalogs without them).</summary>
public sealed record CardText(string Name, string ManaCost, string TypeLine, string OracleText, string Stats, IReadOnlyList<Ruling> Rulings);
public sealed record Ruling(string Date, string Text);

/// <summary>Read-only access to the card database.</summary>
public sealed class CardCatalog : IDisposable
{
    private readonly SqliteConnection _con;
    private const string BaseColumns =
        "id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, " +
        "special_foil, price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line";
    private readonly string Columns;
    /// <summary>Newer catalog columns the bin rules use, read when the catalog has them.</summary>
    private static readonly string[] RuleColumns =
        ["set_type", "cmc", "reserved", "legal", "layout", "border_color", "full_art", "frame_effects", "game_changer", "banned"];
    private readonly HashSet<string> _present;
    private readonly HashSet<string>? _rotating;

    /// <summary>Sizes a card of each set may print after the slash ("/280"): printed size and booster size.
    /// From the catalog's set_info table (empty on older catalogs).</summary>
    public IReadOnlyDictionary<string, HashSet<int>> SetSizes { get; }

    public CardCatalog(string dbPath)
    {
        _con = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = dbPath,
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
        }.ToString());
        _con.Open();
        bool Has(string sql) { using var c = _con.CreateCommand(); c.CommandText = sql; return c.ExecuteScalar() is not null; }
        Columns = BaseColumns + (Has("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'lang'") ? ", lang" : ", 'en'")
                  + (Has("SELECT 1 FROM pragma_table_info('cards') WHERE name = 'tcgplayer_id'")
                     ? ", tcgplayer_id, tcgplayer_etched_id" : ", NULL, NULL");
        _present = [];
        using (var c = _con.CreateCommand())
        {
            c.CommandText = "SELECT name FROM pragma_table_info('cards')";
            using var r = c.ExecuteReader();
            while (r.Read()) _present.Add(r.GetString(0));
        }
        foreach (var col in RuleColumns) Columns += _present.Contains(col) ? ", " + col : ", NULL";
        _rotating = _present.Contains("legal") && _present.Contains("set_type") ? RotatingSets() : null;
        var sizes = new Dictionary<string, HashSet<int>>(StringComparer.OrdinalIgnoreCase);
        if (Has("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'set_info'"))
        {
            using var c = _con.CreateCommand();
            c.CommandText = "SELECT set_code, printed_size FROM set_info WHERE printed_size > 0";
            using var r = c.ExecuteReader();
            while (r.Read())
            {
                if (!sizes.TryGetValue(r.GetString(0), out var set)) sizes[r.GetString(0)] = set = [];
                set.Add(r.GetInt32(1));
            }
        }
        SetSizes = sizes;
        if (_present.Contains("flavor_name"))
        {
            var byPrinting = new Dictionary<string, string>();
            using var c = _con.CreateCommand();
            c.CommandText = "SELECT flavor_name, name, id, set_code, collector_number FROM cards WHERE flavor_name <> '' ORDER BY released_at DESC";
            using var r = c.ExecuteReader();
            while (r.Read())
            {
                AltNames.Add(new(r.GetString(0), r.GetString(1), r.GetString(2)));
                byPrinting[NameSearch.AltKey(r.GetString(3), r.GetString(4))] = r.GetString(0);
            }
            NameSearch.AltNames = byPrinting;
        }
    }

    /// <summary>Printings with another name on them: Barrow-Downs is really Bojuka Bog. Empty on older catalogs.</summary>
    public List<AltName> AltNames { get; } = [];

    public CardInfo? Get(string id) => GetMany([id]).GetValueOrDefault(id);

    public Dictionary<string, CardInfo> GetMany(IReadOnlyCollection<string> ids)
    {
        var result = new Dictionary<string, CardInfo>();
        if (ids.Count == 0) return result;
        using var cmd = _con.CreateCommand();
        var names = ids.Select((_, i) => "$p" + i).ToList();
        cmd.CommandText = $"SELECT {Columns} FROM cards WHERE id IN ({string.Join(",", names)})";
        int k = 0;
        foreach (var id in ids) cmd.Parameters.AddWithValue(names[k++], id);
        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            var card = Read(r);
            result[card.Id] = card;
        }
        return result;
    }

    /// <summary>All printings with this exact name (for the "pick the right one" list in review).</summary>
    public List<CardInfo> PrintingsOf(string name)
    {
        using var cmd = _con.CreateCommand();
        cmd.CommandText = $"SELECT {Columns} FROM cards WHERE name = $n ORDER BY released_at";
        cmd.Parameters.AddWithValue("$n", name);
        using var r = cmd.ExecuteReader();
        var list = new List<CardInfo>();
        while (r.Read()) list.Add(Read(r));
        return list;
    }

    /// <summary>Card names containing the text (one printing each, newest first), plus every printing with that alternate
    /// name on it (Barrow-Downs for Bojuka Bog), for "search a card" on the machine. Same as search_names (sorter).</summary>
    public List<CardInfo> SearchNames(string text, int limit = 12)
    {
        if (string.IsNullOrWhiteSpace(text)) return [];
        text = text.Trim();
        var real = NamesLike(text, limit);
        var alts = NameSearch.FindAlts(text, AltNames);
        if (real.Count == 0) (real, alts) = LooseNames(text, limit, alts);
        var cards = GetMany([.. alts.Take(limit).Select(a => a.Id)]);
        real.RemoveAll(c => cards.ContainsKey(c.Id));
        var first = real.Where(c => NameSearch.Rank(c.Name, text) == 0).ToList();      // a card really called that stays on top
        return [.. first.Concat(alts.Take(limit).Where(a => cards.ContainsKey(a.Id)).Select(a => cards[a.Id])).Concat(real.Except(first)).Take(limit)];
    }

    /// <summary>Typed without its apostrophe or accents, or misspelled.</summary>
    private (List<CardInfo>, List<AltName>) LooseNames(string text, int limit, List<AltName> alts)
    {
        var list = new List<CardInfo>();
        _names ??= [.. AllNames().Union(AltNames.Select(a => a.Alt))];
        var names = NameSearch.Find(text, _names, limit);
        if (names.Count == 0) names = NameSearch.Close(text, _names, limit);
        if (alts.Count == 0) alts = [.. names.SelectMany(n => AltNames.Where(a => a.Alt == n))];
        foreach (var n in names)
            if (PrintingsOf(n) is { Count: > 0 } ps) list.Add(ps[^1]);
        return (list, alts);
    }

    private List<string>? _names;

    private List<CardInfo> NamesLike(string text, int limit)
    {
        var list = new List<CardInfo>();
        using var cmd = _con.CreateCommand();
        // The names first, from their index, then only those cards: looking through every whole card takes several times as long
        cmd.CommandText = $"SELECT {Columns} FROM cards WHERE name IN (SELECT DISTINCT name FROM cards WHERE name LIKE $q) ORDER BY (name LIKE $p) DESC, length(name), released_at DESC";
        cmd.Parameters.AddWithValue("$q", "%" + text.Trim() + "%");
        cmd.Parameters.AddWithValue("$p", text.Trim() + "%");
        using var r = cmd.ExecuteReader();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (r.Read() && list.Count < limit)
        {
            var c = Read(r);
            if (seen.Add(c.Name)) list.Add(c);
        }
        return list;
    }

    private const string NotTokens = "(layout IS NULL OR layout NOT IN ('token','double_faced_token','token_back','emblem','art_series'))";

    /// <summary>Every card name once (no tokens), for the type-ahead boxes.</summary>
    public List<string> AllNames()
    {
        using var c = _con.CreateCommand();
        c.CommandText = "SELECT DISTINCT name FROM cards" + (_present.Contains("layout") ? " WHERE " + NotTokens : "");
        using var r = c.ExecuteReader();
        var list = new List<string>();
        while (r.Read()) list.Add(r.GetString(0));
        return list;
    }

    /// <summary>Every card type, supertype and subtype in the catalog. Same as the machine app's catalog.type_words().</summary>
    public List<string> TypeWords()
    {
        using var c = _con.CreateCommand();
        c.CommandText = "SELECT DISTINCT type_line FROM cards WHERE type_line IS NOT NULL";
        using var r = c.ExecuteReader();
        var words = new SortedSet<string>(StringComparer.Ordinal);
        while (r.Read())
            foreach (var w in r.GetString(0).Replace('’', '\'').Split([' ', '—', '/'], StringSplitOptions.RemoveEmptyEntries))
                if (char.IsUpper(w[0])) words.Add(w);
        return [.. words];
    }

    /// <summary>The card's rules text and rulings, for the review screen.</summary>
    public CardText? TextOf(string id)
    {
        if (!_present.Contains("oracle_text")) return null;
        CardText text;
        string oracleId;
        using (var c = _con.CreateCommand())
        {
            c.CommandText = "SELECT name, mana_cost, type_line, oracle_text, power, toughness, loyalty, oracle_id FROM cards WHERE id = $id";
            c.Parameters.AddWithValue("$id", id);
            using var r = c.ExecuteReader();
            if (!r.Read()) return null;
            var stats = Any(r, 4) is { Length: > 0 } power ? $"{power}/{Any(r, 5)}" : Any(r, 6) is { Length: > 0 } loyalty ? $"Loyalty {loyalty}" : "";
            text = new CardText(Any(r, 0), Any(r, 1), Any(r, 2), Any(r, 3), stats, []);
            oracleId = Any(r, 7);
        }
        var rulings = new List<Ruling>();
        try
        {
            using var c = _con.CreateCommand();
            c.CommandText = "SELECT published, comment FROM rulings WHERE oracle_id = $o ORDER BY published";
            c.Parameters.AddWithValue("$o", oracleId);
            using var r = c.ExecuteReader();
            while (r.Read()) rulings.Add(new Ruling(Any(r, 0), Any(r, 1)));
        }
        catch (SqliteException) { /* an older catalog has no rulings table */ }
        return text with { Rulings = rulings };
    }

    /// <summary>Every set in the catalog, newest first, for the set picker (type a set's name or code). Tokens and
    /// emblems don't count towards a set's cards. Same as the machine app's catalog.sets().</summary>
    public List<SetEntry> Sets()
    {
        var list = new List<SetEntry>();
        string st = _present.Contains("set_type") ? "set_type" : "''";
        string skip = _present.Contains("layout")
            ? "WHERE layout IS NULL OR layout NOT IN ('token','double_faced_token','token_back','emblem') " : "";
        using var c = _con.CreateCommand();
        c.CommandText = $"SELECT set_code, MAX(set_name), MAX({st}), MAX(released_at), COUNT(*) FROM cards {skip}" +
                        "GROUP BY set_code ORDER BY MAX(released_at) DESC";
        using var r = c.ExecuteReader();
        while (r.Read())
        {
            var code = r.GetString(0).ToUpperInvariant();
            var released = Str(r, 3);
            list.Add(new SetEntry(code, Str(r, 1) is { Length: > 0 } n ? n : code, Str(r, 2),
                                  released.Length > 10 ? released[..10] : released, r.GetInt32(4)));
        }
        return list;
    }

    /// <summary>The oldest Standard-legal main sets: the ones that rotate out next (a best guess from the catalog's
    /// legality data; Wizards announces the actual date). Same as the machine app.</summary>
    private HashSet<string>? RotatingSets(int n = 4)
    {
        try
        {
            using var c = _con.CreateCommand();
            c.CommandText = "SELECT set_code, MIN(released_at) FROM cards WHERE legal LIKE '%standard%' AND " +
                            "set_type IN ('expansion', 'core') GROUP BY set_code ORDER BY MIN(released_at)";
            using var r = c.ExecuteReader();
            var list = new List<string>();
            while (r.Read() && list.Count < n) list.Add(r.GetString(0).ToLowerInvariant());
            return list.Count > 0 ? [.. list] : null;
        }
        catch (SqliteException) { return null; }
    }

    private CardInfo Read(SqliteDataReader r)
    {
        var info = ReadBase(r);
        string? Opt(int i) => r.IsDBNull(i) ? null : Convert.ToString(r.GetValue(i), System.Globalization.CultureInfo.InvariantCulture);
        bool? Bool(int i) => r.IsDBNull(i) ? null : Convert.ToInt64(r.GetValue(i), System.Globalization.CultureInfo.InvariantCulture) != 0;
        var legal = Opt(23);
        return info with
        {
            SetType = Opt(20) ?? "", ManaValue = Dec(r, 21), Reserved = Bool(22), Legal = legal,
            Layout = Opt(24) is { Length: > 0 } layout ? layout : null, BorderColor = Opt(25) ?? "", FullArt = Bool(26) == true,
            FrameEffects = Opt(27) ?? "", GameChanger = Bool(28), Banned = Opt(29),
            RotatesNext = _rotating is null ? null : _rotating.Contains(info.SetCode.ToLowerInvariant()) && (legal ?? "").Contains("standard"),
        };
    }

    private static CardInfo ReadBase(SqliteDataReader r) => new(
        r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetString(4),
        Str(r, 5), Str(r, 6), Str(r, 7), Str(r, 8), Str(r, 9),
        Dec(r, 10), Dec(r, 11), Dec(r, 12), Str(r, 13), Str(r, 14), Str(r, 15), Str(r, 16),
        Str(r, 17) is { Length: > 0 } lang ? lang : "en", Any(r, 18), Any(r, 19));

    private static string Str(SqliteDataReader r, int i) => r.IsDBNull(i) ? "" : r.GetString(i);
    private static string Any(SqliteDataReader r, int i) => r.IsDBNull(i) ? "" : Convert.ToString(r.GetValue(i), System.Globalization.CultureInfo.InvariantCulture) ?? "";
    private static decimal? Dec(SqliteDataReader r, int i) => r.IsDBNull(i) ? null : (decimal)r.GetDouble(i);

    public void Dispose() => _con.Dispose();
}
