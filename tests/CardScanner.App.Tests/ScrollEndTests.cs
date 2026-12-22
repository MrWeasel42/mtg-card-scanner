using Avalonia;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using Avalonia.VisualTree;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>Scrolled all the way down, the last thing on a page is all there (0.9.0: the bottom of "Show more" was cut off).</summary>
public class ScrollEndTests
{
    [AvaloniaTheory]
    [InlineData(false)]
    [InlineData(true)]
    public void The_end_of_the_collection_can_be_reached(bool asList)
    {
        var scan = new IdentifyViewModel(null!, new AppPaths(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"))));
        scan.Settings.CollectionAsList = asList;
        using (var inv = new Inventory(scan.AppPaths.Inventory))
            inv.Commit([.. Enumerable.Range(0, 130).Select(i => new SessionCard { Price = 2, Card = new CardInfo("c" + i, "Card " + i, "m10", "Magic 2010", $"{i}",
                "", "", "nonfoil", "", "", 2, null, null, "", "common", "R", "Instant") })], "s", "S", "Home", "Box");
        var page = new CollectionViewModel(new MainViewModel(), scan);
        page.Refresh();
        var view = new CollectionView { DataContext = page };
        var w = new Window { Width = 1280, Height = 900, Content = view };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        var more = view.GetVisualDescendants().OfType<Button>().Single(b => b.Command == page.ShowMoreCommand);
        var scroll = more.FindAncestorOfType<ScrollViewer>()!;
        scroll.ScrollToEnd();
        Dispatcher.UIThread.RunJobs();
        w.UpdateLayout();
        double end = more.TranslatePoint(new Point(0, more.Bounds.Height), scroll)!.Value.Y;
        Assert.InRange(end, 1, scroll.Bounds.Height);
        w.Close();
    }
}
