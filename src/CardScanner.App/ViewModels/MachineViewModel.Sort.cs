using System.Text.Json;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>
/// Setting up and running a sort from the Card sorter page: mode, bins, run options, set lock, start, and the machine's own
/// screens (review, token pairs, a session, scan for a friend) shown inside the app.
/// The bins are the ones in Settings: what's changed here is saved there by itself, machine on or off.
/// </summary>
public partial class MachineViewModel
{
    // ---- the setup
    [ObservableProperty] private string _newName = "";
    private string _mode = "Catalog";
    public string Mode
    {
        get => _mode;
        set
        {
            if (_mode == value) return;
            _mode = value;
            if (value != "Tokens" && Scan.SetupCatalog != (value == "Catalog")) { Scan.SetupCatalog = value == "Catalog"; _dirty = true; }
            foreach (var p in new[] { nameof(Mode), nameof(IsCatalog), nameof(IsSort), nameof(IsTokens), nameof(ModeText) }) OnPropertyChanged(p);
            ShowSetLock();
        }
    }
    public bool IsCatalog { get => Mode == "Catalog"; set { if (value) Mode = "Catalog"; } }
    public bool IsSort { get => Mode == "Sort"; set { if (value) Mode = "Sort"; } }
    public bool IsTokens { get => Mode == "Tokens"; set { if (value) Mode = "Tokens"; } }
    public string ModeText => Mode switch
    {
        "Sort" => "Cards go to their bins; no CSV is written.",
        "Tokens" => "Scan the stack, flip the whole stack over, and scan it again. The two sides are paired by scan order. Every token goes to bin 1, so there are no bins to set up.",
        _ => "Every card is identified, sorted into its bin, and written to the CSVs.",
    };

    /// <summary>The set lock of the chosen mode. The machine keeps the last one used; one typed here waits in this PC's settings until the start.</summary>
    [ObservableProperty] private string _setLock = "";
    private readonly Dictionary<string, string> _machineLocks = [];
    private bool _loadingLock;
    partial void OnSetLockChanged(string value)
    {
        if (_loadingLock) return;
        Scan.Settings.SorterSetLocks[Mode] = value ?? "";
        _dirty = true;
    }
    private void ShowSetLock()
    {
        _loadingLock = true;
        SetLock = Scan.Settings.SorterSetLocks.GetValueOrDefault(Mode) ?? _machineLocks.GetValueOrDefault(Mode) ?? "";
        _loadingLock = false;
    }

    private int _machineBins;
    public string BinsNote => _machineBins > 0 && Mode != "Tokens" && Scan.BinEditor.BinsInUse != _machineBins
        ? $"The sorter is set to {_machineBins} bins and this setup uses {Scan.BinEditor.BinsInUse}. It will be fitted to {_machineBins} when you start." : "";

    /// <summary>What the machine remembers: its set locks and how many bins it has.</summary>
    private async Task LoadSetupOptionsAsync()
    {
        if (await GetAsync("setup-options") is not { } o) return;
        _machineBins = I(o, "binsInUse");
        _machineLocks.Clear();
        if (O(o, "setLocks") is { ValueKind: JsonValueKind.Object } locks)
            foreach (var l in locks.EnumerateObject())
                if (l.Value.ValueKind == JsonValueKind.Array) _machineLocks[l.Name] = string.Join(", ", l.Value.EnumerateArray().Select(x => x.GetString()));
        if (!Scan.Settings.SorterSetLocks.ContainsKey(Mode)) ShowSetLock();
        OnPropertyChanged(nameof(BinsNote));
    }

    private bool _dirty;
    private void SetupChanged()
    {
        _dirty = true;
        OnPropertyChanged(nameof(BinsNote));
    }

    private void OpenSetup()
    {
        SaveSetup();                                        // (the page asked for again while it's open)
        Scan.LoadSetupDefaults();
        if (Mode != "Tokens") Mode = Scan.SetupCatalog ? "Catalog" : "Sort";
        ShowSetLock();
        _dirty = false;
        Scan.BinEditor.Changed -= SetupChanged;
        Scan.BinEditor.Changed += SetupChanged;
        OnPropertyChanged(nameof(BinsNote));
    }

    private void CloseSetup()
    {
        Scan.BinEditor.Changed -= SetupChanged;
        SaveSetup();
    }

    /// <summary>Changes are saved by themselves, as the default setup in Settings.</summary>
    private void SaveSetup()
    {
        if (!_dirty) return;
        _dirty = false;
        Scan.SaveSetupDefaults();
    }

