using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using Avalonia.VisualTree;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using Microsoft.Data.Sqlite;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>A whole sort from the Card sorter page: bins, set lock and mode set up with the machine off or on, started, run.
/// Also decks as bin lists, and the Collection page's menu switch.</summary>
public class SorterSetupTests
{
    private static IdentifyViewModel NewScan(AppPaths? paths = null)
    {
        var scan = new IdentifyViewModel(null!, paths ?? new AppPaths(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"))));
        scan.Settings.AlertSound = false;
        return scan;
    }

    /// <summary>A pretend card sorter: answers its API and keeps what was sent.</summary>
    private sealed class FakeMachine : HttpMessageHandler
    {
        public bool On;
        public JsonNode State = new JsonObject { ["ok"] = true, ["state"] = "idle" };
        public JsonArray Sessions = [];
        public string? Refuse;
        public List<(string Path, JsonNode? Body)> Sent { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            if (!On) throw new HttpRequestException("no route");
            var path = r.RequestUri!.AbsolutePath["/api/".Length..];
            if (r.Method == HttpMethod.Post) Assert.NotNull(r.Content!.Headers.ContentLength);       // or the sorter reads nothing
            if (r.Method == HttpMethod.Post) Sent.Add((path, JsonNode.Parse(await r.Content!.ReadAsStringAsync(ct))));
            JsonNode answer = r.Method == HttpMethod.Post ? Refuse is { } why ? new JsonObject { ["ok"] = false, ["error"] = why } : new JsonObject { ["ok"] = true }
                : path switch
                {
                    "state" => State,
                    "sessions" => new JsonObject { ["sessions"] = Sessions.DeepClone() },
                    "setup-options" => new JsonObject { ["binsInUse"] = 9, ["setLocks"] = new JsonObject { ["Catalog"] = new JsonArray("mh3", "spg") } },
                    _ => new JsonObject(),
                };
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(answer.ToJsonString(), Encoding.UTF8, "application/json") };
        }
        public JsonNode Last(string path) => Sent.Last(x => x.Path == path).Body!;
    }

    private static async Task Until(Func<bool> done)
    {
        for (int i = 0; i < 200 && !done(); i++) { Dispatcher.UIThread.RunJobs(); await Task.Delay(10); }
        Assert.True(done());
    }

    private static void Show(Control page, object dataContext, Action<Control>? look = null)
    {
        page.DataContext = dataContext;
        var w = new Window { Width = 1280, Height = 1400, Content = page };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        w.UpdateLayout();
        look?.Invoke(page);
        w.Close();
    }

    private static void AddDeck(IdentifyViewModel scan, string id, string name, params (string Card, int Qty)[] cards)
    {
        using (new Inventory(scan.AppPaths.Inventory)) { }                     // (makes the tables)
        using var con = new SqliteConnection("Data Source=" + scan.AppPaths.Inventory);
        con.Open();
        using var c = con.CreateCommand();
        c.CommandText = $"INSERT OR REPLACE INTO cloud_decks VALUES ('{id}', '{name}', 'modern'); DELETE FROM cloud_deck_cards WHERE deck_id = '{id}';"
            + string.Concat(cards.Select((x, i) => $"INSERT INTO cloud_deck_cards VALUES ('{id}-{i}', '{id}', '', '{x.Card}', {x.Qty}, 'main');"));
        c.ExecuteNonQuery();
    }

    [AvaloniaFact]
    public async Task A_sort_is_set_up_with_the_machine_off_and_started_when_it_is_on()
    {
        var scan = NewScan();
        var net = new FakeMachine();
        var vm = new MachineViewModel(new MainViewModel(), scan, new HttpClient(net));
        vm.Show();
        await Until(() => vm.StatusText.StartsWith("Can't reach"));
        Assert.True(vm.ShowSetup);
        Assert.False(vm.StartEnabled);
        Assert.Contains("isn't connected", vm.StartBlock);
        var ed = scan.BinEditor;
        ed.BinsInUse = 4;
        ed.Slots[0].Main.Kind = "Rarity";
        ed.Slots[0].Main.Rarities.First(o => o.Code == "mythic").IsOn = true;
        vm.IsSort = true;
        vm.SetLock = "hob";
        Show(new MachineView(), vm, v => Assert.Contains(v.GetVisualDescendants().OfType<BinEditorView>(), b => b.IsEffectivelyVisible));
        vm.Hide();
        // the same setup as in Settings, also after a restart of the app
        var saved = UiSettings.Load(scan.AppPaths);
        Assert.Equal((4, RuleKind.Rarity, false, "hob"), (saved.Bins.BinsInUse, saved.Bins.Rules[0]!.Kind, saved.CatalogMode, saved.SorterSetLocks["Sort"]));

        net.On = true;
        vm.Show();
        await Until(() => vm.StartEnabled && vm.BinsNote.Length > 0);
        Assert.Contains("9 bins", vm.BinsNote);
        Assert.Equal(("Sort", "hob"), (vm.Mode, vm.SetLock));
        vm.IsCatalog = true;
        Assert.Equal("mh3, spg", vm.SetLock);                                  // (what the machine used last in that mode)
        vm.IsSort = true;
        vm.NewName = "Friday";
        await vm.StartSortCommand.ExecuteAsync(null);
        var sent = net.Last("session/start");
        Assert.Equal(("Friday", "Sort", "hob"), ((string)sent["name"]!, (string)sent["mode"]!, (string)sent["sets"]!));
        Assert.Equal(4, sent["setup"]!.AsObject().Single(p => p.Key.Equals("binsInUse", StringComparison.OrdinalIgnoreCase)).Value!.GetValue<int>());
        Assert.False(scan.Settings.SorterSetLocks.ContainsKey("Sort"));

        vm.IsTokens = true;                                                    // tokens have no bins to set up
        Show(new MachineView(), vm, v => Assert.DoesNotContain(v.GetVisualDescendants().OfType<BinEditorView>(), b => b.IsEffectivelyVisible));
        net.Refuse = "The feeder is empty.";
        await vm.StartSortCommand.ExecuteAsync(null);
        Assert.Equal("Tokens", (string)net.Last("session/start")["mode"]!);
        Assert.Contains("The feeder is empty.", vm.StartNote);
        vm.Hide();
        Assert.False(UiSettings.Load(scan.AppPaths).CatalogMode);
    }

    [AvaloniaFact]
    public async Task A_stopped_run_is_reviewed_carried_on_or_put_away_from_the_page()
    {
        var net = new FakeMachine { On = true };
        JsonObject Session(string mode, int pass) => new()
        {
            ["id"] = "s 1", ["name"] = "Friday", ["mode"] = mode, ["state"] = "stopped", ["cards"] = 5, ["toReview"] = 2, ["pass"] = pass, ["binsInUse"] = 2,
            ["binLabels"] = new JsonArray("Rare", "Flagged"), ["binCounts"] = new JsonObject { ["1"] = 4 }, ["binNow"] = new JsonObject { ["1"] = 3 }, ["lots"] = new JsonObject { ["1"] = 3 },
        };
        net.State = new JsonObject { ["state"] = "stopped", ["session"] = Session("Catalog", 0) };
        net.Sessions = [Session("Catalog", 0)];
        var vm = new MachineViewModel(new MainViewModel(), NewScan(), new HttpClient(net));
        vm.Show();
        await Until(() => vm.IsStopped && vm.Sessions.Count == 1);
        Assert.Equal((true, false, true, false), (vm.ShowReview, vm.ShowPairs, vm.CanScanMore, vm.StartEnabled));
        Assert.Contains("Finish the last session", vm.StartBlock);
        Assert.Equal("3 / 3 in the bin · FULL", vm.Bins[0].Lot);
        Assert.True(vm.Sessions[0] is { ShowReview: true, CanKeep: true });
        await vm.EmptyBinCommand.ExecuteAsync(vm.Bins[0]);
        Assert.Equal(1, (int)net.Last("bins/empty")["bin"]!);
        await vm.ScanMoreCommand.ExecuteAsync(null);
        Assert.Equal("s 1", (string)net.Last("session/start")["keepGoing"]!);
        vm.ReviewNowCommand.Execute(null);
        Assert.EndsWith("#review/s%201", vm.PageAddress);
        Show(new MachineView(), vm);
        await vm.ClosePageCommand.ExecuteAsync(null);
        Assert.False(vm.PageOpen);

        net.State = new JsonObject { ["state"] = "stopped", ["session"] = Session("Tokens", 1) };
        await Until(() => vm.CanFlip);
        Assert.Equal((false, true, false), (vm.ShowReview, vm.ShowPairs, vm.CanScanMore));
        await vm.FlipCommand.ExecuteAsync(null);
        Assert.Equal("s 1", (string)net.Last("session/pass2")["id"]!);
        await vm.FinishLaterCommand.ExecuteAsync(null);
        Assert.Contains(net.Sent, x => x.Path == "session/close");
        vm.Hide();
    }

    [AvaloniaFact]
    public async Task A_deck_fills_a_bin_and_the_watch_list_and_stays_up_to_date()
    {
        var scan = NewScan();
        AddDeck(scan, "d1", "Burn", ("Lightning Bolt", 4), ("Shock", 4));
        scan.Settings.CardLists["Power"] = "Black Lotus";
        var net = new FakeMachine { On = true };
        var vm = new MachineViewModel(new MainViewModel(), scan, new HttpClient(net));
        vm.Show();
        await Until(() => vm.StartEnabled);
        var ed = scan.BinEditor;
        var deck = Assert.Single(ed.ListChoices, c => c.Deck is not null);
        ed.Selected = ed.Slots[0];
        ed.Slots[0].Main.Kind = "Deck list (build a deck)";
        ed.RulePick = deck;
        ed.WatchPick = deck;
        Assert.Equal((true, "4 Lightning Bolt\n4 Shock"), (ed.Slots[0].Main.HasDeck, ed.Slots[0].Main.DeckText));
        Show(new BinEditorView(), ed);
        ed.Slots[0].Main.Deck.Missing = true;
        AddDeck(scan, "d1", "Burn 2", ("Opt", 1));                              // edited on the Decks page after that
        await vm.StartSortCommand.ExecuteAsync(null);
        var setup = net.Last("session/start")["setup"]!.Deserialize<BinSetup>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
        Assert.Equal(("Burn 2 (1 missing)", "1 Opt", "1 Opt"), (setup.Rules[0]!.Label, setup.Rules[0]!.DeckList, setup.Watch));

        ed.WatchPick = ed.ListChoices.Single(c => c.SavedList == "Power");     // a saved list takes the deck's place
        Assert.Equal((false, "Black Lotus"), (ed.WatchDeck.IsOn, ed.WatchText));
        ed.Slots[0].Main.Deck.RemoveCommand.Execute(null);                     // back to typing: the cards stay
        Assert.True(ed.Slots[0].Main is { HasTypedList: true, DeckText.Length: > 0 });
        var settings = new SettingsViewModel(new MainViewModel(), scan);
        settings.Refresh();
        Assert.Equal("Burn 2", Assert.Single(settings.Decks).Name);
        vm.Hide();
    }

    [AvaloniaFact]
    public void Saved_setups_and_presets_load_from_one_dropdown_as_soon_as_they_are_picked()
    {
        var scan = NewScan();
        var ed = scan.BinEditor;
        var view = new BinEditorView { DataContext = ed };
        var w = new Window { Width = 1280, Height = 900, Content = view };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        var box = view.GetVisualDescendants().OfType<ComboBox>().Single(b => ReferenceEquals(b.ItemsSource, ed.SetupChoices));
        void Pick(string text) { box.SelectedItem = ed.SetupChoices.Single(c => c.Text == text); Dispatcher.UIThread.RunJobs(); }
        int changed = 0;
        ed.Changed += () => changed++;

        ed.BinsInUse = 4;
        ed.Slots[0].Main.Kind = "Rarity";
        ed.Slots[0].Main.Rarities.First(o => o.Code == "mythic").IsOn = true;
        Assert.Null(ed.SetupPick);                                             // made by hand
        ed.SaveName = "Mythics";
        ed.SaveAsCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.Equal("★ Mythics", box.SelectedItem?.ToString());

        changed = 0;
        Pick("Color");
        Assert.True(changed > 0);                                              // (so the pages save it)
        Assert.NotEqual("Mythic", ed.Slots[0].Summary);
        ed.UndoPickCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(("Mythic", "★ Mythics", false), (ed.Slots[0].Summary, box.SelectedItem?.ToString(), ed.CanUndoPick));

        ed.BinsInUse = 6;
        ed.Slots[0].Main.Kind = "Everything else";                             // changed by hand: it can be loaded again
        Dispatcher.UIThread.RunJobs();
        Assert.Null(box.SelectedItem);
        Pick("★ Mythics");
        Assert.Equal(("Mythic", 4), (ed.Slots[0].Summary, ed.BinsInUse));

        Pick("Sift, then sort");
        ed.SiftMinText = "25";
        Assert.Equal(("Sift: $25 and up", "25", true), (ed.Slots[0].Summary, ed.SiftMinText, ed.IsSift));
        ed.UndoPickCommand.Execute(null);                                      // to before the pick, not the price before
        Assert.Equal("Mythic", ed.Slots[0].Summary);

        // the page opened again after a restart shows and loads it too
        var again = NewScan(scan.AppPaths).BinEditor;
        again.SetupPick = again.SetupChoices.Single(c => c.Saved == "Mythics");
        Assert.Equal("Mythic", again.Slots[0].Summary);
        again.DeleteSavedCommand.Execute(null);
        Assert.Equal((false, "Mythic"), (again.SetupChoices.Any(c => c.Saved is not null), again.Slots[0].Summary));
        w.Close();
    }

    [AvaloniaFact]
    public void Collection_page_is_hidden_until_it_is_switched_on_and_exports_are_one_menu()
    {
        var scan = NewScan();
        Assert.False(scan.Settings.ShowCollection);
        var main = new MainViewModel();
        Assert.False(main.CollectionShown);
        main.ShowCollection();                                                 // the Library has the same cards
        Assert.Equal("library", main.NavKey);
        var page = new CollectionViewModel(main, scan);
        page.Refresh();
        Show(new CollectionView(), page, v =>
        {
            Assert.DoesNotContain(v.GetVisualDescendants().OfType<Button>(), b => b.Command == page.ExportCommand);
            var export = v.GetVisualDescendants().OfType<Button>().Single(b => b.Name == "ExportButton");
            export.Flyout!.ShowAt(export);
            Dispatcher.UIThread.RunJobs();
            Assert.True(export.Flyout.IsOpen);
            export.Flyout.Hide();
        });
        Assert.Equal(7, page.Exports.Count);
    }
}
