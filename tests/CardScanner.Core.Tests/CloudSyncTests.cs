using System.Net;
using System.Text.Json.Nodes;
using System.Web;
using CardScanner.Core.Catalog;
using CardScanner.Core.Cloud;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>Two-way sync against a pretend Supabase: the C# side of machine/sorter/test_cloud.py.</summary>
public class CloudSyncTests : IDisposable
{
    private sealed class FakeCloud : HttpMessageHandler
    {
        private int _t;
        public Dictionary<string, SortedDictionary<string, JsonObject>> Tables { get; } = new() { ["items"] = [], ["folders"] = [], ["decks"] = [], ["deck_cards"] = [], ["logs"] = [], ["devices"] = [] };
        public string User = "11111111-1111-1111-1111-111111111111";
        public int Logins;
        public bool RefuseRefresh, FailItems, NoMarks;
        public int Asked;
        public string Stamp() => DateTimeOffset.UtcNow.AddHours(-10).AddMinutes(5 * ++_t).ToString("yyyy-MM-ddTHH:mm:ss.ffffff+00:00");

        public void Put(string table, JsonObject row)
        {
            var id = (string)row["id"]!;
            var old = Tables[table].GetValueOrDefault(id) ?? [];
            foreach (var (k, v) in row) old[k] = v?.DeepClone();
            old["updated_at"] = Stamp();
            Tables[table][id] = old;
        }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            static HttpResponseMessage Json(JsonNode? n, HttpStatusCode s = HttpStatusCode.OK) => new(s) { Content = new StringContent(n?.ToJsonString() ?? "") };
            var body = req.Content is null ? null : JsonNode.Parse(await req.Content.ReadAsStringAsync(ct));
            var uri = req.RequestUri!;
            if (uri.AbsolutePath == "/auth/v1/logout") return Json(null);
            if (uri.AbsolutePath.StartsWith("/auth/"))
            {
                if (uri.Query.Contains("refresh_token") && RefuseRefresh) return Json(new JsonObject { ["msg"] = "Invalid Refresh Token" }, HttpStatusCode.BadRequest);
                if ((string?)body!["password"] == "wrong") return Json(new JsonObject { ["msg"] = "Invalid login credentials" }, HttpStatusCode.BadRequest);
                Logins++;
                return Json(new JsonObject { ["access_token"] = "a" + Logins, ["refresh_token"] = "r" + Logins, ["expires_in"] = 3600, ["user"] = new JsonObject { ["id"] = User } });
            }
            Assert.StartsWith("Bearer a", req.Headers.GetValues("Authorization").Single());
            var table = uri.AbsolutePath.Split('/')[^1];
            Asked++;
            if (table == "sync_marks")
                return NoMarks ? Json(new JsonObject { ["message"] = "no such function" }, HttpStatusCode.NotFound)
                    : Json(new JsonObject([.. new[] { "folders", "items", "decks", "deck_cards", "logs" }.Select(t => KeyValuePair.Create(t, (JsonNode?)Tables[t].Values.Select(r => (string)r["updated_at"]!).Max()))]));
            if (table == "wish_added")
            {
                if (FailWishes) return Json(new JsonObject { ["message"] = "down" }, HttpStatusCode.InternalServerError);
                Wishes.Add(body!.AsObject());
                return Json(new JsonObject { ["taken"] = 2, ["ask"] = 1 });
            }
            if (table == "proxy_added")
            {
                if (FailWishes) return Json(new JsonObject { ["message"] = "down" }, HttpStatusCode.InternalServerError);
                Proxies.Add(body!.AsObject());
                return Json(new JsonObject { ["added"] = 3 });
            }
            if (FailItems && table == "items") return Json(new JsonObject { ["message"] = "down" }, HttpStatusCode.InternalServerError);
            var q = HttpUtility.ParseQueryString(uri.Query);
            var rows = Tables[table];
            if (req.Method == HttpMethod.Post)
            {
                Assert.Single(body!.AsArray().Select(r => string.Join(",", r!.AsObject().Select(p => p.Key).Order())).Distinct());   // PGRST102
                foreach (var r in body.AsArray())                 // trigger keep_deleted: a deleted line stays deleted
                    Put(table, table == "items" && rows.TryGetValue((string)r!["id"]!, out var was) && ((bool?)was["deleted"] ?? false)
                        ? new JsonObject { ["id"] = (string)r["id"]! } : r!.AsObject());
                return Json(new JsonArray([.. body.AsArray().Select(r => rows[(string)r!["id"]!]).Select(r => (JsonNode)new JsonObject
                    { ["id"] = (string)r["id"]!, ["updated_at"] = (string)r["updated_at"]!, ["deleted"] = (bool?)r["deleted"] ?? false })]));
            }
            if (req.Method == HttpMethod.Patch)
            {
                foreach (var id in q["id"]![4..^1].Split(','))
                    if (rows.ContainsKey(id)) { var c = (JsonObject)body!.DeepClone(); c["id"] = id; Put(table, c); }
                return Json(null);
            }
            var list = rows.Values.AsEnumerable();
            if (q["updated_at"] is { } since) list = list.Where(r => DateTimeOffset.Parse((string)r["updated_at"]!) > DateTimeOffset.Parse(since[3..]));
            if (q["deleted"] == "is.false") list = list.Where(r => !((bool?)r["deleted"] ?? false));
            list = list.OrderBy(r => (string)r["updated_at"]!).Skip(int.Parse(q["offset"]!)).Take(int.Parse(q["limit"]!));
            var page = list.Select(r => r.DeepClone()).ToArray();
            if (table == "items") ItemsSent += page.Length;
            return Json(new JsonArray(page));
        }

