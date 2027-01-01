using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>The pages for what the machine could do and this app couldn't: tokens, sort planner, box labels, scan for a
/// friend, a binder per bin, selling exports.</summary>
public class SorterPagesTests
{
    private static IdentifyViewModel NewScan()
    {
        var scan = new IdentifyViewModel(null!, new AppPaths(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"))));
        scan.Settings.AlertSound = false;
        return scan;
    }

    private static CardInfo Card(string id, string name, decimal? price = 2) =>
        new(id, name, "m10", "Magic 2010", "7", "2009-07-17", "2003", "nonfoil", "", "", price, null, null, "", "common", "R", "Instant", TcgplayerId: "555");

    private static ResultItemViewModel Scanned(IdentifyViewModel owner, string name, decimal? price, bool pinned = true) => new(new RecognitionResult
    {
        Source = name + ".jpg", CardImageJpeg = [], CardOutlineFound = true, UpsideDown = false, Elapsed = TimeSpan.FromSeconds(1), Pinned = pinned,
        PinReason = pinned ? "name + set + number agree" : null, NameRead = name, Candidates = [new Candidate(Card(name + "-id", name, price), 1, 1, true, true, true)],
    }, owner);

    private static void Show(Control page, object dataContext)
    {
        page.DataContext = dataContext;
        var w = new Window { Width = 1280, Height = 1400, Content = page };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        w.UpdateLayout();
        Dispatcher.UIThread.RunJobs();
        w.Close();
    }

    private static BinSetup Bins() => new() { BinsInUse = 3, Rules = [new BinRule { Kind = RuleKind.Price, Max = 1 }, new BinRule { Kind = RuleKind.Anything }] };

    private static HistoryViewModel Run(IdentifyViewModel scan, params (string Name, decimal? Price, bool Pinned)[] cards)
    {
        scan.StartSessionFromSetupCommand.Execute(null);
        foreach (var (n, p, ok) in cards) scan.Insert(Scanned(scan, n, p, ok));
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);
        var h = new HistoryViewModel(new MainViewModel(), scan);
        h.Refresh();
        h.Selected = h.Shown[0];
        return h;
    }

    [AvaloniaFact]
    public void A_bins_binder_is_used_by_the_collection_the_exports_and_the_labels()
    {
        var scan = NewScan();
        scan.Settings.ExportFormats = [.. CsvExport.Formats.Select(f => f.Key)];
        scan.Settings.SellFactor = 0.5m;
        scan.OpenSessionSetupCommand.Execute(null);
        scan.BinEditor.Load(Bins());
        scan.BinEditor.Slots[0].Target = "Bulk box";
        scan.BinEditor.Slots[1].Target = "Trades";
        var h = Run(scan, ("Opt", 0.1m, true), ("Mox", 40m, true));
        Assert.Equal("Bulk box", scan.Settings.Bins.TargetOf(1)!.Name);
        string File1(string part) => File.ReadAllText(Directory.GetFiles(h.Selected!.Folder).Single(f => f.EndsWith(part)));
        Assert.Contains("\"Trades\",box", File1("ManaBox.csv"));
        Assert.Contains("555,Magic,\"Magic 2010\",\"Mox\",\"7\",C,Near Mint,40.00,1,20.00", File1("TCGplayer Seller Inventory.csv"));
        Assert.Contains("\"Opt\",M10,\"7\",nonfoil,Near Mint,1,0.25", File1("Sale List.csv"));          // never under the floor
        Assert.Contains("\"Mox\",\"Magic 2010\",0,1", File1("Card Kingdom Sell List.csv"));
        var details = File1("All details.csv").Split('\n');
        Assert.All(details.Where(l => l.Length > 0), l => Assert.Equal(Columns(details[0]), Columns(l)));
        var mana = File1("ManaBox.csv").Split('\n');
        Assert.All(mana.Where(l => l.Length > 0), l => Assert.Equal(Columns(mana[0]), Columns(l)));

        h.Location = "Shelf";
        h.AddToCollectionCommand.Execute(null);
        using (var inv = new Inventory(scan.AppPaths.Inventory)) Assert.Equal(["Bulk box", "Trades"], inv.Facets().Locations.Order());

        h.OpenLabelsCommand.Execute(null);
        Assert.Equal(["Bulk box", "Trades"], h.Labels.Select(l => l.Title));
        Show(new HistoryView(), h);
        var html = BoxLabels.Html("S", h.Labels.Select(l => (l.Bin, l.Title!)), n => n == "Trades" ? "abc" : null);
        Assert.Equal(1, html.Split("<svg").Length - 1);
        Assert.Contains("1 card · $40.00", html);
    }

    [AvaloniaFact]
    public void A_card_ticked_as_a_proxy_stays_out_of_the_collection_and_goes_along_to_a_deck()
    {
        var scan = NewScan();
        scan.Settings.ExportFormats = ["ManaBox", "Moxfield", "CardKingdomSell", "General"];
        scan.StartSessionFromSetupCommand.Execute(null);
        foreach (var (n, p) in new[] { ("Opt", 1m), ("Mox", 40m) }) scan.Insert(Scanned(scan, n, p, true));
        scan.Results.Single(r => r.ShownCard!.Name == "Mox").Proxy = true;
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);
        var h = new HistoryViewModel(new MainViewModel(), scan);
        h.Refresh();
        h.Selected = h.Shown[0];
        Assert.Contains("Total $1.00", h.Details);                                // the proxy's price isn't yours
        Assert.Contains("1 is a proxy", h.Details);
        string File1(string part) => File.ReadAllText(Directory.GetFiles(h.Selected!.Folder).Single(f => f.EndsWith(part)));
        Assert.Contains("\"True\"", File1("Moxfield.csv").Split('\n').Single(l => l.Contains("\"Mox\"")));
        Assert.Contains(",true,,", File1("ManaBox.csv").Split('\n').Single(l => l.Contains("\"Mox\"")));
        Assert.DoesNotContain("\"Mox\"", File1("Card Kingdom Sell List.csv"));
        var details = File1("All details.csv").Split('\n');
        Assert.All(details.Where(l => l.Length > 0), l => Assert.Equal(Columns(details[0]), Columns(l)));
        Assert.EndsWith(",true", details.Single(l => l.Contains("\"Mox\"")));
        var saved = CardScanner.Core.Collection.SessionCards.Load(h.Selected!.Folder)!;
        Assert.Equal("Mox", Assert.Single(saved, c => c.Proxy).Card!.Name);
        Assert.Contains("\"proxy\":true", Uri.UnescapeDataString(IdentifyViewModel.DeckRoute("s", saved)!));
        h.AddToCollectionCommand.Execute(null);
        Assert.Contains("Added 1 card to the collection. 1 proxy went to My proxies.", h.Note);
        using var inv = new Inventory(scan.AppPaths.Inventory);
        Assert.Equal("Opt", Assert.Single(inv.ExportRows(new InventoryFilter())).Card.Name);
    }

