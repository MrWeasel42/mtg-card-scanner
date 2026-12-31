using Avalonia.Threading;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>Top level: shows the setup/download page until the catalog is ready, then the main page.</summary>
public partial class MainViewModel : ObservableObject, IDisposable
{
    public static string AppVersion =>
        typeof(MainViewModel).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "dev";

    public AppPaths Paths { get; } = Log.Paths;
    private readonly CatalogUpdater _updater;
    private Recognizer? _recognizer;
    /// <summary>The card database, for the web app's pages.</summary>
    internal CatalogQuery PagesCatalog { get; }

    [ObservableProperty] private object? _currentPage;
    [ObservableProperty] private string _catalogText = "Snap it. Scan it. Sort it.";
    [ObservableProperty] private bool _updateAvailable;
    [ObservableProperty] private string? _appUpdateText;
    private AppUpdater.Update? _appUpdate;
    /// <summary>The big banner under the top bar (not over the page: the web pages would cover it): "" (closed), offer, busy, later or error.</summary>
    [ObservableProperty, NotifyPropertyChangedFor(nameof(BannerShown), nameof(BannerTitle), nameof(BannerText), nameof(BannerOffer), nameof(BannerLater))]
    private string _banner = "";
    public bool BannerShown => Banner != "";
    public bool BannerOffer => Banner is "offer" or "error";
    public bool BannerLater => Banner == "later";
    public string BannerTitle => Banner switch { "offer" => "Update available", "busy" => "Updating…", "error" => "The update didn't download", _ => "OK, not now" };
    public string BannerText => Banner switch
    {
        "offer" => $"Version {_appUpdate?.Version} is ready (you have {AppVersion}). It downloads, installs and opens the app again. Your cards and settings stay put.",
        "busy" => AppUpdateText + ". The app closes and opens again when it's done.",
        "error" => "Check your internet connection and try again.",
        _ => "When you're ready, go to Settings > App updates and click Update.",
    };
    /// <summary>What Settings > App updates says.</summary>
    public string UpdateNote => _updateNote ?? (_appUpdate is { } u ? $"Version {u.Version} is ready. You have {AppVersion}." : $"This is version {AppVersion}.");
    private string? _updateNote;
    public bool HasAppUpdate => _appUpdate is not null;
    partial void OnAppUpdateTextChanged(string? value) => OnPropertyChanged(nameof(BannerText));

    public SetupViewModel Setup { get; }
    public IdentifyViewModel? Scan { get; private set; }
    public HomeViewModel? Home { get; private set; }
    public SettingsViewModel? SettingsPage { get; private set; }
    public MachineViewModel? MachinePage { get; private set; }
    public HistoryViewModel? HistoryPage { get; private set; }
    public CollectionViewModel? CollectionPage { get; private set; }
    public PacksViewModel? PacksPage { get; private set; }
    public TokensViewModel? TokensPage { get; private set; }
    public PlannerViewModel? PlannerPage { get; private set; }
    public SystemsCheckViewModel? ChecksPage { get; private set; }
    /// <summary>The account: collection sync and the web app's pages.</summary>
    public CloudLink Cloud { get; }
    /// <summary>What each set badge needs.</summary>
    public BadgeData Badges { get; }
    /// <summary>The web app's pages. Not a normal page: it stays in the window and is shown over the others.</summary>
    public WebAppViewModel Web { get; }
    public bool WebOpen => ReferenceEquals(CurrentPage, Web);
    /// <summary>The page in the normal place; none while the web app's pages are open.</summary>
    public object? NativePage => WebOpen ? null : CurrentPage;
    /// <summary>Alerts shown over whatever page is open.</summary>
    public System.Collections.ObjectModel.ObservableCollection<Notice> Notices => global::CardScanner.App.Notices.Shown;
    /// <summary>The pages "← Back" goes back through.</summary>
    private readonly Stack<object> _back = new();

    /// <summary>The pages can be switched once the card database is loaded.</summary>
    [ObservableProperty] private bool _ready;

