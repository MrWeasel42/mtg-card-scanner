using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CardScanner.Core.Vision;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>Undo, the shortcut list, rules text and condition hint in review; type-ahead boxes; Packs &amp; lots.</summary>
public class ReviewToolsTests
{
    private static IdentifyViewModel NewScan() =>
        new(null!, new AppPaths(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"))));

    private static CardInfo Card(string name, string set, string finishes = "nonfoil") =>
        new($"{name}-{set}", name, set, set, "1", "2009-07-17", "2003", finishes, "", "", 1, 2, null, "", "common", "R", "Instant");

    private static ResultItemViewModel Scanned(IdentifyViewModel owner, string name, bool pinned = true, string finishes = "nonfoil") => new(new RecognitionResult
    {
        Source = name + ".jpg", CardImageJpeg = [], CardOutlineFound = false, UpsideDown = false, Elapsed = TimeSpan.FromSeconds(1), Pinned = pinned,
        PinReason = pinned ? "name + set + number agree" : null, NameRead = name,
        Candidates = [new Candidate(Card(name, "m10", finishes), 1, 1, true, true, true), new Candidate(Card(name, "m11", finishes), 1, 1, true, true, true)],
    }, owner);

    [AvaloniaFact]
    public void Undo_takes_back_one_answer_at_a_time_and_a_bulk_answer_at_once()
    {
        var scan = NewScan();
        ResultItemViewModel a = Scanned(scan, "A", finishes: "nonfoil,foil"), b = Scanned(scan, "B"), c = Scanned(scan, "C"), d = Scanned(scan, "D");
        foreach (var x in new[] { a, b, c, d }) scan.Results.Add(x);
        Assert.False(scan.CanUndo);
        a.Choose(a.Candidates[1]);
        a.SelectedFinish = a.FinishOptions.First(f => f.Key == "foil");
        a.Choose(null);                                                       // a mis-click: "wrong card"
        Assert.Equal("↶ Undo (A)", scan.UndoText);
        scan.UndoCommand.Execute(null);
        Assert.Equal((Verdict.LowerCorrect, a.Candidates[1], "foil"), (a.Verdict, a.Chosen, a.SelectedFinish!.Key));
        scan.UndoCommand.Execute(null);
        Assert.Equal((Verdict.None, null, false), (a.Verdict, a.Chosen, scan.CanUndo));

        scan.AcceptGoodCommand.Execute(null);
        Assert.All(new[] { b, c, d }, x => Assert.Equal(Verdict.TopCorrect, x.Verdict));
        Assert.Equal("↶ Undo (3 cards)", scan.UndoText);
        scan.UndoCommand.Execute(null);
        Assert.All(new[] { a, b, c, d }, x => Assert.Equal(Verdict.None, x.Verdict));
        b.Choose(b.Top);
        scan.Results.Remove(b);                                               // gone since: nothing to undo, no crash
        scan.UndoCommand.Execute(null);
        Assert.False(scan.CanUndo);
    }

    [AvaloniaFact]
    public void Keys_in_the_big_view()
    {
        var scan = NewScan();
        ResultItemViewModel a = Scanned(scan, "A", false), b = Scanned(scan, "B", false);
        scan.Results.Add(a);
        scan.Results.Add(b);
        var w = new Window { Width = 1280, Height = 900, Content = new IdentifyView { DataContext = scan } };
        w.Show();
        void Press(Key k, PhysicalKey p) { w.KeyPress(k, RawInputModifiers.None, p, null); Dispatcher.UIThread.RunJobs(); w.UpdateLayout(); }
        try
        {
            scan.OpenCompare(a, a.Top!);
            Dispatcher.UIThread.RunJobs();
            Press(Key.R, PhysicalKey.R);
            Assert.True(scan.Compare!.ShowText);
            Assert.Contains("no rules text", scan.Compare.Text!.Rules);           // no card database in this test
            Press(Key.Enter, PhysicalKey.Enter);
            Assert.Same(b, scan.Compare!.Item);
            Assert.True(scan.Compare.ShowText);                                   // stays open on the next card
            Press(Key.U, PhysicalKey.U);
            Assert.Same(a, scan.Compare!.Item);
            Assert.Equal(Verdict.None, a.Verdict);
            Press(Key.F1, PhysicalKey.F1);
            Assert.True(scan.Compare.ShowKeys);
            Press(Key.Escape, PhysicalKey.Escape);
            Press(Key.Escape, PhysicalKey.Escape);
            Assert.False(scan.Compare!.ShowKeys || scan.Compare.ShowText);
            Press(Key.Escape, PhysicalKey.Escape);
            Assert.Null(scan.Compare);
        }
        finally { w.Content = null; w.Close(); }                             // a scan page left open upsets the next test's
    }

    [AvaloniaFact]
    public void Second_look_moves_the_printing_to_the_top_and_pins_it()
    {
        var scan = NewScan();
        var a = Scanned(scan, "A", pinned: false, finishes: "nonfoil,foil");
        scan.Results.Add(a);
        a.ApplySecondLook(new SecondLook(a.Candidates[1].Card, CollectorLine.Parse("001/249 C M11★EN")));
        Assert.Equal(("m11", true, false, "foil"), (a.Top!.Card.SetCode, a.IsPinned, a.IsSoftPin, a.SelectedFinish!.Key));
        Assert.Equal(["m10"], a.Others.Select(o => o.Card.SetCode));

        var b = Scanned(scan, "B", pinned: false);
        b.Choose(b.Top);                                                      // already answered: hands off
        b.ApplySecondLook(new SecondLook(b.Candidates[1].Card, CollectorLine.Parse("001/249 C M11•EN")));
        Assert.Equal(("m10", false), (b.Top!.Card.SetCode, b.IsPinned));
    }

    [AvaloniaFact]
    public void Close_ups_follow_the_option_shown_and_the_panel_widens_with_the_window()
    {
        var scan = NewScan();
        var a = Scanned(scan, "A", false);
        scan.Results.Add(a);
        var picture = Path.Combine(scan.AppPaths.Root, "card.png");
        using (var bmp = new Avalonia.Media.Imaging.WriteableBitmap(new Avalonia.PixelSize(672, 936), new Avalonia.Vector(96, 96),
                   Avalonia.Platform.PixelFormat.Bgra8888, Avalonia.Platform.AlphaFormat.Opaque)) bmp.Save(picture);
        a.Candidates[0].ImagePath = picture;
        var w = new Window { Width = 1280, Height = 900, Content = new IdentifyView { DataContext = scan } };
        w.Show();
        try
        {
            scan.OpenCompare(a, a.Top!);
            Dispatcher.UIThread.RunJobs();
            w.UpdateLayout();
            var c = scan.Compare!;
            Assert.True(c.HasSymbol && c.HasBottom);
            c.NextCommand.Execute(null);
            Assert.Null(c.SymbolReference);                                      // this printing has no picture
            var panel = ((IdentifyView)w.Content!).FindControl<Border>("SidePanel")!;
            Assert.Equal(340, panel.Width);
            w.Width = 2400;
            Dispatcher.UIThread.RunJobs();
            w.UpdateLayout();
            Assert.Equal(528, panel.Width, 0.5);
        }
        finally { w.Content = null; w.Close(); }
    }

    [AvaloniaFact]
    public async Task Condition_hint_offers_the_condition_but_never_sets_it()
    {
        var item = Scanned(NewScan(), "A");
        await item.CheckWearCommand.ExecuteAsync(null);
        Assert.StartsWith("Couldn't find the card's edges", item.Wear!.Text);
        item.Wear = new WearHintResult("Some edge whitening: check for Lightly Played.", "Lightly Played", 3);
        Assert.Equal(("Near Mint", true), (item.Condition, item.HasWearSuggestion));
        item.UseWearCommand.Execute(null);
        Assert.Equal(("Lightly Played", false), (item.Condition, item.HasWearSuggestion));
    }

    [AvaloniaFact]
    public void Signature_hint_sends_the_card_to_verify_but_never_ticks_signed()
    {
        var scan = NewScan();
        ResultItemViewModel a = Scanned(scan, "A"), b = Scanned(scan, "B");
        scan.Results.Add(a);
        scan.Results.Add(b);
        a.ShowLooksSigned();
        Assert.Equal((false, true), (a.Signed, a.AskSigned));
        Assert.Equal(("To verify (1)", "📌 Pinned (1)"), (scan.QueueLabel, scan.GoodLabel));
        scan.AcceptGoodCommand.Execute(null);                                 // "mark all pinned correct" leaves it to you
        Assert.Equal((Verdict.None, Verdict.TopCorrect), (a.Verdict, b.Verdict));
        a.MarkSignedCommand.Execute(null);
        Assert.Equal((true, false), (a.Signed, a.AskSigned));
        a.Choose(a.Top);
        Assert.Equal("To verify (0)", scan.QueueLabel);
    }

    [AvaloniaFact]
    public void Suggestions_while_typing()
    {
        CardWords.Use(["Lightning Bolt", "Bolt of Keranos", "Chain Lightning", "Lightning Helix"], ["Dwarf", "Dragon", "Equipment"]);
        var add = new SuggestBox { Mode = SuggestMode.AddLine, Text = "4 Sol Ring" };
        var types = new SuggestBox { Mode = SuggestMode.CommaList, Source = SuggestSource.Types };
        var w = new Window { Content = new StackPanel { Children = { add, types } } };
        w.Show();
        add.Typing = "l";
        Assert.Empty(add.Offered);                                            // one letter is too few for names
        add.Typing = "light";
        Assert.Equal(["Lightning Bolt", "Lightning Helix", "Chain Lightning"], add.Offered);
        add.Pick(add.Offered[0]);
        Assert.Equal(("4 Sol Ring\nLightning Bolt", ""), (add.Text, add.Typing));
        types.Typing = "Dwarf, eq";
        Assert.Equal(["Equipment"], types.Offered);
        types.Pick("Equipment");
        Assert.Equal("Dwarf, Equipment", types.Text);
        types.Typing = "Something else";                                      // anything can still be typed
        Assert.Equal("Something else", types.Text);
        w.Close();
        CardWords.Use([], []);
    }

    [AvaloniaFact]
    public void Packs_page_builds_a_pick_list()
    {
        var scan = NewScan();
        var page = new PacksViewModel(new MainViewModel(), scan);
        page.Refresh();
        page.BuildCommand.Execute(null);
        Assert.StartsWith("No cards match", page.Note);
        using (var inv = new Inventory(scan.AppPaths.Inventory))
            inv.Commit([.. Enumerable.Range(0, 6).Select(i => new SessionCard { Scan = i + 1, Card = Card("Card " + i, "m10"), Price = 1, Verdict = "ok" })],
                       "s", "Box", "", "Shelf A", "bulk");
        page.Refresh();
        Assert.Equal(["Any", "Shelf A"], page.Locations);
        (page.Packs, page.Commons, page.Uncommons, page.Rares) = ("2", "2", "1", "0");
        page.BuildCommand.Execute(null);
        Assert.Equal(["Pack 1 · 2 cards · $2.00", "Pack 2 · 2 cards · $2.00"], page.Rows.Select(r => r.Title));
        Assert.Contains("short 2 uncommon", page.Note);
        var w = new Window { Width = 1200, Height = 800, Content = new PacksView { DataContext = page } };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        w.Close();
        var csv = File.ReadAllLines(CsvExport.WritePacks(page.Result!, Path.Combine(scan.AppPaths.ExportsDir, "t")));
        Assert.Equal(("\"Pack\",\"Card\",\"Set\",\"Number\",\"Rarity\",\"Price\",\"Location\"", 5), (csv[0], csv.Length));
        page.Packs = "0";
        page.BuildCommand.Execute(null);
        Assert.StartsWith("Packs has to be", page.Note);
    }
}
