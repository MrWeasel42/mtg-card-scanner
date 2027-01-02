using System.Globalization;
using System.Text.Json.Nodes;
using CardScanner.Core.Catalog;
using Microsoft.Data.Sqlite;

namespace CardScanner.Core.Collection;

/// <summary>A binder, box or list in the cloud library. Its name is a line's location here.</summary>
public sealed record CloudFolder(string Id, string Name, string Kind, bool Deleted)
{
    /// <summary>Cards you own can be in it (not a wishlist or a folder of decks).</summary>
    public bool HoldsCards => Kind is not ("wishlist" or "deckfolder");
}

/// <summary>
/// What the cloud sync keeps in inventory.sqlite. Per line: its cloud id, when the cloud last changed it, and whether it
/// has to be sent. dirty: 0 = same as the cloud, 1 = changed here, 2 = being sent right now, -1 = being written by the sync.
/// </summary>
public sealed partial class Inventory
{
    private void PrepareCloud()
    {
        var have = new HashSet<string>();
        using (var c = Command("SELECT name FROM pragma_table_info('items')", []))
        using (var r = c.ExecuteReader())
            while (r.Read()) have.Add(r.GetString(0));
        if (!have.Contains("signed"))
        {
            Run("ALTER TABLE items ADD COLUMN signed INTEGER DEFAULT 0", []);
            Run("ALTER TABLE items ADD COLUMN signed_by TEXT DEFAULT ''", []);
        }
        if (!have.Contains("cloud_id")) Run("ALTER TABLE items ADD COLUMN cloud_id TEXT", []);
        if (!have.Contains("cloud_at")) Run("ALTER TABLE items ADD COLUMN cloud_at TEXT", []);
        if (!have.Contains("dirty")) Run("ALTER TABLE items ADD COLUMN dirty INTEGER DEFAULT 1", []);
        bool learn = !have.Contains("acquired_ref");             // collections from before this app knew how a card was acquired
        if (learn)
            foreach (var col in new[] { "acquired_at TEXT", "acquired_how TEXT", "acquired_ref TEXT", "acquired_value REAL" }) Run($"ALTER TABLE items ADD COLUMN {col}", []);
        if (!have.Contains("grade"))                              // and from before graded cards
        {
            Run("ALTER TABLE items ADD COLUMN grade TEXT", []);
            learn = true;
        }
        if (!have.Contains("for_trade"))                          // and from before the Up for trade list (the web app sets it)
        {
            Run("ALTER TABLE items ADD COLUMN for_trade INTEGER DEFAULT 0", []);
            learn = true;
        }
        Run("""
            CREATE INDEX IF NOT EXISTS idx_items_cloud ON items(cloud_id);
            CREATE TABLE IF NOT EXISTS cloud_deleted (cloud_id TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS cloud_folders (id TEXT PRIMARY KEY, name TEXT, kind TEXT, deleted INTEGER);
            CREATE TABLE IF NOT EXISTS cloud_decks (id TEXT PRIMARY KEY, name TEXT, format TEXT);
            CREATE TABLE IF NOT EXISTS cloud_deck_cards (id TEXT PRIMARY KEY, deck_id TEXT, card_id TEXT, name TEXT, qty INTEGER, board TEXT);
            CREATE INDEX IF NOT EXISTS idx_deck_cards ON cloud_deck_cards(deck_id);
            CREATE TABLE IF NOT EXISTS cloud_opened (id TEXT PRIMARY KEY, name TEXT, day TEXT, price REAL, done INTEGER);
            CREATE TABLE IF NOT EXISTS wish_queue (id TEXT PRIMARY KEY, cards TEXT);
            CREATE TABLE IF NOT EXISTS proxy_queue (id TEXT PRIMARY KEY, cards TEXT);
            CREATE TABLE IF NOT EXISTS cloud_state (key TEXT PRIMARY KEY, value TEXT);
            CREATE TRIGGER IF NOT EXISTS items_cloud_deleted AFTER DELETE ON items WHEN OLD.cloud_id IS NOT NULL
                BEGIN INSERT OR IGNORE INTO cloud_deleted VALUES (OLD.cloud_id); END;
            CREATE TRIGGER IF NOT EXISTS items_cloud_dirty AFTER UPDATE ON items WHEN NEW.dirty = OLD.dirty AND OLD.dirty IN (0, 2)
                BEGIN UPDATE items SET dirty = 1 WHERE id = NEW.id; END;
            """, []);
        if (learn && CloudState("items_since").Length > 0)       // take every line once more, to learn it (dirty -1: the trigger stays out of it)
        {
            Run("UPDATE items SET cloud_at = '', dirty = -1 WHERE dirty = 0 AND cloud_id IS NOT NULL", []);
            Run("UPDATE items SET dirty = 0 WHERE dirty = -1", []);
            SetCloudState("items_since", "1970-01-01T00:00:00+00:00");
        }
    }

