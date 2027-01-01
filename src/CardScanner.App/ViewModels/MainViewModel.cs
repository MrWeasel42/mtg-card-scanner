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
    /// <summary>What Settings > App updates says.</summary>
    public string UpdateNote => _updateNote ?? (_appUpdate is { } u ? $"Version {u.Version} is ready (you have {AppVersion}). Click the green button in the top right." : $"This is version {AppVersion}.");
    private string? _updateNote;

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
    /// <summary>Added cards that were on the wishlist: what came off, and a button to the list of the ones in another printing. It stays until it's
    /// answered or closed; closed, the questions are still on the wishlist page.</summary>
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(WishSaid))] private string _wishText = "";
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(WishClose))] private bool _wishAsks;
    public string WishClose => WishAsks ? "Later" : "OK";
    public bool WishSaid => WishText.Length > 0;
    private int _wishTaken, _wishToAsk;

    internal void SayWished(int taken, int asks)
    {
        _wishTaken += taken;
        _wishToAsk += asks;
        static string Cards(int n) => n == 1 ? "1 card" : $"{n:N0} cards";
        WishAsks = _wishToAsk > 0;
        WishText = string.Join(" ", new[]
        {
            _wishTaken > 0 ? $"Took {Cards(_wishTaken)} you added off your wishlist." : "",
            _wishToAsk > 0 ? $"{Cards(_wishToAsk)} you added {(_wishToAsk == 1 ? "is" : "are")} on your wishlist in another printing." : "",
        }.Where(t => t.Length > 0));
    }

    [RelayCommand] private void CloseWish() { _wishTaken = _wishToAsk = 0; WishText = ""; }
    [RelayCommand] private void OpenWish() { CloseWish(); ShowWeb("wishcheck", "Other printings"); }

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
        Cloud.WishChecked += SayWished;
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
        WebAppViewModel w => w.Route is "collection" or "opened" or "wishcheck" ? "library" : w.Route.StartsWith("fromscan/") ? "decks" : w.Route.StartsWith("badge") ? "home" : w.Route, _ => "home",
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
    /// <summary>A past session's cards, back on the Scan page. Null when it worked, else what to tell the user.</summary>
    internal async Task<string?> OpenSession(PastSession s)
    {
        if (Scan is null) return null;
        var said = await Scan.ReopenAsync(s);
        if (said is null) ShowScan();
        return said;
    }
    /// <summary>The same, and the next cards join it.</summary>
    internal async Task<string?> GoOnWith(PastSession s)
    {
        if (Scan is null) return null;
        var said = await Scan.GoOnAsync(s);
        if (said is null || Scan.IsOpenSession(s.Folder)) ShowScan();
        return said;
    }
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
        if (newValue is IdentifyViewModel or TokensViewModel or MachineViewModel) _ = Scan?.GetReadyAsync();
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
            Scan = new IdentifyViewModel(_recognizer, Paths) { LoadingFailed = ReaderFailed, RequestSettings = ShowSettings, RequestHistory = ShowHistory, RequestWeb = ShowWeb };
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
            _ = KeepPicturesCleanAsync();
            Ready = true;
            if (wasHome) GoHome(); else ShowScan();
        }
        catch (Exception ex)
        {
            Log.Error("Catalog load", ex);
            Setup.Fail("The card database on this computer looks damaged. Click Retry to download it again.\n\n" + ex.Message);
        }
    }

    private bool _cleaning;
    /// <summary>A few minutes after the start, and once a day while the app stays open.</summary>
    private async Task KeepPicturesCleanAsync()
    {
        if (_cleaning) return;
        _cleaning = true;
        for (var wait = TimeSpan.FromMinutes(3); ; wait = TimeSpan.FromDays(1))
        {
            await Task.Delay(wait);
            try
            {
                if (Scan is not { Settings.CleanPictures: true } scan) continue;
                await Task.Run(() => PictureCleanup.Run(Paths, scan.IsOpenSession, DateTime.Now));
            }
            catch (Exception ex) { Log.Error("Picture cleanup", ex); }
        }
    }

    /// <summary>What reads the cards didn't load (it's only loaded once it's needed).</summary>
    private void ReaderFailed(Exception ex)
    {
        CurrentPage = Setup;
        Setup.Fail("The card database on this computer looks damaged. Click Retry to download it again.\n\n" + ex.Message);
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
            try { if (await AppUpdater.CheckAsync(AppVersion) is { } update) Dispatcher.UIThread.Post(() => SetUpdate(update)); }
            catch { /* offline is fine */ }
            await Task.Delay(TimeSpan.FromHours(3));
        }
    }

    /// <summary>A new version is out: the button in the top right offers it, and nothing else does (Eric's pick).</summary>
    internal void SetUpdate(AppUpdater.Update? update, string? note = null)
    {
        if (InstallAppUpdateCommand.IsRunning) return;
        _appUpdate = update;
        _updateNote = note;
        AppUpdateText = update is null ? null : $"Update to v{update.Version}";
        OnPropertyChanged(nameof(UpdateNote));
    }

    /// <summary>Settings > App updates > Check for an update.</summary>
    [RelayCommand]
    private async Task CheckAppUpdate()
    {
        try
        {
            if (await AppUpdater.CheckAsync(AppVersion) is { } update) SetUpdate(update);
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
            await AppUpdater.DownloadAndRunAsync(_appUpdate,
                new Progress<double>(p => AppUpdateText = $"Downloading {p * 100:0}%"));
            if (Avalonia.Application.Current?.ApplicationLifetime is Avalonia.Controls.ApplicationLifetimes.IClassicDesktopStyleApplicationLifetime d)
                d.Shutdown();
        }
        catch (Exception ex)
        {
            Log.Error("App update", ex);
            AppUpdateText = "Update failed — try again";
        }
    }

    public void Dispose() { Scan?.FlushSessionCards(); PhoneLink.Instance.Stop(); _recognizer?.Dispose(); PagesCatalog.Dispose(); }
}