    [AvaloniaFact]
    public void A_session_can_go_into_a_booster_box_you_opened()
    {
        var scan = NewScan();
        var h = Run(scan, ("Opt", 0.1m, true), ("Mox", 40m, true));
        Assert.Equal("Not from a pack or box", Assert.Single(h.Boxes).ToString());
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={scan.AppPaths.Inventory};Pooling=False"))
        {
            con.Open();
            using var c = con.CreateCommand();
            c.CommandText = "INSERT INTO cloud_opened VALUES ('b1', 'Foundations play booster box', '2026-12-29', 119.99, 0), ('b2', 'Done', '2026-12-28', 5, 1)";
            c.ExecuteNonQuery();
        }
        h.CheckBoxes();                                                          // what a sync does when it brings one in
        Assert.Equal(["Not from a pack or box", "Foundations play booster box · $119.99"], h.Boxes.Select(b => b.ToString()));
        h.CameFrom = h.Boxes[1];
        h.CheckBoxes();
        Assert.Equal("b1", h.CameFrom.Box?.Id);                                  // the next sync doesn't undo the choice
        Show(new HistoryView(), h);
        Assert.Equal("b1", h.CameFrom.Box?.Id);
        h.AddToCollectionCommand.Execute(null);
        Assert.StartsWith("Added 2 cards to Foundations play booster box.", h.Note);
    }

    /// <summary>CSV columns, minding quotes.</summary>
    private static int Columns(string line)
    {
        bool quoted = false;
        int n = 1;
        foreach (var ch in line) if (ch == '"') quoted = !quoted; else if (ch == ',' && !quoted) n++;
        return n;
    }

