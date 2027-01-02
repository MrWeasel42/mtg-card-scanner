using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;

namespace CardScanner.Core.Cloud;

public sealed record SyncResult(int Sent, int Deleted, int Received)
{
    public bool Nothing => Sent + Deleted + Received == 0;
    /// <summary>Copies that came off the wishlist because a session added them.</summary>
    public int Wished { get; init; }
    /// <summary>Cards a session added that are on the wishlist in another printing: the web pages ask about them (#wishcheck).</summary>
    public int WishAsks { get; init; }
    /// <summary>Scanned proxies that went on the list of proxies.</summary>
    public int Proxies { get; init; }
}

/// <summary>
/// Two-way sync between the collection on this PC and the cloud library: the C# side of machine/sorter/cloud.py. Each run
/// sends what changed here, then takes what changed anywhere else; the newest change to a line wins. A binder or box in the
/// apps is a location here. The cloud purges deleted lines after KeepDays, so a PC that was away longer first checks its
/// whole collection against the cloud instead of sending old lines back.
/// </summary>
public sealed class CloudSync(CloudAccount account, string inventoryPath)
{
    public const int KeepDays = 30;
    private const int Page = 1000;
    private const string Epoch = "1970-01-01T00:00:00+00:00";
    private static readonly TimeSpan StaleAfter = TimeSpan.FromDays(KeepDays - 1);   // a day spare for clock drift
    /// <summary>A line can be saved a moment after its timestamp, so each pull looks back a little.</summary>
    private static readonly TimeSpan LookBack = TimeSpan.FromMinutes(2);

    private readonly SemaphoreSlim _one = new(1, 1);

    /// <summary>Card details from the card database, for lines that come in.</summary>
    public Func<IReadOnlyCollection<string>, IReadOnlyDictionary<string, CardInfo>>? Lookup { get; set; }

