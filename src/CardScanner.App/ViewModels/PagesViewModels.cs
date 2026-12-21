using System.Collections.ObjectModel;
using System.ComponentModel;
using CardScanner.Core;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>
/// The page the app opens on (and the logo in the top left goes back to): start or continue a session, the scan
/// page, settings, and the folders where the CSVs, logs and crops are kept.
/// </summary>
public partial class HomeViewModel : ObservableObject
{
    private readonly MainViewModel _main;
    public IdentifyViewModel Scan { get; }
    public ObservableCollection<PastSession> Recent { get; } = [];

    /// <summary>The newest cards in the collection, with their pictures.</summary>
    public ObservableCollection<CollectionRow> NewCards { get; } = [];
    [ObservableProperty] private bool _hasNewCards;
    [ObservableProperty] private string _collectionValue = "$0.00";
    [ObservableProperty] private string _collectionCount = "";

    [ObservableProperty] private string _continueText = "";
    [ObservableProperty] private bool _hasRecent;
    [ObservableProperty] private PastSession? _renaming;
    [ObservableProperty] private string _renameText = "";
    [ObservableProperty] private string _recentNote = "";
    public bool IsRenaming => Renaming is not null;
    partial void OnRenamingChanged(PastSession? value) => OnPropertyChanged(nameof(IsRenaming));

    public HomeViewModel(MainViewModel main, IdentifyViewModel scan)
    {
        _main = main;
        Scan = scan;
        Scan.PropertyChanged += OnScanChanged;
        UpdateContinue();
    }

    private void OnScanChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(IdentifyViewModel.SessionActive) or nameof(IdentifyViewModel.SessionReviewing)
            or nameof(IdentifyViewModel.SessionTitle) or nameof(IdentifyViewModel.SessionStats))
            UpdateContinue();
    }

    public bool SessionRunning => Scan.SessionActive;

    private void UpdateContinue()
    {
        OnPropertyChanged(nameof(SessionRunning));
        ContinueText = !Scan.SessionActive ? "No session running. Start one, or the phone / machine starts one with the default setup."
                     : Scan.SessionReviewing ? $"{Scan.SessionTitle} · stopped, waiting for review and Finish"
                     : $"{Scan.SessionTitle} · {Scan.SessionStats}";
    }

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        UpdateContinue();
        Recent.Clear();
        foreach (var s in PastSession.All(Scan.ExportFolder).Take(6)) Recent.Add(s);
        HasRecent = Recent.Count > 0;
        LoadCollection();
    }

    /// <summary>The value on top and the newest cards; also after a sync brought something in.</summary>
    internal void LoadCollection()
    {
        try
        {
            using var inv = new CardScanner.Core.Collection.Inventory(Scan.AppPaths.Inventory);
            var page = inv.Query(new(), "added", descending: true, limit: 14);
            CollectionValue = Numbers.Dollars(page.Value);
            CollectionCount = page.Cards == 0 ? "No cards yet. Add some from Session history." : $"{page.Cards:N0} cards · {page.Lines:N0} line{(page.Lines == 1 ? "" : "s")}";
            if (page.Items.Select(i => i.Id).SequenceEqual(NewCards.Select(r => r.Item.Id))) return;
            NewCards.Clear();
            foreach (var i in page.Items) NewCards.Add(new CollectionRow(i, () => { }, Scan.Thumbs));
            HasNewCards = NewCards.Count > 0;
        }
        catch (Exception ex) { Log.Error("Home: collection", ex); }
    }

    [RelayCommand] private void OpenHistory() => _main.ShowHistory();
    [RelayCommand] private void OpenCollection() => _main.ShowCollection();
    [RelayCommand] private void OpenChecks() => _main.ShowChecks();
    [RelayCommand] private void OpenLibrary() => _main.ShowWeb("collection", "Library");
    [RelayCommand] private void OpenDecks() => _main.ShowWeb("decks", "Decks");
    [RelayCommand] private void OpenSearch() => _main.ShowWeb("search", "Card search");
    [RelayCommand] private void OpenTrades() => _main.ShowWeb("trade", "Trade");
    [RelayCommand] private void OpenRules() => _main.ShowWeb("rules", "Rules");

    [RelayCommand]
    private void StartSession()
    {
        _main.ShowScan();
        if (!Scan.SessionActive) Scan.OpenSessionSetupCommand.Execute(null);
    }

    [RelayCommand] private void ContinueSession() => _main.ShowScan();
    [RelayCommand] private void OpenScanPage() => _main.ShowScan();
    [RelayCommand] private void OpenSettings() => _main.ShowSettings();

    [RelayCommand] private void OpenSessionsFolder() => OpenFolder(Scan.ExportFolder);
    [RelayCommand] private void OpenDataFolder() => OpenFolder(Scan.AppPaths.Root);
    [RelayCommand] private void OpenExportsFolder() => OpenFolder(Scan.AppPaths.ExportsDir);
    [RelayCommand] private void OpenLogsFolder() => OpenFolder(Scan.AppPaths.LogsDir);
    [RelayCommand] private void OpenPhonePhotosFolder() => OpenFolder(Scan.AppPaths.PhonePhotosDir);
    public string DataFolderText => Scan.AppPaths.Root;
    [RelayCommand] private void OpenRecent(PastSession? s) { if (s is not null) OpenFolder(s.Folder); }
    [RelayCommand] private void OpenMachine() => _main.ShowMachine();

    // ---- rename / delete a past session (the same as on the machine's screen)
    [RelayCommand]
    private void StartRename(PastSession? s)
    {
        if (s is null) return;
        Renaming = s;
        RenameText = s.Name;
    }

    [RelayCommand] private void CancelRename() => Renaming = null;

    [RelayCommand]
    private void SaveRename()
    {
        if (Renaming is not { } s) return;
        Renaming = null;
        RecentNote = s.Rename(RenameText, Scan);
        Refresh();
    }

    /// <summary>The session's folder goes to the Recycle Bin (so it can be put back).</summary>
    [RelayCommand]
    private void DeleteRecent(PastSession? s)
    {
        if (s is null) return;
        RecentNote = s.Delete(Scan);
        Refresh();
    }

    internal static void OpenFolder(string dir)
    {
        try
        {
            Directory.CreateDirectory(dir);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
        }
        catch (Exception ex) { Log.Error("Open folder", ex); }
    }
}