    private sealed class FriendCloud : HttpMessageHandler
    {
        public List<string> Calls { get; } = [];
        public JsonArray Items { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var body = req.Content is null ? null : JsonNode.Parse(await req.Content.ReadAsStringAsync(ct));
            Calls.Add($"{req.Method} {req.RequestUri!.AbsolutePath}");
            HttpResponseMessage Json(string s, HttpStatusCode c = HttpStatusCode.OK) => new(c) { Content = new StringContent(s) };
            if (req.RequestUri.AbsolutePath == "/auth/v1/token")
                return (string?)body!["password"] == "wrong" ? Json("""{"msg":"Invalid login credentials"}""", HttpStatusCode.BadRequest)
                    : Json("""{"access_token":"a","refresh_token":"secret-token","expires_in":3600,"user":{"id":"u1"}}""");
            if (req.Method == HttpMethod.Post && req.RequestUri.AbsolutePath.EndsWith("items")) foreach (var i in body!.AsArray()) Items.Add(i!.DeepClone());
            return Json(req.Method == HttpMethod.Get && req.RequestUri.AbsolutePath.EndsWith("folders") ? """[{"id":"f1","name":"Kim's box","kind":"box"}]""" : req.Method == HttpMethod.Get ? "[]" : "");
        }
    }

    [AvaloniaFact]
    public async Task Scan_for_a_friend()
    {
        var scan = NewScan();
        var cloud = new FriendCloud();
        scan.CloudHttp = new HttpClient(cloud);
        scan.Settings.Bins = new BinSetup { BinsInUse = 3, BinTargets = { [1] = new("My box") } };
        scan.OpenSessionSetupCommand.Execute(null);
        scan.FriendEmail = "kim@example.com";
        scan.FriendPassword = "wrong";
        await scan.FriendSignInCommand.ExecuteAsync(null);
        Assert.False(scan.FriendOn);
        Assert.Contains("Invalid login", scan.FriendNote);
        scan.FriendPassword = "right";
        await scan.FriendSignInCommand.ExecuteAsync(null);
        Assert.True(scan.FriendOn);
        Assert.Equal("", scan.FriendPassword);
        Assert.Equal(["Kim's box"], scan.BinEditor.Binders);
        scan.BinEditor.Load(Bins());
        scan.BinEditor.Slots[1].Target = "Kim's box";
        Show(new IdentifyView(), scan);
        if (!OperatingSystem.IsWindows()) return;                                     // the token is locked by Windows

        var h = Run(scan, ("Mox", 40m, true), ("Opt", 0.1m, false));
        Assert.Equal("My box", scan.Settings.Bins.TargetOf(1)!.Name);                 // your own default is untouched
        Assert.False(h.CanAdd);
        Assert.True(h.CanSend);
        Assert.Null(scan.AddToCollection(h.Selected!.Folder, h.Selected.Record, "", "", ""));
        Show(new HistoryView(), h);
        await h.SendToFriendCommand.ExecuteAsync(null);
        Assert.Contains("Sent 1 card to kim@example.com. 1 still need review", h.Note);
        Assert.Equal("f1", (string?)cloud.Items.Single()!["folder_id"]);
        Assert.True(h.CanSend);

        scan.Results.Single(r => r.ShownCard!.Name == "Opt").MarkTopCorrectCommand.Execute(null);
        h.Refresh();                                                                  // read back from its file
        await h.SendToFriendCommand.ExecuteAsync(null);
        Assert.Contains("Sent 2 cards", h.Note);
        Assert.False(h.CanSend);                                                      // signed out, token gone
        Assert.Contains("POST /auth/v1/logout", cloud.Calls);
        Assert.Equal("", PastSession.All(scan.ExportFolder).Single().Record.Friend!.TokenLocked);
    }

    [AvaloniaFact]
    public void Planner_page()
    {
        var scan = NewScan();
        var main = new MainViewModel();
        scan.OpenSessionSetupCommand.Execute(null);
        scan.BinEditor.Load(Bins());
        Run(scan, ("Opt", 1, true));
        var p = new PlannerViewModel(main, scan);
        p.Refresh();
        Assert.Equal(2, p.Stacks.Count);
        p.Names = string.Join("\n", Enumerable.Range(0, 26).Select(i => $"4 {(char)('A' + i)}bc"));
        p.PlanCommand.Execute(null);
        Assert.Contains("104 cards", p.Note);
        Assert.Equal(["A-M", "N-Z"], p.Passes[0].Bins.Select(b => b.Range));
        Show(new PlannerView(), p);
        p.LoadBinsCommand.Execute(p.Passes[0]);
        Assert.True(scan.SetupOpen);
        Assert.False(scan.SetupCatalog);
        Assert.Equal("A-M", scan.BinEditor.ToSetup().Rules[0]!.Letters);
        var mine = JsonSerializer.Serialize(scan.Settings.Bins);
        scan.StartSessionFromSetupCommand.Execute(null);
        Assert.Equal(mine, JsonSerializer.Serialize(scan.Settings.Bins));             // a pass isn't the next default
        p.LoadBinsCommand.Execute(p.Passes[0]);
        Assert.Contains("finish it first", p.Note);
    }

