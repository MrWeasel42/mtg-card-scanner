using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Threading;
using Avalonia.VisualTree;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>"Wrong card" asks which card it is, and lists that card's printings to pick from.</summary>
public class FindCardTests
{
    private static IdentifyViewModel NewScan()
    {
        var root = Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"));
        var scan = new IdentifyViewModel(null!, new AppPaths(root));
        Directory.CreateDirectory(root);
        var db = Path.Combine(root, "find.sqlite");
        using (var con = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={db};Pooling=False"))
        {
            con.Open();
            using var cmd = con.CreateCommand();
            string Row(string id, string name, string set, string no) =>
                $"INSERT INTO cards VALUES ('{id}', '{name}', '{set}', '{set}', '{no}', '2023-06-23', '2015', 'nonfoil,foil', '', '', 1, 2, NULL, '', 'rare', '', 'Instant', 'en', NULL);";
            cmd.CommandText = "CREATE TABLE cards (id, name, set_code, set_name, collector_number, released_at, frame, finishes, promo_types, special_foil, " +
                "price_usd, price_usd_foil, price_usd_etched, image_url, rarity, colors, type_line, lang, flavor_name);" +
                Row("lrw", "Cryptic Command", "lrw", "56") + Row("sld", "Cryptic Command", "sld", "905") + Row("mma", "Cryptic Command", "mma", "41") +
                Row("sym", "Scheming Symmetry", "m20", "113") + Row("cru", "Cryptic Cruiser", "ogw", "44");
            cmd.ExecuteNonQuery();
        }
        scan.TestCatalog = new CardCatalog(db);
        return scan;
    }

    private static CardInfo Card(string name, string set) => new($"{name}-{set}", name, set, set, "1", "2009-07-17", "2003", "nonfoil", "", "", 1, 2, null, "", "common", "R", "Instant");

    private static ResultItemViewModel Scanned(IdentifyViewModel owner, string name, string line = "", bool pinned = false)
    {
        var item = new ResultItemViewModel(new RecognitionResult
        {
            Source = name + ".jpg", CardImageJpeg = [], CardOutlineFound = false, UpsideDown = false, Elapsed = TimeSpan.FromSeconds(1), Pinned = pinned,
            PinReason = pinned ? "name + set + number agree" : null, Collector = CollectorLine.Parse(line),
            Candidates = [new Candidate(Card(name, "m10"), 1, 1, true, true, true), new Candidate(Card(name, "m11"), 1, 1, true, true, true)],
        }, owner);
        owner.Results.Add(item);
        return item;
    }

    [AvaloniaFact]
    public async Task Wrong_card_searches_for_the_right_one_and_undo_goes_back_step_by_step()
    {
        var scan = NewScan();
        ResultItemViewModel a = Scanned(scan, "Scheming Symmetry", "P 090SSecretLarPromo", pinned: true), b = Scanned(scan, "B");
        scan.Filter = ReviewFilter.Good;
        a.MarkNotListedCommand.Execute(null);
        Assert.Equal((Verdict.NotListed, true, true), (a.Verdict, a.Find!.Choosing, a.IsShown));        // never added as that card, even if you stop here
        a.Find.CloseCommand.Execute(null);
        Assert.Equal((Verdict.None, null, false), (a.Verdict, a.Find, scan.CanUndo));
        a.MarkNotListedCommand.Execute(null);
        a.Find.Text = "cryptic comand";                                          // misspelled
        await a.Find.Searching;
        Assert.Contains("Cryptic Command", a.Find.Hits.Select(h => h.Name));
        Assert.Single(a.Find.Hits, h => h.Name == "Cryptic Command");
        await a.Find.PickFirstCommand.ExecuteAsync(null);
        Assert.Equal(("sld", 3, false, true), (a.Top!.Card.Id, a.Candidates.Count, a.IsPinned, a.IsFlagged));     // the number that was read comes first
        Assert.True(a.IsShown && a.Find is { Choosing: false });                  // still on the page to pick from
        a.ApplySecondLook(new SecondLook(Card("Scheming Symmetry", "m11"), CollectorLine.Empty));
        Assert.Equal("sld", a.Top!.Card.Id);                                      // a late check of the old card changes nothing

        a.Choose(a.Candidates[1]);
        Assert.Equal((Verdict.LowerCorrect, "✓ The card you searched for", false, null), (a.Verdict, a.VerdictText, a.IsFlagged, a.Find));
        Assert.Equal(("Cryptic Command", "B"), (a.ShownCard!.Name, b.ShownCard!.Name));
        scan.UndoCommand.Execute(null);
        Assert.Equal((Verdict.None, "sld"), (a.Verdict, a.ShownCard!.Id));
        scan.UndoCommand.Execute(null);
        Assert.Equal(("Scheming Symmetry", 2, true, Verdict.None), (a.ShownCard!.Name, a.Candidates.Count, a.IsPinned, a.Verdict));
        Assert.False(scan.CanUndo);

        a.Choose(a.Top);                                                          // marked right by mistake, then searched: the old answer goes
        a.OpenFind();
        await a.Find!.PickCommand.ExecuteAsync(new FindCardViewModel.Hit("Cryptic Command", ""));
        Assert.Equal(Verdict.None, a.Verdict);
        scan.UndoCommand.Execute(null);
        Assert.Equal((Verdict.TopCorrect, a.Top, "Scheming Symmetry"), (a.Verdict, a.Chosen, a.ShownCard!.Name));

        b.OpenFind();
        b.Find!.CantFindCommand.Execute(null);
        Assert.Equal((Verdict.NotListed, null), (b.Verdict, b.Find));
    }

    [AvaloniaFact]
    public async Task In_the_big_view_typing_is_only_typing()
    {
        var scan = NewScan();
        ResultItemViewModel a = Scanned(scan, "Scheming Symmetry"), b = Scanned(scan, "B");
        var w = new Window { Width = 1600, Height = 1000, Content = new IdentifyView { DataContext = scan } };
        w.Show();
        void Run() { Dispatcher.UIThread.RunJobs(); w.UpdateLayout(); Dispatcher.UIThread.RunJobs(); }
        void Press(Key k, PhysicalKey p) { w.KeyPress(k, RawInputModifiers.None, p, null); Run(); }
        void Type(string text) { foreach (var ch in text) { var k = Enum.Parse<Key>(char.ToUpperInvariant(ch).ToString()); w.KeyPress(k, RawInputModifiers.None, Enum.Parse<PhysicalKey>(k.ToString()), ch.ToString()); w.KeyTextInput(ch.ToString()); Run(); } }
        try
        {
            scan.OpenCompare(a, a.Top!);
            Run();
            // "The Professor" in the Signed by box opened the rules, flipped the card and skipped it
            a.Signed = true;
            Run();
            w.GetVisualDescendants().OfType<TextBox>().First(t => t.Watermark?.StartsWith("Signed by") == true && t.IsEffectivelyVisible).Focus();
            Type("Professorum");
            Press(Key.Enter, PhysicalKey.Enter);
            Assert.Equal(("Professorum", a, false, Verdict.None), (a.SignedBy, scan.Compare!.Item, scan.Compare.ShowText, a.Verdict));

            scan.Compare.WrongCardCommand.Execute(null);
            Run();
            Type("crypticc");
            Assert.Equal("crypticc", a.Find!.Text);                               // the box has the focus right away
            Press(Key.Escape, PhysicalKey.Escape);
            Assert.True(a.Find is null && scan.Compare is not null);
            scan.Compare!.WrongCardCommand.Execute(null);
            Run();
            a.Find!.Text = "cryptic com";
            await a.Find.Searching;
            Run();
            await a.Find.PickFirstCommand.ExecuteAsync(null);
            Run();
            Assert.Equal((a, a.Top, "Cryptic Command"), (scan.Compare!.Item, scan.Compare.Candidate, scan.Compare.Title));
            Press(Key.Right, PhysicalKey.ArrowRight);
            Press(Key.Enter, PhysicalKey.Enter);
            Assert.Equal((Verdict.LowerCorrect, b), (a.Verdict, scan.Compare!.Item));
            Assert.Equal("Cryptic Command", a.Chosen!.Name);
        }
        finally { w.Content = null; w.Close(); }
    }
}