    public MainViewModel()
    {
        _updater = new CatalogUpdater(Paths);
        PagesCatalog = new CatalogQuery(Paths.Database);
        Setup = new SetupViewModel(this);
        DataMigration.Run(Paths);
        Cloud = new CloudLink(Paths);
        Badges = new BadgeData(Paths);
        Badges.Updated += () => (CurrentPage as HomeViewModel)?.LoadCollection();
        Web = new WebAppViewModel(this, Cloud) { SkipSignIn = Environment.GetCommandLineArgs().Contains("--show-web-pages") };
        Cloud.Synced += () => { Scan?.LoadDecks(); (CurrentPage as HistoryViewModel)?.CheckBoxes(); };
        Cloud.Received += () => { if (CurrentPage is CollectionViewModel c) c.CloudChanged(); else if (CurrentPage is HomeViewModel h) h.LoadCollection(); };
        CurrentPage = Setup;
        UiSettings.ApplyTheme(UiSettings.Load(Paths).Theme);
    }

    /// <summary>The logo / name in the top left.</summary>
    [RelayCommand]
    private void GoHome()
    {
        if (Home is null) return;
        _back.Clear();
        Home.Refresh();
        CurrentPage = Home;
    }

    public void ShowScan()
    {
        if (Scan is null) return;
        _back.Clear();
        CurrentPage = Scan;
    }

    private void Open(object? page)
    {
        if (page is null || ReferenceEquals(page, CurrentPage)) return;
        if (CurrentPage is not null) _back.Push(CurrentPage);
        Enter(page);
    }

    private void Enter(object page)
    {
        switch (page)
        {
            case HomeViewModel h: h.Refresh(); break;
            case SettingsViewModel s: s.Refresh(); break;
            case MachineViewModel m: m.Show(); break;
            case HistoryViewModel h: h.Refresh(); _ = Cloud.SyncAsync(); break;
            case CollectionViewModel c: c.Refresh(); _ = Cloud.SyncAsync(); break;
            case PacksViewModel p: p.Refresh(); break;
            case TokensViewModel t: t.Refresh(); break;
            case PlannerViewModel p: p.Refresh(); break;
            case SystemsCheckViewModel k: if (!k.CheckCommand.IsRunning) k.CheckCommand.Execute(null); break;
        }
        CurrentPage = page;
    }

    /// <summary>A page of the web app: home, decks, search, trade, rules...</summary>
    public void ShowWeb(string route, string title)
    {
        Open(Web);
        Web.Go(route, title);
        OnPropertyChanged(nameof(NavKey));
    }

    // ---- the side menu, the same as the web app's
    /// <summary>Which button in the side menu is lit.</summary>
    public string NavKey => CurrentPage switch
    {
        IdentifyViewModel or TokensViewModel or PlannerViewModel => "scan", MachineViewModel => "sorter", CollectionViewModel or PacksViewModel => "collection", SettingsViewModel => "settings",
        WebAppViewModel w => w.Route is "collection" or "opened" ? "library" : w.Route.StartsWith("fromscan/") ? "decks" : w.Route.StartsWith("badge") ? "home" : w.Route, _ => "home",
    };
    /// <summary>The name in the bar on top; blank for a page that has its own heading.</summary>
    public string PageTitle => CurrentPage switch
    {
        MachineViewModel => "Card sorter", CollectionViewModel => "Collection", SettingsViewModel => "Settings",
        HistoryViewModel => "Session history", SystemsCheckViewModel => "Systems check", IdentifyViewModel => "Scan", PacksViewModel => "Packs & lots", TokensViewModel => "Tokens", PlannerViewModel => "A–Z sort planner", _ => "",
    };
    /// <summary>Home (and the first start) show the logo and name instead of a title.</summary>
    public bool ShowBrand => CurrentPage is null or HomeViewModel or SetupViewModel;

    [RelayCommand]
    private void Nav(string key)
    {
        if (!Ready) return;
        _back.Clear();
        switch (key)
        {
            case "home": GoHome(); break;
            case "scan": ShowScan(); break;
            case "sorter": ShowMachine(); break;
            case "collection": ShowCollection(); break;
            case "settings": ShowSettings(); break;
            case "library": ShowWeb("collection", "Library"); break;
            case "decks": ShowWeb("decks", "Decks"); break;
            case "search": ShowWeb("search", "Card search"); break;
            case "trade": ShowWeb("trade", "Trade"); break;
            case "friends": ShowWeb("friends", "Friends"); break;
            case "rules": ShowWeb("rules", "Rules"); break;
        }
    }

