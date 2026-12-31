using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.LogicalTree;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>The side menu, the top bar, and card pictures.</summary>
public class SideMenuTests
{
    private static AppPaths NewPaths() => new(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N")));

    [AvaloniaFact]
    public void Menu_lights_the_open_page_and_the_bar_names_it()
    {
        var scan = new IdentifyViewModel(null!, NewPaths());
        var main = new MainViewModel();
        var w = new MainWindow { DataContext = main, Width = 1200, Height = 840 };
        w.Show();
        foreach (var (page, key, title) in new (object, string, string)[]
                 {
                     (new HomeViewModel(main, scan), "home", ""), (scan, "scan", "Scan"), (new CollectionViewModel(main, scan), "collection", "Collection"),
                     (new PacksViewModel(main, scan), "collection", "Packs & lots"), (new HistoryViewModel(main, scan), "home", "Session history"), (new SettingsViewModel(main, scan), "settings", "Settings"),
                 })
        {
            main.CurrentPage = page;
            Dispatcher.UIThread.RunJobs();
            Assert.Equal((key, title), (main.NavKey, main.PageTitle));
        }
        main.ShowWeb("decks", "Decks");
        Assert.Equal("decks", main.NavKey);
        main.ShowWeb("collection", "Library");
        Assert.Equal("library", main.NavKey);
        w.Close();
    }

    [AvaloniaFact]
    public void Added_cards_that_were_wanted_are_said_until_closed()
    {
        var main = new MainViewModel();
        var w = new MainWindow { DataContext = main, Width = 1200, Height = 840 };
        w.Show();
        Assert.False(main.WishSaid);
        main.SayWished(3, 0);
        Assert.Equal(("Took 3 cards you added off your wishlist.", false, "OK"), (main.WishText, main.WishAsks, main.WishClose));
        main.SayWished(0, 1);
        Assert.Equal(("Took 3 cards you added off your wishlist. 1 card you added is on your wishlist in another printing.", true, "Later"), (main.WishText, main.WishAsks, main.WishClose));
        Dispatcher.UIThread.RunJobs();
        main.OpenWishCommand.Execute(null);
        Assert.Equal((false, "wishcheck", "library"), (main.WishSaid, main.Web.Route, main.NavKey));
        w.Close();
    }

    /// <summary>Eric's order, top to bottom. Collection only shows when it's switched on in Settings.</summary>
    [AvaloniaFact]
    public void Menu_is_in_the_order_picked()
    {
        var w = new MainWindow { DataContext = new MainViewModel(), Width = 1200, Height = 840 };
        w.Show();
        var rail = w.GetLogicalDescendants().OfType<Button>().Where(b => b.Classes.Contains("rail"));
        Assert.Equal(["home", "search", "library", "collection", "decks", "scan", "sorter", "trade", "friends", "rules", "settings"],
            rail.Select(b => (string)b.CommandParameter!));
        w.Close();
    }

    [Fact]
    public async Task Pictures_only_come_from_Scryfall_and_only_under_a_safe_name()
    {
        var paths = NewPaths();
        var cache = new ThumbnailCache(paths);
        const string id = "0a1b2c3d-0000-4000-8000-000000000001", url = "https://cards.scryfall.io/normal/front/0/a/x.jpg";
        Directory.CreateDirectory(paths.ThumbnailDir);
        var file = Path.Combine(paths.ThumbnailDir, id + "_normal.jpg");
        File.WriteAllBytes(file, [1]);
        Assert.Equal(file, await cache.GetSmallAsync(id, url));
        Assert.Null(await cache.GetSmallAsync("..\\..\\x", url));
        Assert.Null(await cache.GetSmallAsync(id, "https://example.com/x.jpg"));
    }

    [AvaloniaFact]
    public void Home_shows_the_value_and_the_newest_cards()
    {
        var scan = new IdentifyViewModel(null!, NewPaths());
        var card = new CardInfo("x", "Sol Ring", "c21", "Commander 2021", "263", "2021-04-23", "2015", "nonfoil", "", "", 1.5m, null, null, "", "uncommon", "", "Artifact");
        using (var inv = new Inventory(scan.AppPaths.Inventory))
            inv.Commit([new SessionCard { Card = card, Price = 1.5m }, new SessionCard { Card = card, Price = 1.5m }], "s", "S", "", "", "");
        var home = new HomeViewModel(new MainViewModel(), scan);
        home.Refresh();
        Assert.Equal("$3.00", home.CollectionValue);
        Assert.Equal("2 cards · 1 line", home.CollectionCount);
        Assert.Equal("Sol Ring", Assert.Single(home.NewCards).Item.Name);
    }

    [AvaloniaFact]
    public void Home_shows_set_badges_and_a_click_opens_that_badge()
    {
        var scan = new IdentifyViewModel(null!, NewPaths());
        SessionCard Card(int n, string finish = "nonfoil") => new() { Card = new CardInfo("x" + n, "Card " + n, "ltr", "The Lord of the Rings", n.ToString(), "2023-06-23", "2015", "nonfoil,foil", "", "", 1m, null, null, "", "common", "", "Creature"), Finish = finish, Price = 1m };
        using (var inv = new Inventory(scan.AppPaths.Inventory)) inv.Commit([.. Enumerable.Range(1, 281).Select(n => Card(n)), Card(5, "foil")], "s", "S", "", "", "");
        var main = new MainViewModel();
        var home = new HomeViewModel(main, scan);
        home.Refresh();
        Assert.Equal("1 earned", home.BadgeNote);
        Assert.Equal(["LTR~main", "LTR~mainf"], home.Badges.Select(b => b.Id));
        Assert.Equal(("Complete", "1 of 281"), (home.Badges[0].Count, home.Badges[1].Count));
        Assert.NotEqual(SetSymbols.Of("no such set"), home.Badges[0].Glyph);
        var w = new Window { Width = 1200, Height = 900, Content = new HomeView { DataContext = home } };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        w.UpdateLayout();
        home.OpenBadgeCommand.Execute(home.Badges[1]);
        Assert.Equal(("badge/LTR~mainf", "home"), (main.Web.Route, main.NavKey));
        w.Close();
    }
}