    /// <summary>Call it from a background thread. Safe to call any time; a second call waits for the first.</summary>
    public async Task<SyncResult> RunAsync(CancellationToken ct = default)
    {
        await _one.WaitAsync(ct);
        try
        {
            using var inv = new Inventory(inventoryPath);        // its own connection: the pages keep using theirs
            var user = account.Login?.UserId ?? throw new CloudException(401, "Not signed in.");
            if (inv.CloudState("user") != user) inv.StartCloudOver(user);
            bool full = inv.CloudState("items_since").Length == 0;
            if (!full && Stale(inv)) { await ResyncAsync(inv, ct); full = true; }

            var marks = await MarksAsync(ct);
            bool same = !full && marks is not null && marks == inv.CloudState("marks") && Settled(inv);      // nothing new in the cloud since the last sync
            if (!same) await PullFoldersAsync(inv, ct);          // first: a location that is already a binder must not become a second one
            int sent = await PushAsync(inv, user, ct);
            int deleted = await PushDeletesAsync(inv, ct);
            var (wished, asks) = await CheckWishesAsync(inv, ct);
            int proxies = await SendProxiesAsync(inv, ct);
            int received = 0;
            if (!same)
            {
                received = await PullItemsAsync(inv, full, ct);
                await PullDecksAsync(inv, ct);
                await PullOpenedAsync(inv, ct);
                // only once every table is settled (see From): until then a late change can still turn up
                inv.SetCloudState("marks", marks is not null && Settled(inv) ? marks : "");
            }
            inv.SetCloudState("last_pull", DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture));
            return new SyncResult(sent, deleted, received) { Wished = wished, WishAsks = asks, Proxies = proxies };
        }
        finally { _one.Release(); }
    }

    private static bool Settled(Inventory inv) => new[] { "folders", "items", "decks", "deck_cards", "logs" }
        .All(k => inv.CloudState(k + "_since") is { Length: > 0 } since && inv.CloudState(k + "_seen") == "ok|" + since);

    /// <summary>The newest change in each of the cloud's tables, in one small request instead of a question to every table each
    /// minute. Null when it can't be told; then the tables are asked. The same as marks() in app/js/core.js.</summary>
    private async Task<string?> MarksAsync(CancellationToken ct)
    {
        try { return (await account.CallAsync(HttpMethod.Post, "rpc/sync_marks", new JsonObject(), ct: ct) as JsonObject)?.ToJsonString(); }
        catch (CloudException e) when (e.Status is 404 or >= 500) { return null; }
    }

    private static bool Stale(Inventory inv) =>
        !DateTime.TryParse(inv.CloudState("last_pull"), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var last)
        || DateTime.UtcNow - last > StaleAfter;

    private async Task<List<JsonObject>> GetAsync(string path, CancellationToken ct) =>
        [.. (await account.CallAsync(HttpMethod.Get, path, ct: ct) as JsonArray ?? []).OfType<JsonObject>()];

    private async Task ResyncAsync(Inventory inv, CancellationToken ct)
    {
        var live = new HashSet<string>();
        for (int off = 0; ; off += Page)
        {
            var rows = await GetAsync($"items?select=id&deleted=is.false&order=id.asc&offset={off}&limit={Page}", ct);
            foreach (var r in rows) live.Add((string)r["id"]!);
            if (rows.Count < Page) break;
        }
        inv.DropPurged(live, KeepDays);
        inv.SaveCloudFolders([], replaceAll: true);              // purged binders must not be used again
        inv.ForgetDecks();
        inv.SetCloudState("folders_since", "");
        inv.SetCloudState("items_since", "");
    }

    /// <summary>The clock, so a test can move it.</summary>
    internal Func<DateTime> Now { get; set; } = () => DateTime.UtcNow;

    /// <summary>
    /// Where the next pull starts: a bit before the newest change seen. Once such a look back has come LookBack after that change
    /// arrived, nothing older can still turn up, and only what's newer is asked for. (Looking back every time downloaded the last
    /// import again every minute, about 1 GB in a day.) The same rule is in app/js/core.js.
    /// </summary>
    private static string From(Inventory inv, string key, string since) => since.Length == 0 ? Epoch
        : inv.CloudState(key + "_seen") == "ok|" + since ? since
        : DateTimeOffset.Parse(since, CultureInfo.InvariantCulture).Subtract(LookBack).ToString("O", CultureInfo.InvariantCulture);

    /// <summary>Saves how far a pull that began at <paramref name="began"/> got.</summary>
    private void Pulled(Inventory inv, string key, string since, string newest, DateTime began)
    {
        var seen = inv.CloudState(key + "_seen").Split('|', 2);  // "ok" or when it arrived | the newest change
        if (since.Length == 0 || newest != since || seen.Length < 2 || seen[1] != newest)
            inv.SetCloudState(key + "_seen", Now().ToString("O", CultureInfo.InvariantCulture) + "|" + newest);
        else if (seen[0] != "ok" && began - DateTime.Parse(seen[0], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind) >= LookBack)
            inv.SetCloudState(key + "_seen", "ok|" + newest);
        inv.SetCloudState(key + "_since", newest);
    }

    private static string Newest(string a, string b) =>
        a.Length == 0 || DateTimeOffset.Parse(b, CultureInfo.InvariantCulture) > DateTimeOffset.Parse(a, CultureInfo.InvariantCulture) ? b : a;

    private async Task PullFoldersAsync(Inventory inv, CancellationToken ct)
    {
        var since = inv.CloudState("folders_since");
        var began = Now();
        var (from, newest) = (Uri.EscapeDataString(From(inv, "folders", since)), since);
        for (int off = 0; ; off += Page)
        {
            var rows = await GetAsync($"folders?select=id,name,kind,deleted,updated_at&updated_at=gt.{from}&order=updated_at.asc,id.asc&offset={off}&limit={Page}", ct);
            inv.SaveCloudFolders(rows.Select(r => new CloudFolder((string)r["id"]!, (string?)r["name"] ?? "", (string?)r["kind"] ?? "", (bool?)r["deleted"] ?? false)));
            foreach (var r in rows) newest = Newest(newest, (string)r["updated_at"]!);
            if (rows.Count < Page) break;
        }
        Pulled(inv, "folders", since, newest, began);
    }

    /// <summary>The decks from the Decks page, to sort with. They only come in: decks are edited in the web app's pages.</summary>
    private async Task PullDecksAsync(Inventory inv, CancellationToken ct)
    {
        foreach (var (table, columns) in new[] { ("decks", "id,name,format"), ("deck_cards", "id,deck_id,card_id,name,qty,board") })
        {
            var since = inv.CloudState(table + "_since");
            var began = Now();
            var (from, newest) = (Uri.EscapeDataString(From(inv, table, since)), since);
            var live = since.Length == 0 ? "&deleted=is.false" : "";
            for (int off = 0; ; off += Page)
            {
                var rows = await GetAsync($"{table}?select={columns},deleted,updated_at&updated_at=gt.{from}{live}&order=updated_at.asc,id.asc&offset={off}&limit={Page}", ct);
                if (table == "decks") inv.SaveDecks(rows); else inv.SaveDeckCards(rows);
                foreach (var r in rows) newest = Newest(newest, (string)r["updated_at"]!);
                if (rows.Count < Page) break;
            }
            Pulled(inv, table, since, newest.Length > 0 ? newest : Epoch, began);
        }
    }

    /// <summary>The packs and boxes from the "Opened packs and boxes" page, and the amounts that decide which basic lands count. They only come in, like the decks.</summary>
    private async Task PullOpenedAsync(Inventory inv, CancellationToken ct)
    {
        var since = inv.CloudState("logs_since");
        var began = Now();
        var (from, newest) = (Uri.EscapeDataString(From(inv, "logs", since)), since);
        for (int off = 0; ; off += Page)
        {
            var rows = await GetAsync($"logs?select=id,kind,day,data,deleted,updated_at&kind=in.(opened,basicsrule)&updated_at=gt.{from}&order=updated_at.asc,id.asc&offset={off}&limit={Page}", ct);
            inv.SaveOpened(rows);
            foreach (var r in rows) newest = Newest(newest, (string)r["updated_at"]!);
            if (rows.Count < Page) break;
        }
        Pulled(inv, "logs", since, newest.Length > 0 ? newest : Epoch, began);
    }

    private async Task<int> PushAsync(Inventory inv, string user, CancellationToken ct)
    {
        var rows = inv.TakeChanged();
        if (rows.Count == 0) return 0;
        var folders = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in inv.CloudFolders().Where(f => !f.Deleted && f.HoldsCards).OrderBy(f => f.Kind is "binder" or "box" or "trade" ? 0 : 1)) folders.TryAdd(f.Name.Trim(), f.Id);
        // a location that isn't a binder or box in the apps yet becomes a box
        var boxes = rows.Select(r => r.Location).Where(l => l.Length > 0 && !folders.ContainsKey(l)).Distinct(StringComparer.OrdinalIgnoreCase)
            .Select(l => new CloudFolder(BoxId(user, l), l, "box", false)).ToList();
        if (boxes.Count > 0)
        {
            await UpsertAsync("folders", boxes.Select(b => new JsonObject
                { ["id"] = b.Id, ["user_id"] = user, ["name"] = b.Name, ["kind"] = b.Kind, ["deleted"] = false }), ct);
            inv.SaveCloudFolders(boxes);
            foreach (var b in boxes) folders[b.Name] = b.Id;
        }
        foreach (var r in rows)
        {
            r.Row["user_id"] = user;
            r.Row["folder_id"] = r.Location.Length > 0 ? folders[r.Location] : null;
            if (r.IsNew) r.Row["source"] = "windows";            // a line that came from another app keeps its source
        }
        // every row of one request needs the same fields, so new and known lines, and new ones out of a box or up for trade, go separately
        foreach (var kind in rows.GroupBy(r => (r.IsNew, r.Row.ContainsKey("acquired_ref"), r.Row.ContainsKey("for_trade"))))
            foreach (var batch in kind.Chunk(500))
            {
                var saved = await UpsertAsync("items", batch.Select(r => r.Row), ct);
                inv.MarkSent(saved.Select(s => ((string)s["id"]!, (string)s["updated_at"]!)));
                inv.DropDeleted(saved.Where(s => (bool?)s["deleted"] ?? false).Select(s => (string)s["id"]!));   // the cloud keeps a deleted line deleted
            }
        return rows.Count;
    }

    private async Task<List<JsonObject>> UpsertAsync(string table, IEnumerable<JsonObject> rows, CancellationToken ct) =>
        [.. (await account.CallAsync(HttpMethod.Post, $"{table}?on_conflict=id&select=id,updated_at,deleted", new JsonArray([.. rows]),
            "resolution=merge-duplicates,return=representation", ct) as JsonArray ?? []).OfType<JsonObject>()];

    /// <summary>The same id the machine makes for this location (Python's uuid5), so both make one box, not two.</summary>
    public static string BoxId(string user, string location) => StableId($"{user}:box:{location.ToLowerInvariant()}");

    /// <summary>Always the same id for the same text.</summary>
    internal static string StableId(string text)
    {
        var space = Guid.Parse("5c1d7a3e-1f2b-4b8e-9c55-7a1b9e0d2f10").ToByteArray(bigEndian: true);
        var hash = SHA1.HashData([.. space, .. Encoding.UTF8.GetBytes(text)])[..16];
        hash[6] = (byte)((hash[6] & 0x0F) | 0x50);
        hash[8] = (byte)((hash[8] & 0x3F) | 0x80);
        return new Guid(hash, bigEndian: true).ToString();
    }

    private async Task<int> PushDeletesAsync(Inventory inv, CancellationToken ct)
    {
        var gone = inv.DeletedHere();
        foreach (var part in gone.Chunk(200))
        {
            await account.CallAsync(HttpMethod.Patch, $"items?id=in.({string.Join(",", part)})", new JsonObject { ["deleted"] = true }, "return=minimal", ct);
            inv.ForgetDeleted(part);
        }
        return gone.Count;
    }

    /// <summary>Tells the cloud what sessions added, so it goes off the wishlist (wish_added in supabase/migrations). A batch keeps its id until
    /// the answer is in, and the cloud counts it once, so a send that breaks off takes nothing off twice. Trouble here never stops the sync.</summary>
    private async Task<(int Taken, int Asks)> CheckWishesAsync(Inventory inv, CancellationToken ct)
    {
        int taken = 0, asks = 0;
        foreach (var (id, cards) in inv.WishQueue())
        {
            JsonNode? r;
            try { r = await account.CallAsync(HttpMethod.Post, "rpc/wish_added", new JsonObject { ["batch"] = id, ["cards"] = JsonNode.Parse(cards) }, ct: ct); }
            catch (CloudException ex) when (ex.Status != 401) { break; }      // it stays in the queue for the next sync
            inv.WishChecked(id);
            taken += (int?)r?["taken"] ?? 0;
            asks += (int?)r?["ask"] ?? 0;
        }
        return (taken, asks);
    }

    /// <summary>Scanned proxies go on the list of proxies (proxy_added in supabase/migrations). The cloud counts a batch once. Trouble here never stops the sync.</summary>
    private async Task<int> SendProxiesAsync(Inventory inv, CancellationToken ct)
    {
        int sent = 0;
        foreach (var (id, cards) in inv.ProxyQueue())
        {
            JsonNode? r;
            try { r = await account.CallAsync(HttpMethod.Post, "rpc/proxy_added", new JsonObject { ["batch"] = id, ["cards"] = JsonNode.Parse(cards) }, ct: ct); }
            catch (CloudException ex) when (ex.Status != 401) { break; }      // it stays in the queue for the next sync
            inv.ProxiesSent(id);
            sent += (int?)r?["added"] ?? 0;
        }
        return sent;
    }

    private async Task<int> PullItemsAsync(Inventory inv, bool full, CancellationToken ct)
    {
        var since = inv.CloudState("items_since");
        var began = Now();
        var (from, newest, changed) = (Uri.EscapeDataString(From(inv, "items", since)), since, 0);
        var live = full ? "&deleted=is.false" : "";              // everything from scratch: old deletes don't matter
        const string columns = "id,card_id,name,set_code,set_name,number,rarity,type_line,mana_value,colors,finish,condition,lang,qty,price,tags,note," +
                               "location,folder_id,altered,misprint,signed,signed_by,acquired_at,acquired_how,acquired_ref,acquired_value,grade,for_trade,added_at,updated_at,deleted";
        for (int off = 0; ; off += Page)
        {
            var rows = await GetAsync($"items?select={columns}&updated_at=gt.{from}{live}&order=updated_at.asc,id.asc&offset={off}&limit={Page}", ct);
            changed += inv.Receive(rows, Lookup);
            foreach (var r in rows) newest = Newest(newest, (string)r["updated_at"]!);
            if (rows.Count < Page) break;
        }
        Pulled(inv, "items", since, newest.Length > 0 ? newest : Epoch, began);
        return changed;
    }
}