/// <summary>Every setting in one place: look, the compare view, finish, phone link, and the default bin setup.</summary>
public partial class SettingsViewModel : ObservableObject
{
    private readonly MainViewModel _main;
    public IdentifyViewModel Scan { get; }
    public CloudLink Cloud => _main.Cloud;

    public static readonly string[] ThemeList = ["Dark", "Light", "System"];
    public static readonly string[] LayoutList = ["Panel on the left", "Panel on the right", "Tags on top"];

    [ObservableProperty] private string _binsSavedText = "";

    /// <summary>A format Finish writes (the same list as the machine's Settings → Export formats).</summary>
    public sealed partial class FormatPick : ObservableObject
    {
        private readonly Action _changed;
        public CsvExport.Format Format { get; }
        [ObservableProperty] private bool _isOn;
        public FormatPick(CsvExport.Format f, bool on, Action changed) { Format = f; _isOn = on; _changed = changed; }
        partial void OnIsOnChanged(bool value) => _changed();
    }
    public ObservableCollection<FormatPick> Formats { get; } = [];

    public SettingsViewModel(MainViewModel main, IdentifyViewModel scan)
    {
        _main = main;
        Scan = scan;
        Scan.BinEditor.Changed += () => { if (_shown) BinsSavedText = "Not saved yet: press Save as default."; };
    }
    private bool _shown;