    // ---------------------------------------------------------------- state
    internal string CloudState(string key, SqliteTransaction? tx = null)
    {
        using var c = Command("SELECT value FROM cloud_state WHERE key = $1", [key], tx);
        return c.ExecuteScalar() as string ?? "";
    }

    internal void SetCloudState(string key, string value) => Run("INSERT OR REPLACE INTO cloud_state VALUES ($1, $2)", [key, value]);

    /// <summary>The amounts that decide which basic lands count (see BasicLands).</summary>
    public BasicRule Basics => BasicsNow(null);
    private BasicRule BasicsNow(SqliteTransaction? tx) => BasicRule.Load(CloudState("basics", tx));

    /// <summary>Another account: nothing here is in its library yet, so every line is new to it.</summary>
    internal void StartCloudOver(string user)
    {
        using var tx = _con.BeginTransaction();
        Run("UPDATE items SET cloud_id = NULL, cloud_at = NULL, dirty = -1", [], tx);
        Run("UPDATE items SET dirty = 1", [], tx);
        Run("DELETE FROM cloud_deleted; DELETE FROM cloud_folders; DELETE FROM cloud_decks; DELETE FROM cloud_deck_cards; DELETE FROM cloud_opened; DELETE FROM cloud_state; DELETE FROM wish_queue; DELETE FROM proxy_queue", [], tx);
        Run("INSERT INTO cloud_state VALUES ('user', $1)", [user], tx);
        tx.Commit();
    }

    // ---------------------------------------------------------------- folders
    internal List<CloudFolder> CloudFolders()
    {
        using var c = Command("SELECT id, name, kind, deleted FROM cloud_folders", []);
        using var r = c.ExecuteReader();
        var list = new List<CloudFolder>();
        while (r.Read()) list.Add(new CloudFolder(r.GetString(0), Str(r, 1), Str(r, 2), r.GetInt64(3) != 0));
        return list;
    }