    // ---- starting
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(StartEnabled))] private bool _starting;
    [ObservableProperty] private string _startNote = "";
    public bool ShowSetup => !IsRunning;
    public bool StartEnabled => CanStart && !Starting;
    /// <summary>Why Start is off.</summary>
    public string StartBlock => !Online ? "The sorter isn't connected. You can set everything up now and start once it's on."
        : IsEStop ? "Reset the emergency stop first."
        : IsStopped ? "Finish the last session first, or pick Finish later above to keep it for another time." : "";

    private void StartChanged()
    {
        OnPropertyChanged(nameof(CanStart));
        OnPropertyChanged(nameof(StartEnabled));
        OnPropertyChanged(nameof(StartBlock));
        OnPropertyChanged(nameof(ShowSetup));
    }

    [RelayCommand]
    private async Task StartSort()
    {
        if (!StartEnabled) return;
        Starting = true;
        StartNote = "";
        try
        {
            SaveSetup();
            var bins = Scan.Settings.Bins;
            if (Mode != "Tokens" && bins.UsesDecks())
            {
                // decks edited in the Decks page or on the phone a moment ago
                await Task.WhenAny(_main.Cloud.SyncAsync(), Task.Delay(TimeSpan.FromSeconds(5)));
                bins = Scan.WithDecks(bins);
            }
            string mode = Mode;
            if (await SendAsync("session/start", new { name = NewName.Trim(), mode, setup = mode == "Tokens" ? null : bins, sets = SetLock }))
            {
                _machineLocks[mode] = SetLock;
                if (Scan.Settings.SorterSetLocks.Remove(mode)) Scan.Settings.Save();
                NewName = "";
            }
        }
        finally { Starting = false; }
    }

    /// <summary>A start-like call: what goes wrong is shown next to the buttons too.</summary>
    private async Task<bool> SendAsync(string path, object body)
    {
        StartNote = "";
        var r = await PostAsync(path, body);
        bool ok = r is { } e && B(e, "ok");
        if (!ok) StartNote = r is { } x && S(x, "error") is { Length: > 0 } why ? "⚠ " + why : "⚠ The sorter didn't answer.";
        await LoadSessionsAsync();
        return ok;
    }

    // ---- the run
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(CanScanMore))] [NotifyPropertyChangedFor(nameof(CanFlip))] private int _tokenPass;
    /// <summary>A stopped token run: pass 1 is flipped over for pass 2, pass 2 can only be carried on.</summary>
    public bool CanFlip => IsStopped && TokenPass == 1;
    public bool CanScanMore => IsStopped && !CanFlip;
    public bool ShowPairs => IsStopped && TokenPass > 0;
    public bool ShowReview => IsStopped && TokenPass == 0;

    [RelayCommand] private Task EmptyBin(MachineBin bin) => PostAsync("bins/empty", new { bin = bin.Bin });
    [RelayCommand] private Task Flip() => SendAsync("session/pass2", new { id = _sessionId });
    [RelayCommand] private Task ScanMore() => SendAsync("session/start", new { keepGoing = _sessionId });
    [RelayCommand] private Task KeepScanning(MachineSession s) => SendAsync("session/start", new { keepGoing = s.Id });
    [RelayCommand]
    private async Task FinishLater()
    {
        await PostAsync("session/close");
        await LoadSessionsAsync();
    }

    // ---- the machine's own screens, inside the app
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(PageOpen))] private string _pageRoute = "";
    [ObservableProperty] private string _pageTitle = "";
    [ObservableProperty] private string _pageProblem = "";
    public bool PageOpen => PageRoute.Length > 0;
    public string PageAddress => $"{WebAddress}/?win={DateTime.Now.Ticks}#{PageRoute}";

    private void OpenPage(string route, string title)
    {
        PageProblem = "";
        PageTitle = title;
        PageRoute = route;
    }

    [RelayCommand] private void ReviewNow() => OpenPage("review/" + Uri.EscapeDataString(_sessionId), $"Review: {SessionName}");
    [RelayCommand] private void PairTokens() => OpenPage("tokens/" + Uri.EscapeDataString(_sessionId), $"Token pairs: {SessionName}");
    [RelayCommand] private void ReviewSession(MachineSession s) => OpenPage("review/" + Uri.EscapeDataString(s.Id), $"Review: {s.Name}");
    [RelayCommand] private void OpenSession(MachineSession s) => OpenPage("session/" + Uri.EscapeDataString(s.Id), s.Name);
    [RelayCommand] private void ForFriend() => OpenPage("start", "Scan for a friend");
    [RelayCommand] private void PageInBrowser() => OpenUrl($"{WebAddress}/#{PageRoute}");

    [RelayCommand]
    private async Task ClosePage()
    {
        PageRoute = "";
        await LoadSessionsAsync();
        await PollAsync();
    }
}
