using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using CardScanner.Core.Catalog;
using CardScanner.Core.Cloud;
using CardScanner.Core.Collection;
using CardScanner.Core.Prices;
using CardScanner.Core.Recognition;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.Core.Tests;

/// <summary>What came over from the machine: sort planner, a binder per bin, price sources, tokens, scan for a friend.</summary>
public class SorterFeatureTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("mtg-sorter-test-").FullName;
    public void Dispose() => Directory.Delete(_dir, recursive: true);

    private static CardInfo Card(string id, string name, string set = "m10", string number = "1", decimal? usd = 2) =>
        new(id, name, set, set, number, "2009-07-17", "2003", "nonfoil", "", "", usd, 4, null, "", "common", "R", "Instant");

    // ---------------------------------------------------------------- planner
    [Fact]
    public void Planner_covers_every_card_once_and_ends_in_small_piles()
    {
        var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        var names = Enumerable.Range(0, 900).Select(i => $"{letters[i * 7 % 26]}{letters[i * 11 % 26]}{letters[i % 26]} card {letters[i * 5 % 26]}").ToList();
        names.AddRange(Enumerable.Repeat("Sol Ring", 60));
        names.Add("+2 Mace");
        var plan = SortPlanner.Plan(names, 8, 40);
        Assert.Equal(names.Count, plan.Passes[0].Cards + plan.Numbers);
        Assert.All(plan.Passes, p => { Assert.InRange(p.Bins.Count, 1, 8); Assert.Equal(p.Cards, p.Bins.Sum(b => b.Cards)); });
        Assert.All(plan.Passes.SelectMany(p => p.Bins).Where(b => b.Then == "hand-sort"), b => Assert.True(b.Cards <= 40));
        Assert.Empty(SortPlanner.Plan(["B", "A"], 8).Passes);
        Assert.Empty(SortPlanner.Plan([], 8).Passes);

        // the real bins agree with the plan
        var pass = plan.Passes[0];
        var setup = pass.Setup(9);
        var got = names.Where(n => BinSorter.NameKey(n).Length > 0)
            .GroupBy(n => BinSorter.Choose(setup, BinSorter.Facts(Card("x", n), 1, "nonfoil", false, null)).Bin).ToDictionary(g => g.Key, g => g.Count());
        Assert.All(pass.Bins, b => Assert.Equal(b.Cards, got.GetValueOrDefault(b.Bin)));
    }

    // ---------------------------------------------------------------- binder per bin
    [Fact]
    public void Cards_go_to_the_binder_of_their_bin()
    {
        var bins = new BinSetup { BinsInUse = 4, BinTargets = { [2] = new("Trade binder", "trade") } };
        var back = JsonSerializer.Deserialize<BinSetup>(JsonSerializer.Serialize(bins.Clone()))!;
        Assert.Equal("Trade binder", back.TargetOf(2)!.Name);
        Assert.Null(back.TargetOf(1));
        var file = Path.Combine(_dir, "inv.sqlite");
        using var inv = new Inventory(file);
        List<SessionCard> cards = [new() { Scan = 1, Card = Card("a", "A"), Bin = 1 }, new() { Scan = 2, Card = Card("b", "B"), Bin = 2 }];
        inv.Commit(cards, "s", "S", location: "Shelf", bins: back);
        var rows = inv.ExportRows(new InventoryFilter()).ToDictionary(r => r.Card.Id);
        Assert.Equal(("Shelf", "Trade binder"), (rows["a"].Location, rows["b"].Location));
    }

    // ---------------------------------------------------------------- prices
    private sealed class Web(Func<string, string?> answer) : HttpMessageHandler
    {
        public List<string> Asked { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            lock (Asked) Asked.Add(req.RequestUri!.ToString());
            return Task.FromResult(answer(req.RequestUri!.ToString()) is { } s ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(s) }
                                                                              : new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        }
    }

    [Fact]
    public async Task Price_sources_and_their_average()
    {
        const string id = "00000000-0000-0000-0000-000000000001";
        var web = new Web(u => u.Contains("cardkingdom") ? $$"""{"data":[{"scryfall_id":"{{id}}","is_foil":"false","price_retail":"3.00"},{"scryfall_id":"{{id}}","is_foil":"false","price_retail":"2.50"},{"scryfall_id":"{{id}}","is_foil":"true","price_retail":"9"},{"is_foil":"true"}]}"""
            : u.Contains("manapool") ? $$"""{"data":[{"scryfall_id":"{{id}}","price_cents":150,"price_cents_foil":null}]}"""
            : u.Contains("frankfurter") ? """{"rates":{"USD":1.2}}""" : """{"prices":{"eur":"1.00","eur_foil":null}}""");
        var book = new PriceBook(Path.Combine(_dir, "p.sqlite"), new HttpClient(web));
        var card = Card(id, "A");
        Assert.Equal(2m, book.Snapshot(card, "tcgplayer", []).Marked("nonfoil"));      // before anything was downloaded
        Assert.Null(book.Snapshot(card, "manapool", []).Marked("nonfoil"));
        Assert.Equal(new PriceUpdate(1, 1, 1.2m), await book.UpdateAsync());
        await book.LookUpCardmarketAsync(id);
        await book.LookUpCardmarketAsync(id);                                          // today's price is here already
        Assert.Single(web.Asked, u => u.Contains("scryfall"));
        PriceSnapshot S(string source, params string[] of) => book.Snapshot(card, source, of);
        Assert.Equal((2.5m, 9m, 1.5m, 1.2m), (S("cardkingdom").Marked("nonfoil"), S("cardkingdom").Marked("foil"), S("manapool").Marked("foil"), S("cardmarket").Marked("nonfoil")));
        Assert.Equal(1.8m, S("average").Marked("nonfoil"));                            // 2, 2.5, 1.5, 1.2
        Assert.Equal(2.25m, S("average", "tcgplayer", "cardkingdom").Marked("nonfoil"));
    }

    [Fact]
    public async Task Prices_fail_quietly()
    {
        var web = new Web(u => u.Contains("manapool") ? "<html>" : null);
        var book = new PriceBook(Path.Combine(_dir, "p.sqlite"), new HttpClient(web));
        Assert.Equal(new PriceUpdate(0, 0, null), await book.UpdateAsync());
        Assert.Null(book.Updated);
        await book.LookUpCardmarketAsync(Guid.NewGuid().ToString());
        await book.LookUpCardmarketAsync(Guid.NewGuid().ToString());                   // offline: not asked again right away
        Assert.Single(web.Asked, u => u.Contains("scryfall"));
    }

    // ---------------------------------------------------------------- tokens
    private static TokenMatch M(string id, float score, string number = "12") => new(Card(id, id, "txln", number), score);
    private static TokenRead Face(params TokenMatch[] m) => new(TokenKind.Face, m, [], []);
    private static TokenRead Back(TokenKind k) => new(k, [], [], []);

    [Fact]
    public void Tokens_pair_like_on_the_machine()
    {
        var (front, rear) = (Face(M("pirate", .9f)), Face(M("pirate:b", .88f)));
        foreach (var r in new[] { TokenPairs.Resolve(front, rear), TokenPairs.Resolve(rear, front) })
            Assert.Equal((TokenMode.Double, TokenStatus.Sure, "pirate"), (r.Mode, r.Status, r.CardId));
        var dino = Face(M("dino", .9f));
        Assert.Equal(TokenMode.Ad, TokenPairs.Resolve(dino, Back(TokenKind.AdBack)).Mode);
        Assert.Equal((TokenStatus.Check, "dino"), (TokenPairs.Resolve(Back(TokenKind.Unknown), dino) is var u ? (u.Status, u.CardId) : default));
        Assert.Equal((TokenMode.Ad, TokenStatus.Sure), (TokenPairs.Resolve(Back(TokenKind.Unknown), dino, new(2, TokenMode.Ad, null)) is var v ? (v.Mode, v.Status) : default));
        Assert.Equal(TokenStatus.Pick, TokenPairs.Resolve(Face(M("t12", .9f), M("t11", .89f)), Back(TokenKind.MagicBack)).Status);
        Assert.Equal(TokenStatus.Sure, TokenPairs.Resolve(Face(M("t12", 1.09f), M("t11", .89f)), Back(TokenKind.MagicBack)).Status);
        Assert.Equal(TokenStatus.Check, TokenPairs.Resolve(dino, Face(M("cat", .8f))).Status);
        Assert.Equal(TokenStatus.Check, TokenPairs.Resolve(Back(TokenKind.AdBack), Back(TokenKind.AdBack)).Status);
        Assert.Equal((0.20f, 0f, 0.04f), (TokenPairs.PrintedBonus("txln", "012", ["xln"], ["12"]), TokenPairs.PrintedBonus("txln", "012", ["mh3"], ["12"]), TokenPairs.PrintedBonus("txln", "012", [], ["12"])));
    }

    [Fact]
    public void Tokens_keep_their_order_and_an_answer_only_holds_for_its_pair()
    {
        TokenScan S(int n, int pass, TokenRead r) => new() { Number = n, Pass = pass, Read = r };
        List<TokenScan> scans = [S(1, 1, Face(M("a", .9f))), S(2, 1, Face(M("b", .9f))), S(3, 2, Back(TokenKind.Unknown)), S(4, 2, Back(TokenKind.MagicBack))];
        Assert.Equal([3, 4], TokenPairs.PairUp(scans, false).Select(p => p.Second!.Number));
        Assert.Equal([4, 3], TokenPairs.PairUp(scans, true).Select(p => p.Second!.Number));
        scans[0].Answer = new(3, TokenMode.Ad, null);
        Assert.Equal(TokenStatus.Sure, TokenPairs.PairUp(scans, false)[0].Status);
        Assert.Equal(TokenMode.Single, TokenPairs.PairUp(scans, true)[0].Mode);
        scans.RemoveAt(3);
        Assert.Equal((TokenStatus.Check, null), (TokenPairs.PairUp(scans, false)[1] is var p1 ? (p1.Status, p1.CardId) : default));
    }

    [Fact]
    public void Token_backs_are_remembered()
    {
        var file = Path.Combine(_dir, "backs.json");
        new TokenLibrary(file).Add(TokenKind.AdBack, [1, 0]);
        var lib = new TokenLibrary(file);
        Assert.Equal((TokenKind.AdBack, 1f), lib.Nearest([[0, 1], [1, 0]]));
        Assert.Equal(TokenKind.AdBack, Recognizer.KindOf(.7f, lib.Nearest([[1, 0]])));
        Assert.Equal(TokenKind.Face, Recognizer.KindOf(.95f, (TokenKind.AdBack, .9f)));
        Assert.Equal(TokenKind.Unknown, Recognizer.KindOf(.4f, null));
    }

    // ---------------------------------------------------------------- scan for a friend
    private sealed class FriendCloud : HttpMessageHandler
    {
        public Dictionary<string, JsonObject> Folders { get; } = [];
        public Dictionary<string, JsonObject> Items { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            static HttpResponseMessage Json(JsonNode? n) => new(HttpStatusCode.OK) { Content = new StringContent(n?.ToJsonString() ?? "") };
            var body = req.Content is null ? null : JsonNode.Parse(await req.Content.ReadAsStringAsync(ct));
            var uri = req.RequestUri!;
            if (uri.AbsolutePath.StartsWith("/auth/"))
                return Json(new JsonObject { ["access_token"] = "a", ["refresh_token"] = "r2", ["expires_in"] = 3600, ["user"] = new JsonObject { ["id"] = "u1" } });
            var table = uri.AbsolutePath.EndsWith("folders") ? Folders : Items;
            if (req.Method == HttpMethod.Post) foreach (var r in body!.AsArray()) table[(string)r!["id"]!] = (JsonObject)r.DeepClone();
            else if (req.Method == HttpMethod.Patch)
            {
                var ids = System.Web.HttpUtility.ParseQueryString(uri.Query)["id"]![4..^1].Split(',');
                foreach (var id in ids) table[id]["deleted"] = true;
            }
            else return Json(new JsonArray([.. table.Values.Where(r => (bool?)r["deleted"] != true).Select(r => r.DeepClone())]));
            return Json(null);
        }
    }

    [Fact]
    public async Task A_friends_cards_go_to_their_account_and_sending_again_only_updates()
    {
        var cloud = new FriendCloud();
        cloud.Folders["f1"] = new JsonObject { ["id"] = "f1", ["name"] = "Trades", ["kind"] = "trade" };
        cloud.Folders["w"] = new JsonObject { ["id"] = "w", ["name"] = "Wishes", ["kind"] = "wishlist" };
        var friend = new CloudAccount(new HttpClient(cloud), new CloudLogin("friend@example.com", "u1", "r1"), _ => { });
        Assert.Equal(["Trades"], (await FriendSend.FoldersAsync(friend)).Select(f => f.Name));
        var bins = new BinSetup { BinTargets = { [1] = new("trades"), [2] = new("New box") } };
        List<SessionCard> cards =
        [
            new() { Scan = 1, Card = Card("a", "A"), Bin = 1 }, new() { Scan = 2, Card = Card("a", "A"), Bin = 1 }, new() { Scan = 3, Card = Card("b", "B"), Bin = 2 },
            new() { Scan = 4, Card = Card("c", "C"), Bin = 3, Flagged = true }, new() { Scan = 5, Card = Card("d", "D"), Bin = 3, Verdict = "wrong" },
            new() { Scan = 6, Card = Card("e", "E"), Bin = 1, Proxy = true },          // a proxy isn't sent
        ];
        var r = await FriendSend.SendAsync(friend, "s1", cards, bins);
        Assert.Equal((3, 2, 1), (r.Cards, r.Lines, r.Skipped));
        Assert.Equal(["New box"], r.NewBinders);
        var a = cloud.Items.Values.Single(i => (string)i["card_id"]! == "a");
        Assert.Equal((2, "f1", "u1"), ((int)a["qty"]!, (string)a["folder_id"]!, (string)a["user_id"]!));

        cards[3].Verdict = "ok";
        cards[2].Finish = "foil";                                                      // an answer changed since
        r = await FriendSend.SendAsync(friend, "s1", cards, bins);
        Assert.Equal((4, 0), (r.Cards, r.Skipped));
        Assert.Empty(r.NewBinders);
        var live = cloud.Items.Values.Where(i => (bool?)i["deleted"] != true).ToList();
        Assert.Equal(["a", "b", "c"], live.Select(i => (string)i["card_id"]!).Order());
        Assert.Equal("foil", (string)live.Single(i => (string)i["card_id"]! == "b")["finish"]!);
    }
}
