using System.Net;
using System.Text;
using System.Text.Json;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Alerts;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>Run options, alerts, history, the collection and the systems check, from a scanned card to the pages.</summary>
public class SessionFeatureTests
{
    private static IdentifyViewModel NewScan()
    {
        var root = Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"));
        var scan = new IdentifyViewModel(null!, new AppPaths(root));
        scan.Settings.AlertSound = false;
        return scan;
    }

    private static ResultItemViewModel Scanned(IdentifyViewModel owner, string name, decimal? price, bool pinned = true) => new(new RecognitionResult
    {
        Source = name + ".jpg", CardImageJpeg = [], CardOutlineFound = true, UpsideDown = false, Elapsed = TimeSpan.FromSeconds(1), Pinned = pinned,
        PinReason = pinned ? "name + set + number agree" : null, NameRead = name,
        Candidates = [new Candidate(new CardInfo(name + "-id", name, "m10", "Magic 2010", "1", "2009-07-17", "2003", "nonfoil", "", "", price, null, null, "",
                                                 "common", "R", "Instant"), 1, 1, true, true, true)],
    }, owner);

    private static void Start(IdentifyViewModel scan, BinSetup bins, bool catalog = true, string name = "Box 1")
    {
        scan.OpenSessionSetupCommand.Execute(null);
        scan.SetupName = name;
        scan.SetupCatalog = catalog;
        scan.BinEditor.Load(bins);
        scan.StartSessionFromSetupCommand.Execute(null);
    }

    private static void Show(Control page, object dataContext)
    {
        foreach (var theme in new[] { "Light", "Dark" })
        {
            UiSettings.ApplyTheme(theme);
            page.DataContext = dataContext;
            var w = new Window { Width = 1280, Height = 900, Content = page };
            w.Show();
            Dispatcher.UIThread.RunJobs();
            w.UpdateLayout();
            Dispatcher.UIThread.RunJobs();
            w.Content = null;
            w.Close();
        }
    }

    private static BinSetup PriceBins() => new() { BinsInUse = 3, Rules = [new BinRule { Kind = RuleKind.Price, Max = 1 }, new BinRule { Kind = RuleKind.Anything }] };

    [AvaloniaFact]
    public async Task Phone_scans_hold_a_repeat_until_another_copy_is_asked_for()
    {
        var scan = NewScan();
        Start(scan, PriceBins());
        async Task<JsonElement> Send(string card, string query)
        {
            var (code, body) = await scan.AddPhoneScanAsync(Scanned(scan, card, 2), "none.jpg",
                new PhoneLink.Request("POST", "/api/scan", new Dictionary<string, string>(), [], "phone", query));
            Assert.Equal(200, code);
            return JsonSerializer.SerializeToElement(body);
        }
        Assert.True((await Send("Opt", "same=hold&condition=LP")).GetProperty("ok").GetBoolean());
        Assert.Equal("Lightly Played", scan.Results[0].Condition);
        var again = await Send("Opt", "same=hold&condition=LP");
        Assert.True(again.GetProperty("held").GetBoolean());
        Assert.Equal("Opt", again.GetProperty("name").GetString());
        Assert.Single(scan.Results);
        Assert.True((await Send("Opt", "same=add")).GetProperty("ok").GetBoolean());       // "add another copy"
        Assert.True((await Send("Shock", "same=hold")).GetProperty("ok").GetBoolean());
        Assert.True((await Send("Opt", "same=hold")).GetProperty("ok").GetBoolean());      // not back to back: a new copy
        Assert.True((await Send("Opt", "")).GetProperty("ok").GetBoolean());               // older phone apps don't ask
        Assert.Equal(5, scan.Results.Count);
    }