    /// <summary>Binders and boxes to pick a location from.</summary>
    public List<CloudFolder> Binders() =>
        [.. CloudFolders().Where(f => !f.Deleted && f.HoldsCards).OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase)];

    /// <summary>A binder renamed in an app is renamed here too, on the lines that are in it.</summary>
    internal int SaveCloudFolders(IEnumerable<CloudFolder> folders, bool replaceAll = false)
    {
        var old = CloudFolders().ToDictionary(f => f.Id);
        int renamed = 0;
        using var tx = _con.BeginTransaction();
        if (replaceAll) Run("DELETE FROM cloud_folders", [], tx);
        foreach (var f in folders)
        {
            if (!f.Deleted && old.TryGetValue(f.Id, out var was) && was.Name.Length > 0 && was.Name != f.Name)
            {
                renamed += Run("UPDATE items SET location = $1, dirty = CASE dirty WHEN 0 THEN -1 ELSE dirty END " +
                               "WHERE location = $2 COLLATE NOCASE", [f.Name, was.Name], tx);
                Run("UPDATE items SET dirty = 0 WHERE dirty = -1", [], tx);
            }
            Run("INSERT OR REPLACE INTO cloud_folders VALUES ($1, $2, $3, $4)", [f.Id, f.Name, f.Kind, f.Deleted ? 1 : 0], tx);
        }
        tx.Commit();
        return renamed;
    }

    // ---------------------------------------------------------------- sending
    internal sealed record Outgoing(long Id, string CloudId, string Location, bool IsNew, JsonObject Row);

    /// <summary>The lines to send. Each gets its cloud id now, before anything goes out, so a send that breaks off
    /// halfway updates the same lines next time instead of adding them twice.</summary>
    internal List<Outgoing> TakeChanged()
    {
        using var tx = _con.BeginTransaction();
        Run("UPDATE items SET dirty = 1 WHERE dirty = 2", [], tx);           // left over from a send that broke off
        var fresh = new List<long>();
        using (var c = Command("SELECT id FROM items WHERE cloud_id IS NULL", [], tx))
        using (var r = c.ExecuteReader())
            while (r.Read()) fresh.Add(r.GetInt64(0));
        foreach (var id in fresh) Run("UPDATE items SET cloud_id = $1, dirty = 1 WHERE id = $2", [Guid.NewGuid().ToString(), id], tx);
        var rows = new List<Outgoing>();
        using (var c = Command("SELECT id, cloud_id, cloud_at, card_id, name, set_code, set_name, number, rarity, type_line, mana_value, colors, " +
                               "finish, condition, lang, qty, price, tags, note, location, altered, misprint, signed, signed_by, acquired_at, acquired_how, acquired_ref, acquired_value, for_trade FROM items WHERE dirty = 1", [], tx))
        using (var r = c.ExecuteReader())
            while (r.Read())
            {
                var location = Str(r, 19).Trim();
                static string Or(string v, string other) => v.Length > 0 ? v : other;
                rows.Add(new Outgoing(r.GetInt64(0), r.GetString(1), location, r.IsDBNull(2), new JsonObject
                {
                    ["id"] = r.GetString(1), ["card_id"] = Str(r, 3), ["name"] = Str(r, 4), ["set_code"] = Str(r, 5).ToUpperInvariant(),
                    ["set_name"] = Str(r, 6), ["number"] = Str(r, 7), ["rarity"] = Str(r, 8), ["type_line"] = Str(r, 9),
                    ["mana_value"] = r.IsDBNull(10) ? null : r.GetDouble(10), ["colors"] = Str(r, 11), ["finish"] = Or(Str(r, 12), "nonfoil"),
                    ["condition"] = Or(Str(r, 13), "Near Mint"), ["lang"] = Or(Str(r, 14), "en"), ["qty"] = r.GetInt32(15), ["price"] = Dec(r, 16),
                    ["tags"] = new JsonArray([.. SplitTags(Str(r, 17)).Select(t => (JsonNode?)t)]), ["note"] = Str(r, 18), ["location"] = location,
                    ["altered"] = r.GetInt64(20) != 0, ["misprint"] = r.GetInt64(21) != 0,
                    ["signed"] = !r.IsDBNull(22) && r.GetInt64(22) != 0, ["signed_by"] = Str(r, 23), ["deleted"] = false,
                }));
                // only with a new line: after that the web app keeps these, and what a line cost, up to date
                if (r.IsDBNull(2) && !r.IsDBNull(28) && r.GetInt64(28) != 0) rows[^1].Row["for_trade"] = true;      // a copy split off a listed line stays listed
                if (r.IsDBNull(2) && Str(r, 26).Length > 0)
                    foreach (var (k, v) in new (string, JsonNode?)[] { ("acquired_at", Str(r, 24)), ("acquired_how", Str(r, 25)), ("acquired_ref", Str(r, 26)), ("acquired_value", Dec(r, 27)) })
                        rows[^1].Row[k] = v;
            }
        Run("UPDATE items SET dirty = 2 WHERE dirty = 1", [], tx);
        tx.Commit();
        return rows;
    }

    /// <summary>Sent: the same as the cloud now, unless it was changed again meanwhile (then it goes with the next sync).</summary>
    internal void MarkSent(IEnumerable<(string CloudId, string At)> sent)
    {
        using var tx = _con.BeginTransaction();
        foreach (var (id, at) in sent)
        {
            Run("UPDATE items SET cloud_at = $1, dirty = 0 WHERE cloud_id = $2 AND dirty = 2", [at, id], tx);
            // known to the cloud either way; dirty goes 1 → -1 → 1 so the trigger stays out of it
            Run("UPDATE items SET cloud_at = $1, dirty = -1 WHERE cloud_id = $2 AND dirty = 1", [at, id], tx);
            Run("UPDATE items SET dirty = 1 WHERE cloud_id = $1 AND dirty = -1", [id], tx);
        }
        tx.Commit();
    }

    /// <summary>Cards just added go off the wishlist, which only the cloud has: what was added waits here for the next sync. Only cards a session
    /// adds, never lines that are edited, moved or synced. Cards put in a list (a cube, gifts) aren't owned, so they don't count.</summary>
    private void QueueWished(IReadOnlyList<SessionCard> added, SqliteTransaction tx, Func<SessionCard, string> place)
    {
        var lists = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var c = Command("SELECT name FROM cloud_folders WHERE kind = 'list' AND deleted = 0", [], tx))
        using (var r = c.ExecuteReader())
            while (r.Read()) lists.Add(Str(r, 0).Trim());
        var cards = new JsonArray([.. added.Where(c => !lists.Contains(place(c))).GroupBy(c => (c.Card!.Name, Set: c.Card.SetCode.ToUpperInvariant(), c.Card.CollectorNumber, c.Finish, c.Card.Lang)).Select(g => (JsonNode)new JsonObject
        {
            ["name"] = g.Key.Name, ["card_id"] = g.First().Card!.Id, ["set_code"] = g.Key.Set, ["set_name"] = g.First().Card!.SetName, ["number"] = g.Key.CollectorNumber,
            ["finish"] = g.Key.Finish, ["lang"] = g.Key.Lang, ["qty"] = g.Count(),
        })]);
        if (cards.Count > 0) Run("INSERT INTO wish_queue VALUES ($1, $2)", [Guid.NewGuid().ToString(), cards.ToJsonString()], tx);
    }

    /// <summary>Scanned proxies go on the list of proxies, which only the cloud has (My proxies in the web app): they wait here for the next sync.</summary>
    private void QueueProxies(IReadOnlyList<SessionCard> proxies, SqliteTransaction tx)
    {
        if (proxies.Count == 0) return;
        var cards = new JsonArray([.. proxies.GroupBy(c => c.Card!.Name).Select(g => (JsonNode)new JsonObject { ["name"] = g.Key, ["card_id"] = g.First().Card!.Id, ["qty"] = g.Count() })]);
        Run("INSERT INTO proxy_queue VALUES ($1, $2)", [Guid.NewGuid().ToString(), cards.ToJsonString()], tx);
    }

    /// <summary>What was added and hasn't been checked against the wishlist yet.</summary>
    internal List<(string Id, string Cards)> WishQueue() => Queue("wish_queue");
    internal List<(string Id, string Cards)> ProxyQueue() => Queue("proxy_queue");

    private List<(string Id, string Cards)> Queue(string table)
    {
        using var c = Command($"SELECT id, cards FROM {table} ORDER BY rowid", []);
        using var r = c.ExecuteReader();
        var list = new List<(string, string)>();
        while (r.Read()) list.Add((r.GetString(0), r.GetString(1)));
        return list;
    }

    internal void WishChecked(string id) => Run("DELETE FROM wish_queue WHERE id = $1", [id]);
    internal void ProxiesSent(string id) => Run("DELETE FROM proxy_queue WHERE id = $1", [id]);

    internal List<string> DeletedHere()
    {
        using var c = Command("SELECT cloud_id FROM cloud_deleted", []);
        using var r = c.ExecuteReader();
        var ids = new List<string>();
        while (r.Read()) ids.Add(r.GetString(0));
        return ids;
    }

    internal void ForgetDeleted(IEnumerable<string> ids)
    {
        using var tx = _con.BeginTransaction();
        foreach (var id in ids) Run("DELETE FROM cloud_deleted WHERE cloud_id = $1", [id], tx);
        tx.Commit();
    }

    // ---------------------------------------------------------------- receiving
    /// <summary>A graded card's label as this app shows it: "TAG 10 #Y6304908", null = not graded. It's only read here, never sent.</summary>
    internal static string? GradeText(JsonNode? grade)
    {
        if (grade is not JsonObject g || (string?)g["co"] is not { Length: > 0 } company) return null;
        string number = g["g"]?.ToString() ?? "", tier = g["tier"]?.ToString() ?? "", cert = g["cert"]?.ToString() ?? "";
        return $"{company} {(number == "A" ? "Authentic" : number.Length > 0 ? number : "?")}" +
               (tier == "black" ? " Black Label" : tier == "pristine" ? " Pristine" : "") + (cert.Length > 0 ? " #" + cert : "") +
               (g["est"] is not null && g["v"] is null && g["my"] is null ? " (est. price)" : "");
    }

    /// <summary>Away longer than the cloud keeps deletes: lines the cloud no longer has go, except this PC's own changes
    /// from the last <paramref name="keepDays"/> days.</summary>
    internal int DropPurged(HashSet<string> live, int keepDays)
    {
        var cutoff = DateTime.Now.AddDays(-keepDays).ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture);
        using var tx = _con.BeginTransaction();
        var gone = new List<string>();
        using (var c = Command("SELECT cloud_id, dirty, updated_at FROM items WHERE cloud_id IS NOT NULL", [], tx))
        using (var r = c.ExecuteReader())
            while (r.Read())
                if (!live.Contains(r.GetString(0)) && !(r.GetInt64(1) != 0 && string.CompareOrdinal(Str(r, 2), cutoff) >= 0)) gone.Add(r.GetString(0));
        foreach (var id in gone) DeleteQuietly(id, tx);
        tx.Commit();
        return gone.Count;
    }

    /// <summary>Lines this PC sent that were already deleted in another app: they go here too.</summary>
    internal void DropDeleted(IEnumerable<string> cloudIds)
    {
        using var tx = _con.BeginTransaction();
        foreach (var id in cloudIds) DeleteQuietly(id, tx);
        tx.Commit();
    }

    /// <summary>Deleted in the cloud: gone here too, and not sent back as a delete.</summary>
    private int DeleteQuietly(string cloudId, SqliteTransaction tx)
    {
        int n = Run("DELETE FROM items WHERE cloud_id = $1", [cloudId], tx);
        Run("DELETE FROM cloud_deleted WHERE cloud_id = $1", [cloudId], tx);
        return n;
    }

    /// <summary>Takes a page of lines from the cloud. Lines changed here since they were last sent win (they go up with the
    /// next sync). Wishlist cards aren't owned, so they stay out. Returns how many lines changed.</summary>
    internal int Receive(IReadOnlyList<JsonObject> rows, Func<IReadOnlyCollection<string>, IReadOnlyDictionary<string, CardInfo>>? lookup)
    {
        static string S(JsonObject o, string k) => (string?)o[k] ?? "";
        static decimal? N(JsonObject o, string k) => o[k] is { } v ? decimal.Parse(v.ToJsonString().Trim('"'), NumberStyles.Float, CultureInfo.InvariantCulture) : null;
        static string? Blank(string v) => v.Length > 0 ? v : null;
        static bool B(JsonObject o, string k) => (bool?)o[k] ?? false;
        var folders = CloudFolders().ToDictionary(f => f.Id);
        var deletedHere = DeletedHere().ToHashSet();
        var known = new Dictionary<string, (long Id, string At, long Dirty)>();
        using (var c = Command("SELECT cloud_id, id, cloud_at, dirty FROM items WHERE cloud_id IS NOT NULL", []))
        using (var r = c.ExecuteReader())
            while (r.Read()) known[r.GetString(0)] = (r.GetInt64(1), Str(r, 2), r.GetInt64(3));
        var newCards = rows.Where(o => !known.ContainsKey(S(o, "id")) && !B(o, "deleted")).Select(o => S(o, "card_id")).Distinct().ToList();
        var cards = newCards.Count > 0 && lookup is not null ? lookup(newCards) : new Dictionary<string, CardInfo>();
        int changed = 0;
        using var tx = _con.BeginTransaction();
        foreach (var o in rows)
        {
            string id = S(o, "id"), at = S(o, "updated_at");
            bool have = known.TryGetValue(id, out var mine);
            if (have && (mine.At == at || mine.Dirty != 0) || deletedHere.Contains(id)) continue;
            var folder = folders.GetValueOrDefault(S(o, "folder_id"));
            int qty = (int)(N(o, "qty") ?? 0);
            if (B(o, "deleted") || folder is { Kind: "wishlist" } || qty <= 0)
            {
                if (have) changed += DeleteQuietly(id, tx);
                continue;
            }
            var location = folder is { Deleted: false } ? folder.Name : S(o, "location");
            var tags = string.Join(",", (o["tags"] as JsonArray ?? []).Select(t => (string?)t ?? "").Where(t => t.Length > 0));
            string finish = S(o, "finish") is { Length: > 0 } f ? f : "nonfoil", condition = S(o, "condition") is { Length: > 0 } q ? q : "Near Mint",
                   lang = S(o, "lang") is { Length: > 0 } l ? l : "en";
            object?[] values = [S(o, "card_id"), S(o, "name"), S(o, "set_code").ToLowerInvariant(), S(o, "set_name"), S(o, "number"), S(o, "rarity"),
                S(o, "colors"), S(o, "type_line"), N(o, "mana_value"), finish, condition, lang, qty, N(o, "price"), location, tags, S(o, "note"),
                B(o, "altered") ? 1 : 0, B(o, "misprint") ? 1 : 0, B(o, "signed") ? 1 : 0, S(o, "signed_by"), Now(), at,
                Blank(S(o, "acquired_at")), Blank(S(o, "acquired_how")), Blank(S(o, "acquired_ref")), N(o, "acquired_value"), GradeText(o["grade"]), B(o, "for_trade") ? 1 : 0];
            // dirty = 0 in the WHERE: a change made on this PC a moment ago (another connection) isn't overwritten
            if (have)
                changed += Run("UPDATE items SET card_id=$1, name=$2, set_code=$3, set_name=$4, number=$5, rarity=$6, colors=$7, type_line=$8, " +
                    "mana_value=$9, finish=$10, condition=$11, lang=$12, qty=$13, price=$14, location=$15, tags=$16, note=$17, altered=$18, " +
                    "misprint=$19, signed=$20, signed_by=$21, updated_at=$22, cloud_at=$23, acquired_at=$24, acquired_how=$25, acquired_ref=$26, acquired_value=$27, grade=$28, for_trade=$29, dirty=-1 WHERE id=$30 AND dirty=0", [.. values, mine.Id], tx);
            else
            {
                var card = cards.GetValueOrDefault(S(o, "card_id")) ?? CardFrom(o);
                Run("INSERT INTO items (card_id, name, set_code, set_name, number, rarity, colors, type_line, mana_value, finish, condition, lang, " +
                    "qty, price, location, tags, note, altered, misprint, signed, signed_by, updated_at, cloud_at, acquired_at, acquired_how, acquired_ref, acquired_value, grade, for_trade, added_at, session_id, session_name, store, card_json, " +
                    "cloud_id, dirty) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,'','','',$31,$32,-1)",
                    [.. values, S(o, "added_at") is { Length: > 18 } a ? a[..19] : Now(), CardJson.Write(card), id], tx);
                changed++;
            }
        }
        Run("UPDATE items SET dirty = 0 WHERE dirty = -1", [], tx);
        tx.Commit();
        return changed;

        CardInfo CardFrom(JsonObject o)
        {
            var cid = S(o, "card_id");
            var image = Guid.TryParse(cid, out _) ? $"https://cards.scryfall.io/normal/front/{cid[0]}/{cid[1]}/{cid}.jpg" : "";
            string finish = S(o, "finish");
            var price = N(o, "price");
            return new CardInfo(cid, S(o, "name"), S(o, "set_code"), S(o, "set_name"), S(o, "number"), "", "", finish, "", "",
                finish is "foil" or "etched" ? null : price, finish == "foil" ? price : null, finish == "etched" ? price : null, image,
                S(o, "rarity"), S(o, "colors"), S(o, "type_line"), S(o, "lang") is { Length: > 0 } l ? l : "en") { ManaValue = N(o, "mana_value") };
        }
    }
}
