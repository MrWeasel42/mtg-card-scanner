using System.Net;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using Xunit;

namespace CardScanner.App.Tests;

public class CloudPagesTests
{
    private sealed class Refuses : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.BadRequest) { Content = new StringContent("""{"msg":"Invalid login credentials"}""") });
    }

    private static void Show(Control page, object dataContext)
    {
        page.DataContext = dataContext;
        var w = new Window { Width = 1280, Height = 900, Content = page };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        w.UpdateLayout();
        w.Close();
    }

    [AvaloniaFact]
    public async Task Sign_in_form_opens_and_says_what_is_wrong()
    {
        var root = Path.Combine(Path.GetTempPath(), "mtgscan-cloud-" + Guid.NewGuid().ToString("N"));
        var cloud = new CloudLink(new AppPaths(root), new HttpClient(new Refuses()));
        Show(new AccountView(), cloud);
        await cloud.SignInCommand.ExecuteAsync(null);
        Assert.Equal("Fill in your email and password.", cloud.Note);
        (cloud.Email, cloud.Password) = ("me@example.com", "nope");
        await cloud.SignInCommand.ExecuteAsync(null);
        Assert.Equal("⚠ Invalid login credentials", cloud.Note);
        Assert.True(cloud.SignedOut);
        Assert.False(File.Exists(Path.Combine(root, "account.json")));
    }

    [AvaloniaFact]
    public void Web_pages_open_over_the_others_and_back_returns()
    {
        var main = new MainViewModel();
        var w = new MainWindow { DataContext = main };
        w.Show();
        var before = main.CurrentPage;
        main.ShowWeb("decks", "Decks");
        Dispatcher.UIThread.RunJobs();
        Assert.True(main.WebOpen);
        Assert.Null(main.NativePage);
        Assert.True(main.Web.AskSignIn);                         // signed out: the form, not the pages
        main.GoBack();
        Assert.Same(before, main.CurrentPage);
        Assert.False(main.WebOpen);
        w.Close();
    }
}