    [AvaloniaFact]
    public async Task Phone_scans_have_no_bins_whatever_the_bin_setup_says()
    {
        var scan = NewScan();
        Notices.Shown.Clear();
        var bins = PriceBins();
        bins.ConditionPricing = true; bins.DefaultCondition = "Damaged"; bins.AlertAbove = 1; bins.Watch = "Opt";
        scan.Settings.Bins = bins; scan.Settings.CatalogMode = false;
        async Task<JsonElement> Ask(string path, string agent = "phone")
        {
            var (code, body) = await scan.HandlePhoneRequestAsync(new PhoneLink.Request("POST", path, new Dictionary<string, string> { ["User-Agent"] = agent }, [], "phone"));
            Assert.Equal(200, code);
            return JsonSerializer.SerializeToElement(body);
        }
        async Task<JsonElement> Send(ResultItemViewModel item, string agent = "phone") => JsonSerializer.SerializeToElement(
            (await scan.AddPhoneScanAsync(item, "none.jpg", new PhoneLink.Request("POST", "/api/scan", new Dictionary<string, string> { ["User-Agent"] = agent }, [], "phone", "same=hold"))).Item2);

        Assert.Equal(("Catalog", 0), (await Ask("/api/session/start")) is var st ? (st.GetProperty("mode").GetString(), st.GetProperty("binsInUse").GetInt32()) : default);
        Assert.False(scan.SessionHasBins);
        Assert.Empty(scan.BinTiles);
        var opt = await Send(Scanned(scan, "Opt", 10));
        Assert.Equal((0, "", false), (opt.GetProperty("bin").GetInt32(), opt.GetProperty("binLabel").GetString(), opt.GetProperty("flagged").GetBoolean()));
        var item = scan.Results[0];
        Assert.Equal(("Near Mint", 10m, null, true), (item.Condition, item.Price, item.Bin, string.IsNullOrEmpty(item.BinText)));
        Assert.Empty(Notices.Shown);
        Assert.True((await Send(Scanned(scan, "Shock", 1, pinned: false))).GetProperty("flagged").GetBoolean());       // still has to be looked at
        Assert.Contains("(1)", scan.FlaggedLabel);
        Assert.DoesNotContain("scan only", scan.SessionTitle);
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);