    [RelayCommand] private void Back() => GoBack();

    public void ShowHistory() => Open(HistoryPage);
    /// <summary>The Collection page, or the Library (the same cards) while that page is switched off in Settings.</summary>
    public void ShowCollection() { if (CollectionShown) Open(CollectionPage); else ShowWeb("collection", "Library"); }
    public bool CollectionShown => Scan?.Settings.ShowCollection == true;
    internal void CollectionShownChanged() => OnPropertyChanged(nameof(CollectionShown));
    public void ShowPacks() => Open(PacksPage);
    public void ShowTokens() => Open(TokensPage);
    public void ShowPlanner(PastSession? of = null)
    {
        Open(PlannerPage);
        if (of is not null) PlannerPage?.Pick(of);
    }
    public void ShowChecks() => Open(ChecksPage);

    /// <summary>The card sorter: the same controls as its touchscreen.</summary>
    public void ShowMachine() => Open(MachinePage);

    partial void OnCurrentPageChanged(object? oldValue, object? newValue)
    {
        if (oldValue is MachineViewModel m && newValue is not MachineViewModel) m.Hide();
        // edits made in the web pages are in the cloud a moment later
        if (ReferenceEquals(oldValue, Web)) _ = Cloud.SyncAsync();
        OnPropertyChanged(nameof(WebOpen));
        OnPropertyChanged(nameof(NavKey));
        OnPropertyChanged(nameof(PageTitle));
        OnPropertyChanged(nameof(ShowBrand));
        OnPropertyChanged(nameof(NativePage));
    }

    public void ShowSettings() => Open(SettingsPage);

    public void GoBack()
    {
        if (_back.TryPop(out var page)) Enter(page);
        else GoHome();
    }

    public async Task StartAsync()
    {
        _ = KeepCheckingForAppUpdatesAsync();
        Cloud.Start();
        _ = Badges.UpdateAsync();
        if (Web.SkipSignIn) { ShowWeb("home", "Library"); return; }
        if (_updater.HasCatalog)
        {
            await LoadAndShowMainAsync();
            _ = CheckForCatalogUpdateAsync();
        }
        else
        {
            await DownloadCatalogAsync();
        }
    }

    public async Task DownloadCatalogAsync()
    {
        CurrentPage = Setup;
        Setup.Begin("Downloading the card database (about 195 MB, one time only)...");
        try
        {
            var progress = new Progress<DownloadProgress>(p => Setup.Report(p));
            await Task.Run(() => _updater.UpdateAsync(progress, beforeSwap: ReleaseCatalogAsync));
            PagesCatalog.Resume();
            UpdateAvailable = false;
            await LoadAndShowMainAsync();
        }
        catch (Exception ex)
        {
            Log.Error("Catalog download", ex);
            Setup.Fail("Couldn't download the card database. Check your internet connection and try again.\n\n" + ex.Message);
        }
        finally { PagesCatalog.Resume(); }
    }

    /// <summary>Close the catalog files so the updater can replace them (the main page is reloaded afterwards).</summary>
    private Task ReleaseCatalogAsync()
    {
        var old = _recognizer;
        _recognizer = null;
        old?.Dispose();
        PagesCatalog.Pause();
        return Task.CompletedTask;
    }

    private async Task LoadAndShowMainAsync()
    {
        Setup.Begin("Loading the card database...");
        Setup.Indeterminate = true;
        try
        {
            var old = _recognizer;
            _recognizer = await Task.Run(() => { var r = Recognizer.Load(Paths); SetList.Load(r.Catalog); CardWords.Load(r.Catalog); return r; });
            old?.Dispose();
            CatalogText = $"App v{AppVersion} · Database {_recognizer.Manifest.CatalogVersion} · {_recognizer.Manifest.Cards:N0} printings";
            bool wasHome = Scan is null || CurrentPage is HomeViewModel || CurrentPage is SetupViewModel;
            Scan?.FlushSessionCards();
            Scan = new IdentifyViewModel(_recognizer, Paths) { RequestSettings = ShowSettings, RequestWeb = ShowWeb };
            Home = new HomeViewModel(this, Scan);
            SettingsPage = new SettingsViewModel(this, Scan);
            MachinePage = new MachineViewModel(this, Scan);
            HistoryPage = new HistoryViewModel(this, Scan);
            CollectionPage = new CollectionViewModel(this, Scan);
            PacksPage = new PacksViewModel(this, Scan);
            TokensPage = new TokensViewModel(this, Scan);
            PlannerPage = new PlannerViewModel(this, Scan);
            ChecksPage = new SystemsCheckViewModel(this, Scan);
            CollectionShownChanged();
            Ready = true;
            if (wasHome) GoHome(); else ShowScan();
        }
        catch (Exception ex)
        {
            Log.Error("Catalog load", ex);
            Setup.Fail("The card database on this computer looks damaged. Click Retry to download it again.\n\n" + ex.Message);
        }
    }