    public void Refresh()
    {
        Formats.Clear();
        foreach (var f in CsvExport.Formats)
            Formats.Add(new FormatPick(f, Scan.Settings.ExportFormats.Contains(f.Key), SaveFormats));
        MessageKinds.Clear();
        foreach (var (key, text) in Kinds) MessageKinds.Add(new KindPick(key, text, Scan.Settings.NotifyKinds.Contains(key), SaveKinds));
        MessageNote = ListNote = NewPassword = "";
        RefreshLists();
        _shown = false;
        Scan.LoadSetupDefaults();
        BinsSavedText = "";
        _shown = true;
        OnPropertyChanged(nameof(Theme));
        OnPropertyChanged(nameof(LayoutChoice));
    }

    public string Theme
    {
        get => Scan.Settings.Theme;
        set
        {
            if (value is null || value == Scan.Settings.Theme) return;
            Scan.Settings.Theme = value;
            Scan.Settings.Save();
            UiSettings.ApplyTheme(value);
            OnPropertyChanged();
        }
    }

    public string LayoutChoice
    {
        get => LayoutList[Scan.Layout switch { CompareLayout.Right => 1, CompareLayout.Top => 2, _ => 0 }];
        set
        {
            if (value is null) return;
            Scan.Layout = Array.IndexOf(LayoutList, value) switch { 1 => CompareLayout.Right, 2 => CompareLayout.Top, _ => CompareLayout.Left };
            OnPropertyChanged();
        }
    }

    private void SaveFormats()
    {
        var on = Formats.Where(f => f.IsOn).Select(f => f.Format.Key).ToList();
        if (on.Count == 0) return;                      // at least one: the last tick can't be taken off
        Scan.Settings.ExportFormats = on;
        Scan.Settings.Save();
    }

    [RelayCommand]
    private void SaveBins()
    {
        Scan.SaveSetupDefaults();
        BinsSavedText = $"✓ Saved {DateTime.Now:h:mm tt}. New sessions (and the phone / machine) use this setup.";
    }

    [RelayCommand] private void Back() { _shown = false; _main.GoBack(); }

    public string DataFolderText => Scan.AppPaths.Root;
    [RelayCommand] private void OpenDataFolder() => HomeViewModel.OpenFolder(Scan.AppPaths.Root);

    // ---- alerts ----
    /// <summary>An event that can also send a message.</summary>
    public sealed partial class KindPick(string key, string text, bool on, Action changed) : ObservableObject
    {
        public string Key { get; } = key;
        public string Text { get; } = text;
        [ObservableProperty] private bool _isOn = on;
        partial void OnIsOnChanged(bool value) => changed();
    }
    public ObservableCollection<KindPick> MessageKinds { get; } = [];
    private static readonly (string Key, string Text)[] Kinds =
        [("valuable", "A valuable card was scanned"), ("watch", "A watch-list card was scanned"), ("lot", "A lot is complete"), ("done", "A session was finished")];
    [ObservableProperty] private string _messageNote = "";
    [ObservableProperty] private string _newPassword = "";
    public string PasswordHint => Scan.Settings.SmtpPasswordLocked.Length > 0 ? "password saved (type to change)" : "app password";

    private void Save<T>(T now, T value, Action<T> set, [System.Runtime.CompilerServices.CallerMemberName] string name = "")
    {
        if (value is null || EqualityComparer<T>.Default.Equals(now, value)) return;
        set(value);
        Scan.Settings.Save();
        OnPropertyChanged(name);
    }
    public bool AlertSound { get => Scan.Settings.AlertSound; set => Save(AlertSound, value, v => Scan.Settings.AlertSound = v); }
    public string Ntfy { get => Scan.Settings.NotifyNtfy; set => Save(Ntfy, value, v => Scan.Settings.NotifyNtfy = v); }
    public string Email { get => Scan.Settings.NotifyEmail; set => Save(Email, value, v => Scan.Settings.NotifyEmail = v); }
    public string SmtpHost { get => Scan.Settings.SmtpHost; set => Save(SmtpHost, value, v => Scan.Settings.SmtpHost = v); }
    public string SmtpUser { get => Scan.Settings.SmtpUser; set => Save(SmtpUser, value, v => Scan.Settings.SmtpUser = v); }
    public string SmtpPort
    {
        get => Scan.Settings.SmtpPort.ToString();
        set { if (int.TryParse(value, out var p) && p is > 0 and < 65536) Save(Scan.Settings.SmtpPort, p, v => Scan.Settings.SmtpPort = v); }
    }

