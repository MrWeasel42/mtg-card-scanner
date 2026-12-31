using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using Avalonia.VisualTree;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>A new version is offered in one place: the button in the top right.</summary>
public class UpdateButtonTests
{
    [AvaloniaFact]
    public void A_new_version_shows_one_button()
    {
        var main = new MainViewModel();
        var scan = new IdentifyViewModel(null!, main.Paths);
        var w = new MainWindow { DataContext = main, Width = 1200, Height = 840 };
        w.Show();
        int Offers()
        {
            Dispatcher.UIThread.RunJobs();
            return w.GetVisualDescendants().OfType<Button>().Count(b => b.IsEffectivelyVisible && b.Content is string s && s.StartsWith("Update"));
        }
        foreach (var page in new object[] { new HomeViewModel(main, scan), new SettingsViewModel(main, scan) })
        {
            main.CurrentPage = page;
            main.SetUpdate(null);
            Assert.Equal(0, Offers());
            main.SetUpdate(new AppUpdater.Update("99.0.0", ""));
            Assert.Equal(1, Offers());
            Assert.Equal("Update to v99.0.0", main.AppUpdateText);
            Assert.Contains("99.0.0", main.UpdateNote);
        }
        w.Close();
    }
}