    private async Task CheckForCatalogUpdateAsync()
    {
        try
        {
            bool available = await _updater.IsUpdateAvailableAsync();
            Dispatcher.UIThread.Post(() => UpdateAvailable = available);
        }
        catch { /* offline is fine */ }
    }

    [RelayCommand]
    private Task UpdateCatalog() => DownloadCatalogAsync();

    /// <summary>At the start and every 3 hours: the app can stay open for days.</summary>
    private async Task KeepCheckingForAppUpdatesAsync()
    {
        while (true)
        {
            try { if (await AppUpdater.CheckAsync(AppVersion) is { } update) Dispatcher.UIThread.Post(() => OfferUpdate(update)); }
            catch { /* offline is fine */ }
            await Task.Delay(TimeSpan.FromHours(3));
        }
    }

    /// <summary>A new version is out: the button in the top right, and the banner unless "Not now" was pressed for this one.</summary>
    internal void OfferUpdate(AppUpdater.Update update, bool asked = false)
    {
        if (InstallAppUpdateCommand.IsRunning) return;
        bool same = _appUpdate?.Version == update.Version;
        SetUpdate(update);
        if (asked || (!same && Settings.SkippedUpdate != update.Version)) { Banner = ""; Banner = "offer"; }
    }

    private void SetUpdate(AppUpdater.Update? update, string? note = null)
    {
        _appUpdate = update;
        _updateNote = note;
        AppUpdateText = update is null ? null : $"Update to v{update.Version}";
        OnPropertyChanged(nameof(UpdateNote));
        OnPropertyChanged(nameof(HasAppUpdate));
    }

    private UiSettings Settings => Scan?.Settings ?? UiSettings.Load(Paths);

    /// <summary>Not now: says where the update is, and doesn't bring this version up again by itself.</summary>
    [RelayCommand]
    private void SkipUpdate()
    {
        if (_appUpdate is null) return;
        var s = Settings;
        s.SkippedUpdate = _appUpdate.Version;
        s.Save();
        Banner = "later";
    }

    [RelayCommand] private void CloseBanner() => Banner = "";
    [RelayCommand] private void ShowUpdateSettings() { Banner = ""; ShowSettings(); }

    /// <summary>Settings > App updates > Check for an update.</summary>
    [RelayCommand]
    private async Task CheckAppUpdate()
    {
        try
        {
            if (await AppUpdater.CheckAsync(AppVersion) is { } update) OfferUpdate(update, asked: true);
            else SetUpdate(null, $"The app is up to date (version {AppVersion}).");
        }
        catch { _updateNote = "Couldn't check. Is the internet on?"; OnPropertyChanged(nameof(UpdateNote)); }
    }

    [RelayCommand]
    private async Task InstallAppUpdate()
    {
        if (_appUpdate is null) return;
        try
        {
            AppUpdateText = "Downloading...";
            Banner = "busy";
            await AppUpdater.DownloadAndRunAsync(_appUpdate,
                new Progress<double>(p => AppUpdateText = $"Downloading {p * 100:0}%"));
            if (Avalonia.Application.Current?.ApplicationLifetime is Avalonia.Controls.ApplicationLifetimes.IClassicDesktopStyleApplicationLifetime d)
                d.Shutdown();
        }
        catch (Exception ex)
        {
            Log.Error("App update", ex);
            AppUpdateText = "Update failed — try again";
            Banner = "error";
        }
    }

    public void Dispose() { Scan?.FlushSessionCards(); PhoneLink.Instance.Stop(); _recognizer?.Dispose(); PagesCatalog.Dispose(); }
}