    private void SaveKinds()
    {
        Scan.Settings.NotifyKinds = [.. MessageKinds.Where(k => k.IsOn).Select(k => k.Key)];
        Scan.Settings.Save();
    }

    [RelayCommand]
    private void MailPreset(string host)
    {
        SmtpHost = host;
        SmtpPort = "587";
        MessageNote = host + " filled in. Now your email, user name and app password.";
    }

    [RelayCommand]
    private void SavePassword()
    {
        try
        {
            Scan.Settings.SmtpPasswordLocked = Secret.Protect(NewPassword);
            Scan.Settings.Save();
            MessageNote = NewPassword.Length > 0 ? "Password saved, locked to your Windows account." : "Password removed.";
            NewPassword = "";
            OnPropertyChanged(nameof(PasswordHint));
        }
        catch (Exception ex) { Log.Error("Save email password", ex); MessageNote = "Couldn't save the password: " + ex.Message; }
    }

    [RelayCommand]
    private async Task TestMessage(string channel)
    {
        MessageNote = "Sending a test message…";
        var m = Scan.Settings.Messages();
        const string title = "Card sorter test", body = "Test message from the Schmidt TCG app on your PC. Alerts will look like this.";
        var problem = channel == "email" ? await CardScanner.Core.Alerts.Messenger.SendEmailAsync(m, title, body)
                                         : await CardScanner.Core.Alerts.Messenger.SendNtfyAsync(m, title, body);
        MessageNote = problem is null ? "✓ Test message sent." : "⚠ " + problem;
    }
    [RelayCommand] private void TestSound() => Notices.Show(Scan.Settings, "valuable", "Black Lotus is worth $20,000.00 (just a test, sorry)");

    // ---- collection defaults ----
    public string DefaultStore { get => Scan.Settings.DefaultStore; set => Save(DefaultStore, value, v => Scan.Settings.DefaultStore = v); }
    public string DefaultLocation { get => Scan.Settings.DefaultLocation; set => Save(DefaultLocation, value, v => Scan.Settings.DefaultLocation = v); }

    // ---- saved card lists ----
    public sealed record SavedList(string Name, string Summary);
    public ObservableCollection<SavedList> CardLists { get; } = [];
    [ObservableProperty] private string _listName = "";
    [ObservableProperty] private string _listText = "";
    [ObservableProperty] private string _listNote = "";

    private void RefreshLists()
    {
        CardLists.Clear();
        foreach (var (name, text) in Scan.Settings.CardLists.OrderBy(x => x.Key, StringComparer.OrdinalIgnoreCase))
        {
            int n = CardScanner.Core.Sorting.DeckList.Parse(text).Count;
            CardLists.Add(new SavedList(name, $"{n} card{(n == 1 ? "" : "s")}"));
        }
        Scan.BinEditor.RefreshCardLists();
    }

    [RelayCommand]
    private void SaveList()
    {
        var name = ListName.Trim();
        if (name.Length == 0) { ListNote = "Give the list a name."; return; }
        Scan.Settings.CardLists[name] = ListText.Trim();
        Scan.Settings.Save();
        ListName = ListText = "";
        ListNote = $"✓ Saved “{name}”.";
        RefreshLists();
    }

    [RelayCommand]
    private void EditList(SavedList l)
    {
        ListName = l.Name;
        ListText = Scan.Settings.CardLists.GetValueOrDefault(l.Name, "");
        ListNote = "";
    }

    [RelayCommand]
    private void DeleteList(SavedList l)
    {
        ListName = l.Name;                                   // the text stays in the boxes, so a slip can be saved again
        ListText = Scan.Settings.CardLists.GetValueOrDefault(l.Name, "");
        Scan.Settings.CardLists.Remove(l.Name);
        Scan.Settings.Save();
        ListNote = $"Deleted “{l.Name}”. (Save list puts it back.)";
        RefreshLists();
    }
}