        public int ItemsSent;
        public bool FailWishes;
        public List<JsonObject> Proxies { get; } = [];
        public List<JsonObject> Wishes { get; } = [];
        public JsonObject Item(string name) => Tables["items"].Values.Single(i => (string)i["name"]! == name && !((bool?)i["deleted"] ?? false));
    }

    private readonly string _dir = Directory.CreateTempSubdirectory("mtg-cloud-test-").FullName;
    private readonly FakeCloud _cloud = new();
    private readonly CloudAccount _account;
    private readonly CloudSync _sync;
    private readonly Inventory _inv;
    private CloudLogin? _saved;

    public CloudSyncTests()
    {
        var path = Path.Combine(_dir, "inventory.sqlite");
        _inv = new Inventory(path);
        _account = new CloudAccount(new HttpClient(_cloud), null, l => _saved = l);
        _sync = new CloudSync(_account, path);
    }

    public void Dispose() { _inv.Dispose(); Directory.Delete(_dir, true); }

    private static CardInfo Card(string name, decimal price) => new(name.ToLowerInvariant().Replace(' ', '-'), name, "M10", "Magic 2010", "1", "", "", "nonfoil",
        "", "", price, null, null, "https://img.example/x.jpg", "common", "R", "Instant");
    private void Add(string name, string location = "Box 1") => _inv.Commit([new SessionCard { Card = Card(name, 2), Price = 2 }], "s", "S", "Home", location);
    private InventoryItem? Line(string name) => _inv.Query(new()).Items.SingleOrDefault(i => i.Name == name);
    private void Change(string name, InventoryChanges ch) => _inv.Edit(new InventoryFilter { Ids = [Line(name)!.Id] }, ch);
    private Task<string> SignIn() => _account.SignInAsync(" me@example.com ", "pw");
    private static JsonObject Phone(string id, string name, string? folder = null) => new()
    {
        ["id"] = id, ["card_id"] = "0000579f-7b35-4ed3-b44c-db2a538066fe", ["name"] = name, ["set_code"] = "CMM", ["qty"] = 2, ["finish"] = "foil", ["price"] = 3.5,
        ["condition"] = "Near Mint", ["folder_id"] = folder, ["deleted"] = false, ["tags"] = new JsonArray("new"), ["source"] = "phone",
    };

    [Fact]
    public async Task LinesAlreadyDownloadedAreNotDownloadedAgainEveryMinute()
    {
        var clock = DateTime.UtcNow; _sync.Now = () => clock;
        await SignIn();
        foreach (var id in new[] { "a", "b", "c" }) _cloud.Put("items", Phone(id, "Card " + id));
        await _sync.RunAsync(); Assert.Equal(3, _cloud.ItemsSent);
        clock = clock.AddMinutes(1); await _sync.RunAsync(); Assert.Equal(4, _cloud.ItemsSent);     // still looking back (this cloud saves a line a minute)
        clock = clock.AddMinutes(5); await _sync.RunAsync(); Assert.Equal(5, _cloud.ItemsSent);     // the last look back
        clock = clock.AddMinutes(1); await _sync.RunAsync(); Assert.Equal(5, _cloud.ItemsSent);
        _cloud.Put("items", Phone("d", "Card d")); await _sync.RunAsync();
        Assert.Equal(6, _cloud.ItemsSent); Assert.NotNull(Line("Card d"));
    }

    [Fact]
    public async Task Nothing_new_is_one_question()
    {
        var clock = DateTime.UtcNow; _sync.Now = () => clock;
        await SignIn();
        _cloud.Put("folders", new JsonObject { ["id"] = "f", ["name"] = "Box", ["kind"] = "box", ["deleted"] = false });
        _cloud.Put("items", Phone("a", "Card a", "f"));
        for (int i = 0; i < 3; i++) { await _sync.RunAsync(); clock = clock.AddMinutes(5); }
        _cloud.Asked = 0; await _sync.RunAsync(); Assert.Equal(1, _cloud.Asked);
        _cloud.Put("items", Phone("b", "Card b", "f")); Assert.Equal(1, (await _sync.RunAsync()).Received); Assert.NotNull(Line("Card b"));
        for (int i = 0; i < 3; i++) { await _sync.RunAsync(); clock = clock.AddMinutes(5); }
        Add("Opt"); _cloud.Asked = 0; Assert.Equal(1, (await _sync.RunAsync()).Sent); Assert.True(_cloud.Asked >= 2);   // changes made here still go up
        _cloud.NoMarks = true; _cloud.Put("items", Phone("c", "Card c", "f")); await _sync.RunAsync(); Assert.NotNull(Line("Card c"));
    }

    [Fact]
    public async Task What_a_session_adds_is_checked_against_the_wishlist_once()
    {
        await SignIn();
        await _sync.RunAsync();
        SessionCard One(string name, string finish = "nonfoil") => new() { Card = Card(name, 2), Price = 2, Finish = finish };
        List<SessionCard> cards = [One("Opt"), One("Opt"), One("Opt", "foil"), One("Bolt")];
        _inv.Commit(cards, "s", "S");
        _cloud.FailWishes = true;                                 // trouble: the cards still sync, and it's tried again
        Assert.Equal((3, 0), (await _sync.RunAsync() is var a ? a.Sent : 0, a.Wished));
        _cloud.FailWishes = false;
        var r = await _sync.RunAsync();
        Assert.Equal((2, 1), (r.Wished, r.WishAsks));
        var sent = Assert.Single(_cloud.Wishes);
        Assert.True(Guid.TryParse((string)sent["batch"]!, out _));
        Assert.Equal(["Bolt M10 1 nonfoil 1", "Opt M10 1 foil 1", "Opt M10 1 nonfoil 2"], sent["cards"]!.AsArray().Select(c => $"{c!["name"]} {c["set_code"]} {c["number"]} {c["finish"]} {c["qty"]}").Order());
        // added before, moved, edited, or in from another app: nothing new
        _inv.Commit(cards, "s", "S");
        Change("Bolt", new InventoryChanges { Location = "Box 9", Condition = "Damaged" });
        _cloud.Put("items", Phone("p", "From the phone"));
        await _sync.RunAsync();
        Assert.Single(_cloud.Wishes);
        // cards put in a list aren't owned
        _cloud.Put("folders", new JsonObject { ["id"] = "l", ["name"] = "Cube", ["kind"] = "list", ["deleted"] = false });
        await _sync.RunAsync();
        Add("Ponder", "Cube"); await _sync.RunAsync();
        Assert.Single(_cloud.Wishes);
        Add("Ponder"); await _sync.RunAsync();
        Assert.Equal(2, _cloud.Wishes.Count);
    }

    [Fact]
    public async Task A_scanned_proxy_goes_on_the_list_of_proxies_and_never_in_the_collection()
    {
        await SignIn();
        await _sync.RunAsync();
        SessionCard One(string name, bool proxy, string verdict = "") => new() { Card = Card(name, 2), Price = 2, Proxy = proxy, Verdict = verdict };
        List<SessionCard> cards = [One("Mox", true), One("Mox", true), One("Opt", true), One("Opt", false), One("Bolt", true, "wrong")];
        var r = _inv.Commit(cards, "s", "S");
        Assert.Equal((1, 3), (r.Added, r.Proxies));
        Assert.Equal([true, true, true, true, false], cards.Select(c => c.Committed));
        _cloud.FailWishes = true;                                 // trouble: it's tried again
        Assert.Equal((1, 0), (await _sync.RunAsync() is var a ? a.Sent : 0, a.Proxies));
        _cloud.FailWishes = false;
        Assert.Equal(3, (await _sync.RunAsync()).Proxies);
        _inv.Commit(cards, "s", "S");                             // added before: nothing new
        await _sync.RunAsync();
        var sent = Assert.Single(_cloud.Proxies);
        Assert.Equal(["Mox 2", "Opt 1"], sent["cards"]!.AsArray().Select(c => $"{c!["name"]} {c["qty"]}"));
        Assert.Equal("Opt", (string)Assert.Single(_cloud.Tables["items"].Values)["name"]!);
    }

    [Fact]
    public async Task ThePcsAddressIsSavedOnceAndFollowsAChange()
    {
        await _account.SignInAsync("a@b.c", "right");
        var share = new DeviceShare(_account, "ERIC-PC");
        await share.SaveAsync("10.69.1.151");
        var row = Assert.Single(_cloud.Tables["devices"].Values); var stamp = (string)row["updated_at"]!;
        Assert.Equal(("pc", "ERIC-PC", "10.69.1.151"), ((string)row["kind"]!, (string)row["name"]!, (string)row["address"]!));
        await share.SaveAsync("10.69.1.151");                     // nothing new: the cloud isn't asked
        Assert.Equal(stamp, (string)Assert.Single(_cloud.Tables["devices"].Values)["updated_at"]!);
        await new DeviceShare(_account, "Eric-PC").SaveAsync("10.69.1.111");     // after a restart: the same line, new address
        Assert.Equal("10.69.1.111", (string)Assert.Single(_cloud.Tables["devices"].Values)["address"]!);
        await share.SaveAsync("");
        Assert.Equal("", (string)Assert.Single(_cloud.Tables["devices"].Values)["address"]!);
    }

    [Fact]
    public async Task Changes_go_both_ways_without_ping_pong()
    {
        Add("Lightning Bolt"); Add("Opt");
        await SignIn();
        Assert.Equal(new SyncResult(2, 0, 0), await _sync.RunAsync());
        var box = Assert.Single(_cloud.Tables["folders"].Values);
        Assert.Equal(("Box 1", "box"), ((string)box["name"]!, (string)box["kind"]!));
        Assert.Equal("windows", (string)_cloud.Item("Opt")["source"]!);
        Assert.True((await _sync.RunAsync()).Nothing);

        _cloud.Put("items", Phone("p1", "Sol Ring", (string)box["id"]!));
        _cloud.Put("items", new JsonObject { ["id"] = (string)_cloud.Item("Lightning Bolt")["id"]!, ["qty"] = 7 });
        Assert.Equal(new SyncResult(0, 0, 2), await _sync.RunAsync());
        var sol = Line("Sol Ring")!;
        Assert.Equal((2, "foil", "Box 1", 3.5m, 7), (sol.Qty, sol.Finish, sol.Location, sol.Price, Line("Lightning Bolt")!.Qty));
        Assert.Equal("https://cards.scryfall.io/normal/front/0/0/0000579f-7b35-4ed3-b44c-db2a538066fe.jpg", sol.ImageUrl);
        Assert.Equal(["new"], sol.Tags);
        Assert.True((await _sync.RunAsync()).Nothing);

        Change("Lightning Bolt", new() { Qty = 3 });             // a line of ours and one from the phone in the same go
        Change("Sol Ring", new() { Condition = "Damaged" });
        Add("Shock", "New box");
        Assert.Equal(3, (await _sync.RunAsync()).Sent);
        Assert.Equal((3, "Damaged", "phone"), ((int)_cloud.Item("Lightning Bolt")["qty"]!, (string)_cloud.Item("Sol Ring")["condition"]!, (string)_cloud.Item("Sol Ring")["source"]!));

        Change("Shock", new() { Signed = true, SignedBy = "Christopher Rush" });      // signed goes both ways too
        _cloud.Put("items", new JsonObject { ["id"] = "p1", ["signed"] = true, ["signed_by"] = "Mark Tedin" });
        await _sync.RunAsync();
        Assert.Equal((true, "Christopher Rush"), ((bool)_cloud.Item("Shock")["signed"]!, (string)_cloud.Item("Shock")["signed_by"]!));
        Assert.Equal((true, "Mark Tedin"), (Line("Sol Ring")!.Signed, Line("Sol Ring")!.SignedBy));

        _inv.Delete(new InventoryFilter { Ids = [Line("Sol Ring")!.Id] });
        Assert.Equal(1, (await _sync.RunAsync()).Deleted);
        Assert.True((bool)_cloud.Tables["items"]["p1"]["deleted"]!);
        _cloud.Put("items", new JsonObject { ["id"] = (string)_cloud.Item("Opt")["id"]!, ["deleted"] = true });
        await _sync.RunAsync();
        Assert.Null(Line("Opt"));
        Assert.True((await _sync.RunAsync()).Nothing);
    }

    [Fact]
    public async Task The_amounts_for_basic_lands_come_in()
    {
        Assert.Equal(BasicRule.Usual, _inv.Basics);
        _cloud.Put("logs", new JsonObject { ["id"] = "r", ["kind"] = "basicsrule", ["deleted"] = false, ["data"] = new JsonObject { ["over"] = 1.25, ["art"] = 0.3 } });
        Add("Opt"); await SignIn(); await _sync.RunAsync();
        Assert.Equal(new BasicRule(1.25m, 0.3m), _inv.Basics);
        _cloud.Put("logs", new JsonObject { ["id"] = "r", ["data"] = new JsonObject { ["over"] = 0, ["art"] = 0 } });
        await _sync.RunAsync();
        Assert.Equal(new BasicRule(0, 0), _inv.Basics);
    }

    [Fact]
    public async Task Cards_out_of_a_box_keep_their_own_line_and_say_which_box()
    {
        void Box(string id, bool done) => _cloud.Put("logs", new JsonObject { ["id"] = id, ["kind"] = "opened", ["day"] = "2026-12-29", ["deleted"] = false,
            ["data"] = new JsonObject { ["name"] = "Foundations box", ["price"] = 119.99, ["done"] = done } });
        Box("b1", false); Box("b2", true);
        Add("Opt");
        await SignIn(); await _sync.RunAsync();
        var box = Assert.Single(_inv.Opened());                                              // a finished one can't be picked
        Assert.Equal(new OpenedBox("b1", "Foundations box", "2026-12-29", 119.99m), box);
        SessionCard Opt() => new() { Card = Card("Opt", 2), Price = 2 };
        _inv.Commit([Opt(), Opt()], "s2", "S", "Home", "Box 1", from: box);
        Assert.Equal(1, (await _sync.RunAsync()).Sent);
        var row = _cloud.Tables["items"].Values.Single(i => (string?)i["acquired_ref"] == "b1");
        Assert.Equal((2, "opened", "2026-12-29", 2m), ((int)row["qty"]!, (string)row["acquired_how"]!, (string)row["acquired_at"]!, (decimal)row["acquired_value"]!));

        _cloud.Put("items", new JsonObject { ["id"] = (string)row["id"]!, ["purchase_price"] = 60 });      // the web app splits the price
        await _sync.RunAsync();
        Add("Opt");                                                                          // later scans join the plain line, not the box's
        _inv.Edit(new InventoryFilter { Text = "Opt" }, new() { Condition = "Damaged" });
        await _sync.RunAsync();
        Assert.Equal([2, 2], _cloud.Tables["items"].Values.Select(i => (int)i["qty"]!));
        Assert.Equal(("b1", 60), ((string)row["acquired_ref"]!, (int)row["purchase_price"]!));
        Box("b1", true);
        await _sync.RunAsync();
        Assert.Empty(_inv.Opened());
        Assert.True((await _sync.RunAsync()).Nothing);
    }

    [Fact]
    public async Task A_collection_from_before_boxes_learns_which_cards_came_from_one()
    {
        Add("Opt");
        await SignIn(); await _sync.RunAsync();
        var path = Path.Combine(_dir, "inventory.sqlite");
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False"))
        {
            con.Open();
            foreach (var col in new[] { "acquired_at", "acquired_how", "acquired_ref", "acquired_value" })
            {
                using var c = con.CreateCommand();
                c.CommandText = $"ALTER TABLE items DROP COLUMN {col}";
                c.ExecuteNonQuery();
            }
        }
        _cloud.Put("items", new JsonObject { ["id"] = (string)_cloud.Item("Opt")["id"]!, ["acquired_ref"] = "b1", ["acquired_how"] = "opened" });
        using (var again = new Inventory(path)) { }
        Assert.Equal(new SyncResult(0, 0, 1), await _sync.RunAsync());                       // nothing is sent back
        Add("Opt");
        Assert.Equal(2, _inv.Query(new()).Lines);
    }

    [Fact]
    public async Task A_graded_card_comes_in_keeps_its_price_and_never_joins_a_plain_copy()
    {
        Add("Opt");
        await SignIn(); await _sync.RunAsync();
        var path = Path.Combine(_dir, "inventory.sqlite");
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False"))
        {
            con.Open();                                                                      // a collection from before graded cards
            using var c = con.CreateCommand();
            c.CommandText = "ALTER TABLE items DROP COLUMN grade";
            c.ExecuteNonQuery();
        }
        var id = (string)_cloud.Item("Opt")["id"]!;
        var grade = new JsonObject { ["co"] = "TAG", ["g"] = "10", ["tier"] = "", ["cert"] = "Y1", ["my"] = null, ["v"] = 450 };
        _cloud.Put("items", new JsonObject { ["id"] = id, ["grade"] = grade, ["price"] = 450 });
        using (var again = new Inventory(path)) { }
        Assert.Equal(new SyncResult(0, 0, 1), await _sync.RunAsync());
        var graded = new InventoryFilter { Special = "graded" };
        var slab = Assert.Single(_inv.Query(graded).Items);
        Assert.Equal(("TAG 10 #Y1", 450m), (slab.Grade, slab.Price));
        Assert.Equal(1, _inv.Query(new() { Text = "tag 10" }).Lines);

        Add("Opt");                                                                          // a plain copy: a line of its own
        Assert.Equal((2, 1), (_inv.Query(new()).Lines, _inv.Query(graded).Cards));
        _inv.Edit(graded, new() { Finish = "foil", PriceFactor = 2, PriceSet = 1, Store = "Home" }, (_, _) => 5m);
        Assert.Equal((450m, "Home"), (_inv.Query(graded).Items[0].Price, _inv.Query(graded).Items[0].Store));
        await _sync.RunAsync();
        Assert.Equal(grade.ToJsonString(), _cloud.Tables["items"][id]["grade"]!.ToJsonString());       // sent without touching the grade
        Assert.Empty(_inv.PackLines(graded));
        Assert.Equal("BGS 10 Black Label", Inventory.GradeText(new JsonObject { ["co"] = "BGS", ["g"] = "10", ["tier"] = "black" }));
        Assert.Equal("TAG 10 (est. price)", Inventory.GradeText(new JsonObject { ["co"] = "TAG", ["g"] = "10", ["est"] = new JsonObject { ["v"] = 9 } }));
        Assert.Null(Inventory.GradeText(null));
    }

    [Fact]
    public async Task A_scanned_copy_never_joins_a_line_that_is_up_for_trade()
    {
        Add("Opt");
        await SignIn(); await _sync.RunAsync();
        var path = Path.Combine(_dir, "inventory.sqlite");
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={path};Pooling=False"))
        {
            con.Open();                                                                      // a collection from before the list
            using var c = con.CreateCommand();
            c.CommandText = "ALTER TABLE items DROP COLUMN for_trade";
            c.ExecuteNonQuery();
        }
        var id = (string)_cloud.Item("Opt")["id"]!;
        _cloud.Put("items", new JsonObject { ["id"] = id, ["for_trade"] = true, ["qty"] = 2 });
        using (var again = new Inventory(path)) { }
        Assert.Equal(new SyncResult(0, 0, 1), await _sync.RunAsync());
        (int, bool)[] Lines() => [.. _cloud.Tables["items"].Values.Select(i => ((int)i["qty"]!, (bool?)i["for_trade"] ?? false)).Order()];

        Add("Opt"); Add("Opt");                                                              // both on one line of their own
        await _sync.RunAsync();
        Assert.Equal([(2, false), (2, true)], Lines());

        _inv.Edit(new(), new() { Condition = "Damaged" }, everyCopy: false);                 // one copy of each: listed stays listed, not listed stays off
        await _sync.RunAsync();
        Assert.Equal([(1, false), (1, false), (1, true), (1, true)], Lines());

        foreach (var row in _cloud.Tables["items"].Values.ToList()) _cloud.Put("items", new JsonObject { ["id"] = (string)row["id"]!, ["for_trade"] = false });
        await _sync.RunAsync();
        Add("Opt");                                                                          // off the list again: scans join it like before
        await _sync.RunAsync();
        Assert.Equal([1, 1, 1, 2], _cloud.Tables["items"].Values.Select(i => (int)i["qty"]!).Order());
    }

    [Fact]
    public async Task Existing_binders_are_used_renames_come_in_and_wishlists_stay_out()
    {
        Add("Opt");
        _cloud.Put("folders", new JsonObject { ["id"] = "f1", ["name"] = "box 1", ["kind"] = "binder", ["deleted"] = false });
        _cloud.Put("folders", new JsonObject { ["id"] = "w", ["name"] = "Wants", ["kind"] = "wishlist", ["deleted"] = false });
        _cloud.Put("items", Phone("p1", "Sol Ring", "w"));
        _cloud.Put("items", Phone("p2", "Shock", "f1"));
        await SignIn();
        await _sync.RunAsync();
        Assert.Equal(2, _cloud.Tables["folders"].Count);
        Assert.Equal("f1", (string)_cloud.Item("Opt")["folder_id"]!);
        Assert.Null(Line("Sol Ring"));
        _cloud.Put("folders", new JsonObject { ["id"] = "f1", ["name"] = "Trades" });
        Assert.Equal(0, (await _sync.RunAsync()).Sent);
        Assert.Equal(("Trades", "Trades"), (Line("Opt")!.Location, Line("Shock")!.Location));
        Assert.Equal(["Trades"], _inv.Binders().Select(b => b.Name));
    }

    [Fact]
    public async Task A_send_that_breaks_off_is_finished_later_without_copies()
    {
        Add("Opt");
        await SignIn();
        _cloud.FailItems = true;
        Assert.Equal("down", (await Assert.ThrowsAsync<CloudException>(() => _sync.RunAsync())).Message);
        _cloud.FailItems = false;
        Assert.Equal(1, (await _sync.RunAsync()).Sent);
        Assert.Single(_cloud.Tables["items"]);
        Assert.True((await _sync.RunAsync()).Nothing);
    }

    [Fact]
    public async Task Away_too_long_drops_purged_lines_and_keeps_its_own_recent_changes()
    {
        Add("Opt"); Add("Shock");
        await SignIn();
        await _sync.RunAsync();
        _cloud.Tables["items"].Clear(); _cloud.Tables["folders"].Clear();
        _inv.SetCloudState("last_pull", DateTime.UtcNow.AddDays(-40).ToString("O"));
        Change("Opt", new() { Qty = 5 });
        await _sync.RunAsync();
        Assert.Null(Line("Shock"));
        Assert.Equal(5, Line("Opt")!.Qty);
        Assert.Equal(["Opt"], _cloud.Tables["items"].Values.Select(i => (string)i["name"]!));
        Assert.Single(_cloud.Tables["folders"]);
        Assert.True((await _sync.RunAsync()).Nothing);
    }

    [Fact]
    public async Task Another_account_gets_its_own_copy_and_the_same_one_picks_up_where_it_left_off()
    {
        Add("Opt");
        await SignIn(); await _sync.RunAsync();
        var first = (string)_cloud.Item("Opt")["id"]!;
        await _account.SignOutAsync();
        Assert.Null(_saved);
        await SignIn();
        Assert.True((await _sync.RunAsync()).Nothing);
        _cloud.User = "22222222-2222-2222-2222-222222222222";
        _cloud.Tables["items"].Clear();
        await SignIn(); await _sync.RunAsync();
        Assert.NotEqual(first, (string)_cloud.Item("Opt")["id"]!);
    }

    /// <summary>The same story as test_decks_come_in_and_fill_the_bins_as_they_are_now in machine/sorter/test_cloud.py.</summary>
    [Fact]
    public async Task Decks_come_in_and_fill_the_bins_as_they_are_now()
    {
        JsonObject DeckCard(string id, string card, string name, int qty, string board) => new()
            { ["id"] = id, ["deck_id"] = "d1", ["card_id"] = card, ["name"] = name, ["qty"] = qty, ["board"] = board, ["deleted"] = false };
        Add("Lightning Bolt");
        _cloud.Put("decks", new JsonObject { ["id"] = "d1", ["name"] = "Burn", ["format"] = "modern", ["deleted"] = false });
        _cloud.Put("deck_cards", DeckCard("c1", "bolt", "Lightning Bolt", 4, "main"));
        _cloud.Put("deck_cards", DeckCard("c2", "fable", "Fable of the Mirror-Breaker // Reflection of Kiki-Jiki", 1, "commander"));
        _cloud.Put("deck_cards", DeckCard("c3", "x", "Black Lotus", 1, "maybe"));
        Assert.Empty(_inv.Decks());
        Assert.Null(_inv.DeckAsList("d1", false));
        await SignIn();
        await _sync.RunAsync();
        Assert.Equal([new SavedDeck("d1", "Burn", "modern", 5, 4)], _inv.Decks());
        var bolt = Card("Lightning Bolt", 1) with { CollectorNumber = "146" };
        Assert.Equal(("Burn", "1 Fable of the Mirror-Breaker // Reflection of Kiki-Jiki\n3 Lightning Bolt (M10) 146"),
                     _inv.DeckAsList("d1", true, _ => new Dictionary<string, CardInfo> { ["bolt"] = bolt }));

        var bins = new BinSetup
        {
            BinsInUse = 3, WatchDeckId = "d1",
            Rules = [new BinRule { Kind = RuleKind.Deck, DeckId = "d1", DeckMissing = true },
                     new BinRule { Kind = RuleKind.Price, OrGroups = [[new BinCondition { Kind = RuleKind.List, DeckId = "gone", DeckName = "Old", DeckList = "1 Opt" }]] }],
        };
        Assert.True(bins.UsesDecks());
        Assert.False(new BinSetup().UsesDecks());
        void Fill() => bins.UseDecks((id, missing) => _inv.DeckAsList(id, missing));
        Fill();
        Assert.Equal("Burn (4 missing)", bins.Rules[0]!.Label);
        Assert.Equal(2, DeckList.Parse(bins.Watch).Count);
        Assert.Equal("1 Opt", bins.Rules[1]!.OrGroups[0][0].DeckList);               // a deck that's gone keeps its list

        _cloud.Put("deck_cards", new JsonObject { ["id"] = "c1", ["qty"] = 2 });      // edited in the app
        _cloud.Put("deck_cards", new JsonObject { ["id"] = "c2", ["deleted"] = true });
        await _sync.RunAsync();
        Fill();
        Assert.Equal("1 Lightning Bolt", bins.Rules[0]!.DeckList);
        _cloud.Put("decks", new JsonObject { ["id"] = "d1", ["deleted"] = true });
        await _sync.RunAsync();
        Assert.Empty(_inv.Decks());
    }

    [Fact]
    public async Task Sign_in_keeps_no_password_and_a_dead_token_signs_out()
    {
        Assert.Equal("Invalid login credentials", (await Assert.ThrowsAsync<CloudException>(() => _account.SignInAsync("a", "wrong"))).Message);
        Assert.False(_account.SignedIn);
        var pages = await SignIn();
        Assert.Equal(new CloudLogin("me@example.com", _cloud.User, "r1"), _saved);
        Assert.Equal("r2", (string)JsonNode.Parse(pages)!["refresh_token"]!);      // the pages get their own session

        CloudLogin? kept = _saved;
        var later = new CloudAccount(new HttpClient(_cloud), kept, l => kept = l);  // the app started again
        _cloud.RefuseRefresh = true;
        Assert.Contains("Sign in again", (await Assert.ThrowsAsync<CloudException>(() => new CloudSync(later, Path.Combine(_dir, "inventory.sqlite")).RunAsync())).Message);
        Assert.Null(kept);
    }

    [Fact]
    public void Box_ids_match_the_machine() =>
        Assert.Equal("2d370cd9-ce27-577e-8d4a-c5f38953b64b", CloudSync.BoxId("user-1", "Box 1"));

    [Fact]
    public async Task A_line_deleted_elsewhere_stays_deleted_when_this_pc_sends_an_edit()
    {
        await SignIn();
        Add("Opt"); Add("Shock");
        await _sync.RunAsync();
        var id = (string)_cloud.Item("Opt")["id"]!;
        _cloud.Put("items", new JsonObject { ["id"] = id, ["deleted"] = true });
        Change("Opt", new() { Qty = 4 });
        await _sync.RunAsync();
        Assert.True((bool)_cloud.Tables["items"][id]["deleted"]!);
        Assert.Null(Line("Opt"));
        Assert.NotNull(Line("Shock"));
        Assert.True((await _sync.RunAsync()).Nothing);
    }
}
