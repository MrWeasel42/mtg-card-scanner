using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>
/// The web app's own pages inside this app: library and binders, decks, card search, trades, rules. They are the live
/// pages (schmidt-tcg.vercel.app), so what is new there is here too, without a new version of this app. The page itself
/// stays loaded while other pages of this app are open (see WebAppView).
/// </summary>
public sealed partial class WebAppViewModel : ObservableObject
{
    public const string Site = "https://schmidt-tcg.vercel.app";
    private readonly MainViewModel _main;
    public CloudLink Cloud { get; }
    internal Core.Catalog.CatalogQuery Catalog => _main.PagesCatalog;

    [ObservableProperty] private string _title = "";
    /// <summary>Why the pages can't be shown; blank when they can.</summary>
    [ObservableProperty] private string _problem = "";
    [ObservableProperty] private bool _needsRuntime;
    /// <summary>The page to show ("decks", "search"...).</summary>
    public string Route { get; private set; } = "home";
    /// <summary>Signed out, there is nothing to show: the sign-in form instead. The build's own check goes without.</summary>
    public bool ShowPages => Cloud.SignedIn || SkipSignIn;
    public bool AskSignIn => !ShowPages;
    internal bool SkipSignIn { get; init; }

    public event Action? RouteAsked;

    public WebAppViewModel(MainViewModel main, CloudLink cloud)
    {
        _main = main;
        Cloud = cloud;
        cloud.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName != nameof(CloudLink.SignedIn)) return;
            OnPropertyChanged(nameof(ShowPages));
            OnPropertyChanged(nameof(AskSignIn));
        };
    }

    internal void Go(string route, string title)
    {
        (Route, Title) = (route, title);
        RouteAsked?.Invoke();
    }

    /// <summary>A page's message: { scans: session id, added: true / false } (see scanTell in views_game.js). Anything else is ignored.</summary>
    internal void Said(string json)
    {
        try
        {
            using var d = System.Text.Json.JsonDocument.Parse(json);
            if (d.RootElement is { ValueKind: System.Text.Json.JsonValueKind.Object } o && o.TryGetProperty("scans", out var s) && o.TryGetProperty("added", out var a)
                && s.ValueKind == System.Text.Json.JsonValueKind.String && a.ValueKind is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False)
                _main.Scan?.DeckAdded(s.GetString()!, a.GetBoolean());
        }
        catch (Exception ex) { Log.Error("Message from the web pages", ex); }
    }

    [RelayCommand] private void Back() => _main.GoBack();
    [RelayCommand] private void OpenInBrowser() => OpenLink($"{Site}/#{Route}");
    [RelayCommand] private void GetRuntime() => OpenLink("https://developer.microsoft.com/microsoft-edge/webview2/consumer/");

    /// <summary>In the normal browser. Web addresses only: a page can't start anything else on this PC.</summary>
    internal static void OpenLink(string link)
    {
        if (!Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.Scheme is not ("https" or "http")) return;
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception ex) { Log.Error("Open link", ex); }
    }
}
