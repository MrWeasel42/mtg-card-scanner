using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core.Catalog;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>The big "Update available" banner: Update, or Not now, which says where it is in Settings.</summary>
public class UpdateBannerTests
{
    [AvaloniaFact]
    public void Not_now_says_where_it_is_and_only_the_next_version_comes_up_again()
    {
        var main = new MainViewModel();
        var before = UiSettings.Load(main.Paths).SkippedUpdate;
        var w = new MainWindow { DataContext = main, Width = 1200, Height = 840 };
        w.Show();
        try
        {
            var banner = w.FindControl<Border>("UpdateBanner")!;
            Assert.False(banner.IsVisible);
            main.OfferUpdate(new AppUpdater.Update("99.0.0", ""));
            Dispatcher.UIThread.RunJobs();
            Assert.True(banner.IsVisible && banner.Bounds.Height > 80 && main.BannerOffer);
            Assert.Contains("99.0.0", main.BannerText);
            Assert.True(main.HasAppUpdate);
            foreach (var page in new object[] { new SettingsViewModel(main, new IdentifyViewModel(null!, main.Paths)), main.Web, main.Setup })
            {
                main.CurrentPage = page;                                             // it stays up until a button is clicked
                Dispatcher.UIThread.RunJobs();
                Assert.True(banner.IsVisible && main.BannerOffer);
            }

            main.SkipUpdateCommand.Execute(null);
            Assert.True(main.BannerLater && !main.BannerOffer);
            Assert.Contains("Settings > App updates", main.BannerText);
            main.CloseBannerCommand.Execute(null);
            Dispatcher.UIThread.RunJobs();
            Assert.False(banner.IsVisible);

            main.OfferUpdate(new AppUpdater.Update("99.0.0", ""));
            Assert.False(main.BannerShown);
            Assert.Equal("Update to v99.0.0", main.AppUpdateText);                   // the button in the top right stays
            main.OfferUpdate(new AppUpdater.Update("99.0.0", ""), asked: true);      // "Check for an update" in Settings
            Assert.True(main.BannerOffer);
            main.CloseBannerCommand.Execute(null);
            main.OfferUpdate(new AppUpdater.Update("99.1.0", ""));
            Assert.True(main.BannerOffer);
        }
        finally
        {
            var s = UiSettings.Load(main.Paths); s.SkippedUpdate = before; s.Save();
            w.Close();
        }
    }
}