    [AvaloniaFact]
    public async Task Tokens_page()
    {
        var scan = NewScan();
        var main = new MainViewModel();
        var t = new TokensViewModel(main, scan);
        t.Refresh();
        t.Name = "Box of tokens";
        t.StartCommand.Execute(null);
        await t.AddFilesAsync(["a.jpg"]);                                             // no reader here: it still takes its place
        t.LeaveCommand.Execute(null);
        Assert.Contains("(1 scans)", t.ContinueText);

        // what a reader would have found
        var file = Directory.GetFiles(scan.ExportFolder, TokenRecord.FileName, SearchOption.AllDirectories).Single();
        var rec = JsonSerializer.Deserialize<TokenRecord>(File.ReadAllText(file))!;
        TokenRead Face(params (string Id, float Score)[] m) => new(TokenKind.Face, [.. m.Select(x => new TokenMatch(Card(x.Id, "Token " + x.Id, 1), x.Score))], [], []);
        rec.Scans =
        [
            new() { Number = 1, Read = Face(("cat", .9f)) }, new() { Number = 2, Read = Face(("pirate", .9f)) }, new() { Number = 3, Read = Face(("t1", .9f), ("t2", .89f)) },
            new() { Number = 4, Pass = 2 }, new() { Number = 5, Pass = 2, Read = Face(("pirate:b", .9f)) }, new() { Number = 6, Pass = 2, Read = new(TokenKind.MagicBack, [], [], []) },
        ];
        rec.Pass = 2;
        File.WriteAllText(file, JsonSerializer.Serialize(rec));
        t.ContinueCommand.Execute(null);
        Assert.Equal([TokenStatus.Check, TokenStatus.Sure, TokenStatus.Pick], t.Rows.Select(r => r.Pair.Status));
        Show(new TokensView(), t);
        t.FinishCommand.Execute(null);
        Assert.Contains("2 still need a look", t.Note);
        await t.SetAdCommand.ExecuteAsync(t.Rows[0]);
        t.PickCommand.Execute(t.Rows[2].Printings[1]);
        Assert.Equal("t2", t.Rows[2].Card!.Id);
        Assert.True(t.Rows[2].HasOthers);                                             // can still change your mind
        t.FinishCommand.Execute(null);
        Assert.False(t.Open);
        Assert.Equal("", t.ContinueText);

        var h = new HistoryViewModel(main, scan);
        h.Refresh();
        h.Selected = h.Shown.Single();
        h.AddToCollectionCommand.Execute(null);
        using var inv = new Inventory(scan.AppPaths.Inventory);
        Assert.Equal(["cat", "pirate", "t2"], inv.ExportRows(new InventoryFilter()).Select(r => r.Card.Id).Order());
    }

    [AvaloniaFact]
    public void Price_source_in_settings()
    {
        var scan = NewScan();
        var s = new SettingsViewModel(new MainViewModel(), scan);
        s.Refresh();
        scan.Prices.Put([("Mox-id", 30m, null, null)], "cardkingdom");
        var before = Scanned(scan, "Mox", 40);
        Assert.Equal(40m, before.Price);
        s.PriceSource = "Card Kingdom";
        Assert.Equal((40m, 30m), (before.Price, Scanned(scan, "Mox", 40).Price));      // scanned cards keep their price
        s.PriceSource = "Average";
        Assert.Equal(35m, Scanned(scan, "Mox", 40).Price);
        s.SellFloor = "cheap";
        Assert.NotEqual("", s.SellNote);
        s.SellFloor = "0.50";
        Assert.Equal((0.5m, ""), (scan.Settings.SellFloor, s.SellNote));
        Show(new SettingsView(), s);
    }
}