        // a session started here for the sorter: the phone may join, its cards still have no bin; the sorter's own do
        Start(scan, PriceBins());
        Assert.Equal(0, (await Send(Scanned(scan, "Opt", 10))).GetProperty("bin").GetInt32());
        Assert.Equal(2, (await Send(Scanned(scan, "Shock", 10), "Python-urllib/3.11")).GetProperty("bin").GetInt32());
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);
        await Ask("/api/session/start", "Python-urllib/3.11");
        Assert.True(scan.SessionHasBins);
        Notices.Shown.Clear();
    }

    [AvaloniaFact]
    public void A_finished_scan_goes_to_the_deck_page_and_isnt_added_to_the_collection_twice()
    {
        var scan = NewScan();
        string? route = null;
        scan.RequestWeb = (r, _) => route = r;
        Start(scan, PriceBins());
        foreach (var x in new[] { Scanned(scan, "Forest", 1), Scanned(scan, "Forest", 1), Scanned(scan, "Opt", 2, pinned: false), Scanned(scan, "Oops", 2) }) scan.Insert(x);
        scan.Results[0].Verdict = Verdict.NotListed;                    // "Oops" is wrong: left out
        var folder = Directory.GetDirectories(scan.ExportFolder).Single();
        scan.StopSessionCommand.Execute(null);
        Assert.True(scan.CanToDeck);
        scan.FinishToDeckCommand.Execute(null);
        Assert.False(scan.SessionActive);
        Assert.StartsWith("fromscan/", route);
        var o = JsonDocument.Parse(Uri.UnescapeDataString(route!["fromscan/".Length..])).RootElement;
        Assert.Equal(["Forest-id 2 1", "Opt-id 1 0"], o.GetProperty("c").EnumerateArray().Select(r => $"{r[0]} {r[1]} {r[4]}"));
        var id = o.GetProperty("s").GetString()!;
        int In() => scan.CardsOf(folder)!.Count(c => c.Committed);
        scan.DeckAdded("someone else's", true); Assert.Equal(0, In());
        scan.DeckAdded(id, true); Assert.Equal(3, In());
        scan.DeckAdded(id, false); Assert.Equal(0, In());               // Undo there
    }

    [AvaloniaFact]
    public void Run_options_decide_the_price_the_bin_and_the_alerts()
    {
        var scan = NewScan();
        Notices.Shown.Clear();
        var bins = PriceBins();
        bins.MissingPrice = 0.25m; bins.ConditionPricing = true; bins.DefaultCondition = "Lightly Played"; bins.AlertAbove = 8; bins.Watch = "Opt";
        Start(scan, bins);
        ResultItemViewModel ten = Scanned(scan, "Ten", 10), none = Scanned(scan, "Opt", null);
        scan.Insert(ten);
        scan.Insert(none);
        Assert.Equal(("Lightly Played", 8.5m, 2), (ten.Condition, ten.Price, ten.Bin!.Bin));
        Assert.Equal((0.25m, 1), (none.Price, none.Bin!.Bin));
        Assert.Equal(["Ten is worth $8.50", "Found Opt (on your watch list)"], Notices.Shown.Select(n => n.Text));
        ten.Condition = "Heavily Played";
        Assert.Equal((5m, 2), (ten.Price, ten.Bin.Bin));                        // re-priced, but it already lies in its bin
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);
        Assert.Equal("Session finished: Box 1 (2 cards)", Notices.Shown[^1].Text);
        Notices.Shown.Clear();
    }

    [AvaloniaFact]
    public void Scan_only_sends_every_card_to_the_end_bin()
    {
        var scan = NewScan();
        var bins = PriceBins();
        bins.ScanOnly = true;
        Start(scan, bins, catalog: false);
        var item = Scanned(scan, "Cheap", 0.1m);
        scan.Insert(item);
        Assert.Equal((3, "Scan only"), (item.Bin!.Bin, item.Bin.Label));
        Assert.Contains("scan only", scan.SessionTitle);
    }

    [AvaloniaFact]
    public void Pinned_cards_up_to_a_price_on_the_scan_page()
    {
        var scan = NewScan();
        foreach (var (n, p) in new (string, decimal?)[] { ("A", 1), ("B", 5), ("C", 50), ("D", null) }) scan.Insert(Scanned(scan, n, p));
        scan.AcceptMaxText = "five";
        scan.AcceptGoodCommand.Execute(null);
        Assert.All(scan.Results, r => Assert.Equal(Verdict.None, r.Verdict));   // not a price: nothing happens
        scan.AcceptMaxText = "$5";
        scan.AcceptGoodCommand.Execute(null);
        Assert.Equal(["A", "B"], scan.Results.Where(r => r.Verdict == Verdict.TopCorrect).Select(r => r.ShownCard!.Name).Order());
        scan.AcceptMaxText = "";
        scan.AcceptGoodCommand.Execute(null);
        Assert.All(scan.Results, r => Assert.Equal(Verdict.TopCorrect, r.Verdict));
    }

    [AvaloniaFact]
    public void A_flipped_card_keeps_its_place_and_bin_in_the_session()
    {
        var scan = NewScan();
        Start(scan, PriceBins());
        var wrong = Scanned(scan, "Misread", 0.1m);
        scan.Insert(wrong);
        wrong.Condition = "Damaged";
        var right = Scanned(scan, "Right", 20);
        scan.ReplaceInSession(wrong, right);
        scan.Results[0] = right;
        Assert.Equal((1, "Damaged", wrong.BinText), (right.Bin!.Bin, right.Condition, right.BinText));
        scan.FlushSessionCards();
        var folder = Assert.Single(PastSession.All(scan.ExportFolder)).Folder;
        Assert.Equal("Right", Assert.Single(SessionCards.Load(folder)!).Card!.Name);
    }

    [AvaloniaFact]
    public void History_finds_marks_adds_and_runs_again()
    {
        var scan = NewScan();
        var main = new MainViewModel();
        var bins = PriceBins();
        bins.AlertAbove = 999;
        Start(scan, bins, name: "Shop box");
        foreach (var (n, p, pinned) in new[] { ("A", 1m, true), ("B", 50m, true), ("C", 2m, false) }) scan.Insert(Scanned(scan, n, p, pinned));

        var h = new HistoryViewModel(main, scan);
        h.Refresh();
        h.Selected = Assert.Single(h.Shown);
        Assert.Equal("not finished", h.Selected.StateText);
        h.RenameText = "Renamed";                                               // the open session: its own file is rewritten later
        h.RenameCommand.Execute(null);
        h.RunAgainCommand.Execute(null);
        Assert.Contains("finish it first", h.Note);
        h.DeleteCommand.Execute(null);
        Assert.Contains("finish it first", h.Note);
        h.Store = "Main"; h.Location = "Shelf A"; h.Tags = "bulk";
        h.AddToCollectionCommand.Execute(null);                                 // cards still on the scan page
        Assert.Equal("Added 2 cards to the collection (1 still need review).", h.Note);
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);

        // another session takes over the scan page: the first one now only lives in its folder
        Start(scan, PriceBins(), name: "Second");
        scan.StopSessionCommand.Execute(null);
        scan.FinishSessionCommand.Execute(null);
        h.Refresh();
        Assert.Equal(2, h.Shown.Count);
        h.Search = "renam";
        h.Selected = Assert.Single(h.Shown);
        h.AddToCollectionCommand.Execute(null);
        Assert.StartsWith("Added 0 cards", h.Note);                             // the same cards never go in twice
        h.MaxPriceText = "5";
        h.MarkPinnedCommand.Execute(null);
        Assert.StartsWith("1 card marked correct;", h.Note);
        Assert.Equal(["ok", "", ""], SessionCards.Load(h.Selected!.Folder)!.Select(c => c.Verdict));

        h.ClearFiltersCommand.Execute(null);
        h.Sets = "M10";
        Assert.Equal("Renamed", Assert.Single(h.Shown).Name);
        h.Sets = "";
        h.State = "Not finished";
        Assert.Empty(h.Shown);
        h.ClearFiltersCommand.Execute(null);
        h.QuickDatesCommand.Execute("0");
        Assert.Equal(2, h.Shown.Count);
        h.From = DateTime.Today.AddDays(1);
        Assert.Empty(h.Shown);
        h.ClearFiltersCommand.Execute(null);
        h.Selected = h.Shown.First(s => s.Name == "Renamed");
        Show(new HistoryView(), h);

        h.RunAgainCommand.Execute(null);
        Assert.True(scan.SetupOpen);
        Assert.Equal(("Renamed", "999", 3), (scan.SetupName, scan.BinEditor.AlertAboveText, scan.BinEditor.BinsInUse));
    }

    [AvaloniaFact]
    public void Collection_page_filters_edits_exports_and_deletes()
    {
        var scan = NewScan();
        using (var inv = new Inventory(scan.AppPaths.Inventory))
            inv.Commit([.. Enumerable.Range(0, 150).Select(i => new SessionCard { Card = Scanned(scan, $"Card {i:000}", i).ShownCard, Price = i })], "s", "S", "Main", "A", "bulk");
        var c = new CollectionViewModel(new MainViewModel(), scan);
        c.Refresh();
        Assert.Equal(100, c.Rows.Count);
        c.ShowMoreCommand.Execute(null);
        Assert.Equal((150, ""), (c.Rows.Count, c.MoreText));
        Assert.False(c.CanEdit);                                                // nothing ticked, no filter
        c.OpenEditCommand.Execute(null);
        Assert.False(c.EditOpen);

        c.Rows[0].IsSelected = c.Rows[1].IsSelected = true;
        c.OpenEditCommand.Execute(null);
        Assert.Equal("Edit 2 selected lines", c.EditTitle);
        c.FiltersOpen = true;
        c.ConfirmDelete = true;
        Show(new CollectionView(), c);
        c.ConfirmDelete = false;
        c.EditLocation = "Shelf B";
        c.EditQty = "x";
        c.ApplyEditCommand.Execute(null);
        Assert.True(c.EditOpen);                                                // a typo changes nothing
        c.EditQty = "";
        c.ApplyEditCommand.Execute(null);
        Assert.Equal("2 lines changed.", c.Note);

        c.Location = "Shelf B";
        c.OpenEditCommand.Execute(null);                                        // straight after changing a filter
        Assert.Equal("Edit all 2 matching lines", c.EditTitle);
        c.DeleteThemCommand.Execute(null);
        Assert.Equal(2, c.Rows.Count);                                          // not without the "Yes, delete" step
        c.AskDeleteCommand.Execute(null);
        c.DeleteThemCommand.Execute(null);
        Assert.Equal("2 lines deleted.", c.Note);
        Assert.Equal("Any", c.Location);                                        // that shelf is gone
        Assert.StartsWith("148 lines", c.Summary);

        c.ExportCommand.Execute("Moxfield");
        var file = Assert.Single(Directory.GetFiles(scan.AppPaths.ExportsDir, "*.csv", SearchOption.AllDirectories));
        Assert.Equal(149, File.ReadAllLines(file).Length);
    }

    [AvaloniaFact]
    public void Saved_lists_fill_the_watch_list_and_run_options_are_saved()
    {
        var scan = NewScan();
        var s = new SettingsViewModel(new MainViewModel(), scan);
        s.Refresh();
        s.ListName = "Power"; s.ListText = "Black Lotus\nMox Pearl";
        s.SaveListCommand.Execute(null);
        Assert.Equal("2 cards", Assert.Single(s.CardLists).Summary);
        var ed = scan.BinEditor;
        ed.WatchPick = ed.ListChoices.Single(c => c.SavedList == "Power");
        ed.ScanOnly = true; ed.MissingPriceText = "$0.10"; ed.ConditionPricing = true; ed.OptionsOpen = true;
        ed.Factors[1].Text = "0.8";
        Assert.Equal("Run options: scan only · no price = $0.1 · price by condition · watching for 2 cards", ed.OptionsHeader);
        Show(new BinEditorView(), ed);
        Show(new SettingsView(), s);
        s.SaveBinsCommand.Execute(null);
        var saved = UiSettings.Load(scan.AppPaths).Bins;
        Assert.Equal((true, 0.1m, 0.8m, "Black Lotus\nMox Pearl"), (saved.ScanOnly, saved.MissingPrice!.Value, saved.ConditionMultipliers["Lightly Played"], saved.Watch));
    }

    private sealed class Fake(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Seen { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) { Seen.Add(r); return Task.FromResult(answer(r)); }
    }

    [AvaloniaFact]
    public async Task Systems_check_shows_the_pc_and_the_machine()
    {
        var scan = NewScan();
        var json = JsonSerializer.Serialize(new { ok = true, checks = new[] { new { name = "Camera", status = "warn", detail = "dim", fix = "Clean it" } } });
        var ok = new Fake(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") });
        var vm = new SystemsCheckViewModel(new MainViewModel(), scan, new HttpClient(ok));
        await vm.CheckCommand.ExecuteAsync(null);
        Assert.Equal("Camera", Assert.Single(vm.Machine).Name);
        Assert.Equal("1 problem", vm.Title);                                    // (no card database in tests)
        Show(new SystemsCheckView(), vm);
        var off = new SystemsCheckViewModel(new MainViewModel(), scan, new HttpClient(new Fake(_ => throw new HttpRequestException("no route"))));
        await off.CheckCommand.ExecuteAsync(null);
        Assert.Equal("skip", off.Pc[^1].Status);
        Assert.False(off.HasMachine);
    }

    [Fact]
    public async Task Messages_only_go_out_for_the_chosen_events()
    {
        var web = new Fake(_ => new HttpResponseMessage(HttpStatusCode.OK));
        var s = new MessageSettings { Kinds = ["done"], Ntfy = "my-topic" };
        Assert.Empty(await Messenger.NotifyAsync(s, "valuable", "t", "b", new HttpClient(web)));
        Assert.Empty(web.Seen);
        Assert.Empty(await Messenger.NotifyAsync(s, "done", "Fini ✓", "b", new HttpClient(web)));
        Assert.Equal("https://ntfy.sh/my-topic", Assert.Single(web.Seen).RequestUri!.ToString());
        Assert.Equal("Fini", web.Seen[0].Headers.GetValues("Title").Single().Trim());
        Assert.Contains("isn't set up", await Messenger.SendEmailAsync(s, "t", "b"));
        Assert.StartsWith("Email failed", await Messenger.SendEmailAsync(s with { Email = "me@example.com", SmtpHost = "127.0.0.1", SmtpPort = 1 }, "t", "b"));
    }
}
