using System.Collections.ObjectModel;
using System.Globalization;
using System.Text;
using System.Text.Json;
using CardScanner.Core;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>What gets saved for a scan session (data folder\Sessions\&lt;date&gt; &lt;name&gt;\session.json).</summary>
public sealed class SessionRecord
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public bool Catalog { get; set; } = true;
    public DateTime Started { get; set; }
    public DateTime? Ended { get; set; }
    public BinSetup Bins { get; set; } = new();
    public int Cards { get; set; }
    public int Flagged { get; set; }
    public int NoCardPhotos { get; set; }
    public Dictionary<int, int> BinCounts { get; set; } = [];
    /// <summary>Bins emptied by hand: bin → how many session cards there were then. Lot sizes count from there.</summary>
    public Dictionary<int, int> Emptied { get; set; } = [];
    public string? ManaBoxCsv { get; set; }
    public string? MoxfieldCsv { get; set; }
    public List<string> Exports { get; set; } = [];
    /// <summary>Set lock: only these sets were considered (empty = the whole catalog).</summary>
    public List<string> SetLock { get; set; } = [];
    /// <summary>Scanned for a friend: the cards go to their account, never into this collection.</summary>
    public FriendRecord? Friend { get; set; }
    /// <summary>Started from the phone's camera: no sorter, so no bins either.</summary>
    public bool Phone { get; set; }
    /// <summary>Made of these sessions (their folders' names); they are out of the lists while this one is there.</summary>
    public List<string> CombinedFrom { get; set; } = [];
    /// <summary>Cards the phone scanned that aren't on the list: the same one twice in a row, not asked for.</summary>
    public List<LeftOutCard> LeftOut { get; set; } = [];
}

/// <summary>One bin's tile in the session panel.</summary>
public sealed partial class BinTile : ObservableObject
{
    public int Bin { get; init; }
    [ObservableProperty] private string _label = "";
    [ObservableProperty] private int _count;
    [ObservableProperty] private bool _isFlaggedBin;
    [ObservableProperty] private bool _isOff;
    /// <summary>Cards in the bin since it was last emptied, and its lot size ("12 / 20"); blank without a lot size.</summary>
    [ObservableProperty] private string _lotText = "";
}

/// <summary>
/// Scan sessions. A session has a name, a mode (Catalog: identify, sort and export a CSV; Sort: bins only) and
/// bin rules. Every card scanned while it runs gets a bin (shown on the card, in the log, and sent to the phone or
/// the machine). The session only ends when you press Stop: then the flagged cards are reviewed and Finish writes
/// the CSVs. The phone app and the machine's Pi join whatever session is running, or start one with the last setup.
/// </summary>
public partial class IdentifyViewModel
{
    // ---- state ----
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(ShowStartSession), nameof(SessionRunning))] private bool _sessionActive;
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(ShowStartSession), nameof(SessionRunning))] private bool _sessionReviewing;
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(PauseLabel))] private bool _sessionPaused;
    /// <summary>Bins are shown for this session (not when it only holds the phone's scans).</summary>
    [ObservableProperty] private bool _sessionHasBins = true;
    [ObservableProperty] private string _sessionTitle = "";
    [ObservableProperty] private string _sessionStats = "";
    [ObservableProperty] private string _flaggedLabel = "";
    [ObservableProperty] private string _reviewBanner = "";
    [ObservableProperty] private string _exportText = "";
    public ObservableCollection<BinTile> BinTiles { get; } = [];
    public bool ShowStartSession => !SessionActive;
    public bool SessionRunning => SessionActive && !SessionReviewing;
    public string PauseLabel => SessionPaused ? "▶ Resume" : "⏸ Pause";

    private SessionRecord? _session;
    private string _sessionDir = "";
    private readonly List<ResultItemViewModel> _sessionItems = [];
    private readonly Dictionary<string, (ResultItemViewModel Item, string File)> _phoneItems = [];
    private bool _stopRequested;
    private string? _lastCardId;

    // ---- start panel ----
    [ObservableProperty] private bool _setupOpen;
    [ObservableProperty] private string _setupName = "";
    [ObservableProperty] private bool _setupCatalog = true;
    /// <summary>Optional set lock for the session: "HOB, HOC".</summary>
    [ObservableProperty] private string _setupSetLock = "";
    [ObservableProperty] private string _setupSetLockInfo = "";
    partial void OnSetupSetLockChanged(string value)
    {
        if (_recognizer is null) { SetupSetLockInfo = ""; return; }   // (page tests run without a catalog)
        var (known, unknown) = _recognizer.CheckSets(SplitSets(value));
        SetupSetLockInfo = known.Count == 0 && unknown.Count == 0 ? "Off: every set is considered."
            : string.Join(" · ", known.Select(k => $"{k.ToUpperInvariant()} ({_recognizer.PrintingsInSet(k)} printings)"))
              + (unknown.Count > 0 ? $"  ⚠ not a set code: {string.Join(", ", unknown.Select(u => u.ToUpperInvariant()))}" : "");
    }
    private static IEnumerable<string> SplitSets(string text) =>
        text.Split([',', ' ', ';', '/', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    /// <summary>The bins, as a clickable picture of the machine (Start panel and Settings).</summary>
    public BinEditorViewModel BinEditor { get; } = new();

    private BinSetup SetupToBins() => BinEditor.ToSetup();
    private void BinsToSetup(BinSetup b) => BinEditor.Load(WithDecks(b));

    private bool _setupOneTime;

    [RelayCommand]
    private void OpenSessionSetup()
    {
        if (TokenPhoto is not null) { ExportText = "A token session is open: save or close it on the Tokens page first."; return; }
        _setupOneTime = false;
        SetupName = $"Scan {DateTime.Now:MMM d, h:mm tt}";
        SetupSetLock = "";
        OnSetupSetLockChanged("");
        SetupCatalog = _settings.CatalogMode;
        ForgetFriend();
        LoadBinders();
        BinsToSetup(_settings.Bins);
        SetupOpen = true;
    }

    /// <summary>History's "Run again": the start panel, filled in with a past session's settings.</summary>
    /// <param name="oneTime">these bins don't become the next session's default (a pass of the sort planner)</param>
    internal void OpenSessionSetup(SessionRecord like, bool oneTime = false)
    {
        OpenSessionSetup();
        _setupOneTime = oneTime;
        SetupName = like.Name;
        SetupCatalog = like.Catalog;
        SetupSetLock = string.Join(", ", like.SetLock.Select(x => x.ToUpperInvariant()));
        BinsToSetup(like.Bins);
    }

    [RelayCommand]
    private void CancelSessionSetup()
    {
        SetupOpen = false;
        FriendCancel();
    }

    [RelayCommand]
    private void StartSessionFromSetup()
    {
        var bins = SetupToBins();
        var friend = TakeFriend();
        if (friend is null && !_setupOneTime)         // a friend's bins and a planned pass aren't your next default
        {
            _settings.Bins = bins.Clone();
            _settings.CatalogMode = SetupCatalog;
            _settings.Save();
        }
        SetupOpen = false;
        var lockSets = _recognizer is null ? [] : _recognizer.CheckSets(SplitSets(SetupSetLock)).Known;
        BeginSession(string.IsNullOrWhiteSpace(SetupName) ? $"Scan {DateTime.Now:MMM d, h:mm tt}" : SetupName.Trim(), SetupCatalog || friend is not null, bins, lockSets, friend);
    }

    /// <summary>Starts a session (from the start panel, or from the phone / machine with the last setup).</summary>
    private void BeginSession(string name, bool catalog, BinSetup bins, List<string>? setLock = null, FriendRecord? friend = null)
    {
        bins = WithDecks(bins);
        FlushSessionCards();                     // the last session's late review answers
        var left = LeaveList();
        if (_recognizer is not null) _recognizer.SetLock = setLock is { Count: > 0 } ? new HashSet<string>(setLock) : null;
        _session = new SessionRecord
        {
            Id = DateTime.Now.ToString("yyyyMMdd_HHmmss"), Name = name, Catalog = catalog, Started = DateTime.Now, Bins = bins,
            SetLock = setLock ?? [], Friend = friend,
        };
        var safe = string.Concat(name.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c)).Trim();
        _sessionDir = Path.Combine(ExportRoot, $"{DateTime.Now:yyyy-MM-dd HHmm} {safe}");
        for (int n = 2; Directory.Exists(_sessionDir); n++)          // a second one in the same minute gets its own folder
            _sessionDir = Path.Combine(ExportRoot, $"{DateTime.Now:yyyy-MM-dd HHmm} {safe} ({n})");
        try { Directory.CreateDirectory(_sessionDir); } catch (Exception ex) { Log.Error("Session folder", ex); }
        _sessionItems.Clear();
        _phoneItems.Clear();
        _stopRequested = false;
        _reopened = false;
        _goneOn = null;
        _lastCardId = null;
        _lastItem = null;
        ApplyFilter();
        ShowLeftOut();
        ShowBinTiles(bins);
        SessionPaused = false;
        SessionReviewing = false;
        SessionActive = true;
        SessionHasBins = true;
        ExportText = left;
        SaveSession();
        UpdateSessionText();
    }

    private void ShowBinTiles(BinSetup bins)
    {
        BinTiles.Clear();
        var labels = BinSorter.BinLabels(bins);
        for (int b = 1; b <= BinSetup.MaxBins; b++)
            BinTiles.Add(new BinTile { Bin = b, Label = labels[b - 1], IsFlaggedBin = b == bins.FlaggedBin, IsOff = b > bins.BinsInUse });
    }

    /// <summary>The phone's camera is not the sorter: its session has no bins, whatever the bin setup says.</summary>
    private void BeginPhoneSession()
    {
        BeginSession($"Phone scan {DateTime.Now:MMM d, h:mm tt}", catalog: true, new BinSetup { ScanOnly = true });
        _session!.Phone = true;
        SessionHasBins = false;
        BinTiles.Clear();
        SaveSession();
        UpdateSessionText();
    }

    /// <summary>The sorter's own computer uses the same requests; its cards do drop into bins (machine/sorter/pc.py).</summary>
    private static bool FromSorter(PhoneLink.Request req) =>
        req.Headers.FirstOrDefault(h => h.Key.Equals("User-Agent", StringComparison.OrdinalIgnoreCase)).Value?.StartsWith("Python") == true;

    /// <summary>Joins or starts a session for whoever asked.</summary>
    private void BeginAsked(PhoneLink.Request req)
    {
        if (FromSorter(req)) BeginSession($"Phone scan {DateTime.Now:MMM d, h:mm tt}", _settings.CatalogMode, _settings.Bins);
        else BeginPhoneSession();
    }

    // ---- used by the Home and Settings pages ----
    internal UiSettings Settings => _settings;
    internal CardScanner.Core.Catalog.CardCatalog Catalog => TestCatalog ?? _recognizer.Catalog;
    /// <summary>Page tests have no recognizer.</summary>
    internal CardScanner.Core.Catalog.CardCatalog? TestCatalog { get; set; }
    internal ThumbnailCache Thumbs => _thumbs;
    internal AppPaths AppPaths => _paths;
    /// <summary>Set by the main window: the ⚙ button on this page opens the Settings page.</summary>
    public Action? RequestSettings { get; set; }
    [RelayCommand] private void OpenSettings() => RequestSettings?.Invoke();

    /// <summary>Fills the bin-setup fields from the saved default (Settings page).</summary>
    internal void LoadSetupDefaults()
    {
        SetupCatalog = _settings.CatalogMode;
        LoadBinders();
        BinsToSetup(_settings.Bins);
    }

    /// <summary>Saves the bin-setup fields as the default for new sessions (and for the phone / machine).</summary>
    internal void SaveSetupDefaults()
    {
        _settings.Bins = SetupToBins();
        _settings.CatalogMode = SetupCatalog;
        _settings.Save();
    }

    internal string ExportFolder => ExportRoot;
    private string ExportRoot => _paths.SessionsDir;

    /// <summary>Every card scanned during the session: give it a bin and count it.</summary>
    private void AddToSession(ResultItemViewModel item)
    {
        if (_session is null) return;
        if (item.FromPhone || _session.Phone)
        {
            // held up to the phone, not run through the sorter: no bin, and none of the bin setup's prices or alerts
            item.Condition = item.PhoneCondition ?? "Near Mint";
            item.NeedsLook = FlagWhy(item, _session.Catalog) is not null;
            item.SessionId = _session.Id;
            if (item.Result is { } pr) pr.Folder = _session.Name;
            _sessionItems.Add(item);
            _session.Cards = _sessionItems.Count;
            Recount();
            return;
        }
        item.Setup = _session.Bins;
        item.Condition = item.PhoneCondition ?? RunOptions.DefaultCondition(_session.Bins);
        var choice = ChooseBin(item);
        if (item.ShownCard is { } found && item.HasResult)
            foreach (var a in RunOptions.Alerts(_session.Bins, found.Name, item.Price, choice, BinNow()))
                Notices.Raise(_settings, a.Kind, a.Text, _session.Name);
        item.Bin = choice;
        item.NeedsLook = choice.WantedBin == 0;
        item.SessionId = _session.Id;
        item.BinText = choice.WantedBin == 0 ? $"→ Bin {choice.Bin} · Flagged ({choice.Reason})"
                     : choice.Rerouted ? $"→ Bin {choice.Bin} · {choice.Label} ({choice.Reason})"
                     : $"→ Bin {choice.Bin} · {choice.Label}";
        if (item.Result is { } r) r.Folder = _session.Name;
        _sessionItems.Add(item);
        _session.Cards = _sessionItems.Count;
        Recount();
    }

    /// <summary>Why a card needs a look before it counts as sure; null when it doesn't.</summary>
    private static string? FlagWhy(ResultItemViewModel item, bool catalog) =>
        !item.IsPinned ? item.LookNote ?? "not sure of the printing"
        : item.ShownCard is { IsListReprint: true } && item.Price is null ? "List card with no price"
        : catalog && item.FinishUnsure ? FoilOrNot : null;
    internal const string FoilOrNot = "foil or not?";

    private BinChoice ChooseBin(ResultItemViewModel item)
    {
        var bins = _session!.Bins;
        var card = item.ShownCard;
        if (card is null || !item.HasResult) return new BinChoice(bins.FlaggedBin, "Flagged", 0, "no card read");
        var why = FlagWhy(item, _session.Catalog);
        // copies the deck bins already hold, from the cards sorted so far (a deck only takes what its list needs)
        var deck = new DeckProgress();
        foreach (var o in _sessionItems)
            if (!ReferenceEquals(o, item) && o.Bin is { IsDeckHit: true } b) deck.Add(b.DeckBin, b.DeckLine);
        var finish = item.SelectedFinish?.Key;
        return BinSorter.Choose(bins, BinSorter.Facts(card, item.Price, finish, why is not null, why), deck, Context(item, card));
    }

    /// <summary>What the cards before this one already hold: cards in each bin since it was last emptied (lot sizes)
    /// and earlier copies of this same card (the Duplicates condition). Same as the machine app's session.</summary>
    private SortContext Context(ResultItemViewModel item, CardScanner.Core.Catalog.CardInfo card)
    {
        var counts = BinNow(item);
        int exact = 0, byName = 0;
        var me = DeckList.Norm(card.Name.Split(" // ")[0]);
        foreach (var o in _sessionItems)
        {
            if (ReferenceEquals(o, item)) break;
            if (o.ShownCard is not { } oc || !o.HasResult || o.Verdict == Verdict.NotListed) continue;
            if (me.Length == 0 || DeckList.Norm(oc.Name.Split(" // ")[0]) != me) continue;
            byName++;
            if (oc.Id == card.Id) exact++;
        }
        return new SortContext { Counts = counts, CopiesExact = exact, CopiesName = byName };
    }

    /// <summary>Cards in each bin now (since each bin was last emptied), counting the cards before <paramref name="upTo"/>.</summary>
    private Dictionary<int, int> BinNow(ResultItemViewModel? upTo = null)
    {
        var counts = new Dictionary<int, int>();
        var emptied = _session?.Emptied ?? [];
        for (int i = 0; i < _sessionItems.Count; i++)
        {
            var o = _sessionItems[i];
            if (ReferenceEquals(o, upTo)) break;
            if (o.Bin is { } b && i >= emptied.GetValueOrDefault(b.Bin)) counts[b.Bin] = counts.GetValueOrDefault(b.Bin) + 1;
        }
        return counts;
    }

    /// <summary>The bin was emptied by hand: its lot starts again from 0.</summary>
    [RelayCommand]
    private void EmptyBin(BinTile? tile)
    {
        if (_session is null || tile is null) return;
        _session.Emptied[tile.Bin] = _sessionItems.Count;
        Recount();
    }

    private void Recount()
    {
        if (_session is null) return;
        var counts = _sessionItems.Where(i => i.Bin is not null).GroupBy(i => i.Bin!.Bin).ToDictionary(g => g.Key, g => g.Count());
        _session.BinCounts = counts;
        _session.Flagged = _sessionItems.Count(i => i.NeedsLook);
        var now = BinNow();
        var rules = _session.Bins.EffectiveRules();
        foreach (var t in BinTiles)
        {
            t.Count = counts.GetValueOrDefault(t.Bin);
            t.LotText = t.Bin <= rules.Count && rules[t.Bin - 1]?.Limit is int lot ? $"lot {now.GetValueOrDefault(t.Bin)} / {lot}" : "";
        }
        UpdateSessionText();
        SaveSession();
    }

    private void UpdateSessionText()
    {
        if (_session is null) return;
        var mins = Math.Max(0.5, (DateTime.Now - (_goneOn?.At ?? _session.Started)).TotalMinutes);
        int n = _sessionItems.Count;
        int open = _sessionItems.Count(i => i.NeedsLook && i.Verdict == Verdict.None);
        SessionTitle = $"{(_session.Catalog ? "📋 Catalog" : "🗂 Sort")} · {_session.Name}" +
            (_session.SetLock.Count > 0 ? $" · 🔒 {string.Join(", ", _session.SetLock.Select(x => x.ToUpperInvariant()))}" : "") + (_session.Bins.ScanOnly && !_session.Phone ? " · scan only" : "") + (SessionPaused ? " · paused" : "") +
                       (_reopened ? " · opened again" : SessionReviewing ? " · stopped" : "");
        SessionStats = $"{n} card{(n == 1 ? "" : "s")}" + (_reopened ? "" : $" · {Math.Max(0, n - (_goneOn?.Cards ?? 0)) / mins:0.0} per minute") +
                       (_session.NoCardPhotos > 0 ? $" · {_session.NoCardPhotos} photo{(_session.NoCardPhotos == 1 ? "" : "s")} with no card skipped" : "");
        FlaggedLabel = $"⚑ Review flagged ({open})";
        ReviewBanner = _reopened ? (open == 0 ? "" : $"{open} flagged card{(open == 1 ? "" : "s")} to review. ") + "Check, fix or remove cards, then Finish" + (_session.Catalog ? " to write the CSVs again." : ".")
                     : open == 0 ? "All flagged cards are reviewed. Finish to save the session" + (_session.Catalog ? " and write the CSVs." : ".")
                                 : $"{open} flagged card{(open == 1 ? "" : "s")} to review. Mark each one, then Finish" + (_session.Catalog ? " to write the CSVs." : ".");
    }

    private void SaveSession()
    {
        if (_session is null || _sessionDir.Length == 0) return;
        try
        {
            File.WriteAllText(Path.Combine(_sessionDir, "session.json"),
                JsonSerializer.Serialize(_session, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception ex) { Log.Error("Save session", ex); }
    }

    [RelayCommand]
    private void TogglePause() { SessionPaused = !SessionPaused; UpdateSessionText(); }

    [RelayCommand]
    private void ReviewFlagged() { Filter = ReviewFilter.Queue; }

    /// <summary>Stop: no more cards are taken (the phone / machine stop too); review the flagged ones, then Finish.</summary>
    [RelayCommand]
    private void StopSession()
    {
        if (_session is null) return;
        _stopRequested = true;
        SessionReviewing = true;
        SessionPaused = false;
        Filter = ReviewFilter.Queue;
        OnPropertyChanged(nameof(CanToDeck));
        UpdateSessionText();
    }

    [RelayCommand] private void FinishSession() => Finish(showFolder: !_reopened);

    private void Finish(bool showFolder)
    {
        if (_session is null) return;
        _session.Ended = _reopened ? _session.Ended ?? DateTime.Now : DateTime.Now;
        if (_session.Catalog) WriteExports(_sessionItems, _sessionDir, _session);
        else ExportText = $"Sort session saved: {_sessionItems.Count} cards.";
        SaveSession();
        SaveSessionCards();
        if (!_reopened) Notices.Raise(_settings, "done", $"Session finished: {_session.Name} ({_sessionItems.Count} cards)", _session.Name);
        try { if (showFolder) System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"\"{_sessionDir}\"") { UseShellExecute = true }); }
        catch (Exception ex) { Log.Error("Open session folder", ex); }
        SessionActive = false;
        SessionReviewing = false;
        _lastCatalog = _session.Catalog;
        _finished = _session;
        _reopened = false;
        _session = null;
        ShowLeftOut();
        if (_recognizer is not null) _recognizer.SetLock = null;
        _stopRequested = false;
    }

    [RelayCommand]
    private void OpenSessionsFolder()
    {
        try
        {
            Directory.CreateDirectory(ExportRoot);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"\"{ExportRoot}\"") { UseShellExecute = true });
        }
        catch (Exception ex) { Log.Error("Open sessions folder", ex); }
    }

    /// <summary>Outside a session: every identified card on the list, to data folder\Exports.</summary>

    /// <summary>Writes the chosen export formats (see <see cref="CsvExport"/>). Cards marked "not listed" or "only the
    /// name is right" are left out; flagged cards nobody reviewed go in with their best guess.</summary>
    private void WriteExports(List<ResultItemViewModel> items, string dir, SessionRecord? s, IEnumerable<string>? formats = null)
    {
        var chosen = (formats ?? _settings.ExportFormats).ToList();
        if (chosen.Count == 0) chosen = ["ManaBox"];
        string baseName = s is null ? "cards" : string.Concat(s.Name.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c));
        try
        {
            var (files, cards, unreviewed) = CsvExport.Write(items, dir, baseName, chosen, s?.Bins, _settings.Selling());
            if (files.Count == 0) { ExportText = "Nothing to export yet."; return; }
            if (s is not null)
            {
                s.Exports = files;
                s.ManaBoxCsv = files.FirstOrDefault(f => f.EndsWith("ManaBox.csv"));
                s.MoxfieldCsv = files.FirstOrDefault(f => f.EndsWith("Moxfield.csv"));
            }
            var names = CsvExport.Formats.Where(f => chosen.Contains(f.Key)).Select(f => f.Title);
            ExportText = $"Saved {cards} cards ({string.Join(", ", names)}) to {dir}" +
                         (unreviewed > 0 ? $" · {unreviewed} unreviewed flagged card{(unreviewed == 1 ? "" : "s")} included as best guesses" : "");
        }
        catch (Exception ex) { Log.Error("Write export", ex); ExportText = $"Couldn't save the files: {ex.Message}"; }
    }

    // ---- Export window ----
    public partial class ExportChoice(CsvExport.Format format, bool on) : ObservableObject
    {
        public CsvExport.Format Format { get; } = format;
        [ObservableProperty] private bool _isOn = on;
    }
    public ObservableCollection<ExportChoice> ExportChoices { get; } = [];
    [ObservableProperty] private bool _exportOpen;
    [ObservableProperty] private string _exportScopeText = "";

    private List<ResultItemViewModel> ExportItems() => SessionActive ? [.. _sessionItems] : [.. Results];

    [RelayCommand]
    private void ExportCsv()
    {
        ExportChoices.Clear();
        foreach (var f in CsvExport.Formats) ExportChoices.Add(new ExportChoice(f, _settings.ExportFormats.Contains(f.Key)));
        int n = ExportItems().Count(r => r.HasResult);
        ExportScopeText = SessionActive ? $"The {n} cards in this session ({SessionTitle})." : $"The {n} identified cards on the list.";
        ExportOpen = true;
    }

    [RelayCommand] private void CancelExport() => ExportOpen = false;

    [RelayCommand]
    private void DoExport()
    {
        var chosen = ExportChoices.Where(c => c.IsOn).Select(c => c.Format.Key).ToList();
        if (chosen.Count == 0) { ExportScopeText = "Pick at least one format."; return; }
        _settings.ExportFormats = chosen;
        _settings.Save();
        ExportOpen = false;
        var dir = SessionActive && _sessionDir.Length > 0 ? _sessionDir : Path.Combine(_paths.ExportsDir, $"{DateTime.Now:yyyy-MM-dd HHmm} export");
        WriteExports(ExportItems(), dir, SessionActive ? _session : null, chosen);
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true }); }
        catch (Exception ex) { Log.Error("Open export folder", ex); }
    }

    // ---- phone link / machine ----

    private object Status() => new
    {
        ok = true,
        active = SessionActive && !SessionReviewing,
        paused = SessionPaused,
        stop = _stopRequested,
        session = _session?.Name ?? "",
        mode = _session is null ? "" : _session.Catalog ? "Catalog" : "Sort",
        count = _sessionItems.Count,
        leftOut = LeftOut.Count,
        bins = _session is null || !SessionHasBins ? new List<string>() : BinSorter.BinLabels(_session.Bins),
        binsInUse = SessionHasBins ? _session?.Bins.BinsInUse ?? 0 : 0,
    };

    /// <summary>Requests from the phone or the machine. Runs off the UI thread; anything touching the page runs on it.</summary>
    internal async Task<(int, object)> HandlePhoneRequestAsync(PhoneLink.Request req)
    {
        var ui = Avalonia.Threading.Dispatcher.UIThread;
        _ = GetReadyAsync();
        if (await HandleMachineRequestAsync(req) is { } machineReply) return machineReply;
        if (await HandleTokenRequestAsync(req) is { } tokenReply) return tokenReply;
        switch (req.Path)
        {
            case "/api/session/start":
                await ui.InvokeAsync(() =>
                {
                    // join a running session; otherwise start one (the sorter: with the last setup; the phone: without bins)
                    if (!SessionActive || SessionReviewing)
                    {
                        if (SessionReviewing) FinishSession();
                        BeginAsked(req);
                    }
                    SessionPaused = false;
                    UpdateSessionText();
                });
                return (200, await ui.InvokeAsync(Status));
            case "/api/session/resume":
                await ui.InvokeAsync(() =>
                {
                    if (!SessionActive) BeginAsked(req);
                    SessionPaused = false;
                    UpdateSessionText();
                });
                return (200, await ui.InvokeAsync(Status));
            case "/api/session/stop":
                await ui.InvokeAsync(() => { if (SessionActive && !SessionReviewing) StopSession(); });
                return (200, new { ok = true });
            case "/api/status":
                return (200, await ui.InvokeAsync(Status));
            case "/api/undo":
                return await ui.InvokeAsync(() => UndoScan(Encoding.UTF8.GetString(req.Body).Trim()));
            case "/api/scan":
                break;
            default:
                return (404, new { ok = false, error = "Unknown request." });
        }

        // A scan. Stopped or paused on the PC: tell the sender, keep nothing.
        var (stop, paused, active) = await ui.InvokeAsync(() => (_stopRequested || SessionReviewing, SessionPaused, SessionActive));
        if (stop && active) return (409, new { ok = false, stop = true, error = "Scanning was stopped on the PC." });
        if (paused) return (409, new { ok = false, paused = true, error = "Paused on the PC." });
        if (!active) await ui.InvokeAsync(() => BeginAsked(req));

        var dir = Path.Combine(_paths.PhonePhotosDir, DateTime.Now.ToString("yyyy-MM-dd"));
        Directory.CreateDirectory(dir);
        var file = Path.Combine(dir, $"phone_{DateTime.Now:HHmmss_fff}.jpg");
        await File.WriteAllBytesAsync(file, req.Body);

        return await ui.InvokeAsync(async () => await AddPhoneScanAsync(await IdentifyPhonePhotoAsync(file), file, req));
    }

    /// <summary>Puts a photo from the phone on the review list and answers the phone. Query:
    ///   same=hold       the same card as the last scan is not added: the phone asks "add another copy?" first
    ///   finish=foil     the finish picked on the phone (foil / nonfoil / etched), if this printing comes in it
    ///   condition=LP    the condition picked on the phone (NM, LP, MP, HP, DMG)</summary>
    internal async Task<(int, object)> AddPhoneScanAsync(ResultItemViewModel item, string file, PhoneLink.Request req)
    {
        item.FromPhone = !FromSorter(req);
        if (item.FromPhone) item.Copy = req.Arg("same") == "add";
        var card = item.ShownCard;
        var r = item.Result;
        // No card: nothing read and nothing pinned. Don't fill the review list with photos of the desk.
        bool noCard = card is null || r is null ||
                      (!item.IsPinned && r.NothingRead && !r.LooksLikeACard);
        if (noCard)
        {
            if (_session is not null) { _session.NoCardPhotos++; UpdateSessionText(); }
            try                                         // kept apart, to see why when it was a card after all
            {
                if (File.Exists(file))
                {
                    var aside = Path.Combine(Path.GetDirectoryName(file)!, "No card found");
                    Directory.CreateDirectory(aside);
                    File.Move(file, Path.Combine(aside, Path.GetFileName(file)), true);
                }
            }
            catch (Exception ex) { Log.Error("Set a photo without a card aside", ex); }
            var fb = item.FromPhone ? 0 : _session?.Bins.FlaggedBin ?? 0;
            return (200, new { ok = false, noCard = true, error = "No card found in the photo.", bin = fb, binLabel = "No card", paused = SessionPaused, stop = _stopRequested });
        }
        // Let the straighten, ★/• and card-detail checks finish first: they can pin the card or settle its
        // finish, which changes its bin (they took ~1 s and used to land after the bin was already chosen).
        try { await Task.WhenAny(item.LoadThumbnailsAsync(_thumbs), Task.Delay(TimeSpan.FromSeconds(12))); }
        catch (Exception ex) { Log.Error("Checks before bin", ex); }
        card = item.ShownCard ?? card!;
        var finish = req.Arg("finish");
        var last = card.Id + "|" + finish;             // foil after non-foil is another copy, not the same one again
        bool repeat = last == _lastCardId;
        // the same name right after, and one of the two wasn't read for sure: a card half in the picture, or with the next one
        // coming in, if the photos show the same print. Two printings that were both read are two cards; so may be two basic lands.
        var before = _lastItem;
        var replaced = _phoneItems.Values.FirstOrDefault(p => ReferenceEquals(p.Item, before)).File ?? file;
        bool blurry = !repeat && item.FromPhone && before is not null && _lastCardId is { } b4 && b4[(b4.IndexOf('|') + 1)..] == finish && Results.Contains(before)
                      && before.ShownCard?.Name == card.Name && !IsBasic(card) && !(before.IsPinned && item.IsPinned);
        bool? alike = blurry && req.Arg("same") == "hold" ? await PhotosMatchAsync(before!, item) : false;
        if (alike != false)
        {
            repeat = true;
            if (alike == true && Results.Contains(before!) && item.IsPinned && !before!.IsPinned && before.Verdict == Verdict.None && !before.Committed)
            {
                BetterPicture(before, item, file);
                _lastCardId = last;
            }
        }
        if (repeat && req.Arg("same") == "hold")
        {
            LeaveOut(ReferenceEquals(_lastItem, item) ? replaced : file, card, finish, req.Arg("condition"));         // kept with its photo, so you can still add it
            return (200, new
            {
                ok = false, held = true, name = card.Name, set = card.SetName, setCode = card.SetCode.ToUpperInvariant(), number = card.CollectorNumber,
                sameAsLast = true, count = _sessionItems.Count, leftOut = LeftOut.Count, session = _session?.Name, paused = SessionPaused, stop = _stopRequested,
            });
        }
        if (finish.Length > 0 && item.FinishOptions.FirstOrDefault(o => o.Key == finish) is { } picked)
            item.SetFinish(picked);
        item.PhoneCondition = ResultItemViewModel.ConditionList.FirstOrDefault(c => ResultItemViewModel.ConditionCode(c) == req.Arg("condition"));
        if (repeat) CountedAfterAll(card.Id);
        Insert(item);
        _lastCardId = last;
        _lastItem = item;
        _phoneItems[item.ScanLabel] = (item, file);
        var b = item.Bin;
        return (200, new
        {
            ok = true,
            scan = item.ScanLabel,
            name = card.Name,
            set = card.SetName,
            setCode = card.SetCode.ToUpperInvariant(),
            number = card.CollectorNumber,
            finish = item.SelectedFinish?.Label,
            finishUnsure = item.FinishUnsure,
            pinned = item.IsPinned,
            pinReason = item.PinReason,
            price = item.Price,
            rarity = card.RarityLabel,
            sameAsLast = repeat,
            count = _sessionItems.Count,
            session = _session?.Name,
            bin = b?.Bin ?? 0,
            binLabel = b is null ? "" : b.WantedBin == 0 ? "Flagged" : b.Label,
            binWanted = b?.WantedBin ?? 0,
            binReason = b?.Reason,
            flagged = item.NeedsLook,
            paused = SessionPaused,
            stop = _stopRequested,
        });
    }

    // ---- a token session (Tokens page) takes the phone's photos while it is open ----
    /// <summary>Takes one photo; returns what to show on the phone.</summary>
    internal Func<string, Task<string>>? TokenPhoto { get; set; }
    internal Func<(string Name, int Count)>? TokenStatus { get; set; }

    private async Task<(int, object)?> HandleTokenRequestAsync(PhoneLink.Request req)
    {
        var ui = Avalonia.Threading.Dispatcher.UIThread;
        return await ui.InvokeAsync<(int, object)?>(async () =>
        {
            if (TokenPhoto is not { } take || TokenStatus is not { } status) return null;
            if (req.Path == "/api/undo") return (409, new { ok = false, error = "Remove a token scan on the PC's Tokens page." });
            if (req.Path != "/api/scan")
                return (200, new { ok = true, active = true, paused = false, stop = false, session = status().Name, mode = "Tokens", count = status().Count, bins = new[] { "Tokens" }, binsInUse = 1 });
            var dir = Path.Combine(_paths.PhonePhotosDir, DateTime.Now.ToString("yyyy-MM-dd"));
            Directory.CreateDirectory(dir);
            var file = Path.Combine(dir, $"phone_{DateTime.Now:HHmmss_fff}.jpg");
            await File.WriteAllBytesAsync(file, req.Body);
            var name = await take(file);
            var (session, count) = status();
            return (200, new
            {
                ok = true, scan = count.ToString(), name, set = "", setCode = "", number = "", finish = "", finishUnsure = false, pinned = true, pinReason = "",
                price = (decimal?)null, rarity = "", sameAsLast = false, count, session, bin = 1, binLabel = "Tokens", binWanted = 1, binReason = "token mode",
                flagged = false, paused = false, stop = false,
            });
        });
    }

    /// <summary>The phone's Undo: take a scan back off the list (only if you haven't reviewed it yet).</summary>
    private (int, object) UndoScan(string scan)
    {
        if (!_phoneItems.TryGetValue(scan, out var e)) return (404, new { ok = false, error = "That scan isn't on the PC list." });
        if (e.Item.Committed) return (409, new { ok = false, error = "Already in your collection; change it there." });
        if (e.Item.Verdict != Verdict.None) return (409, new { ok = false, error = "Already reviewed on the PC; change it there." });
        TakeOut(e.Item);
        try { File.Delete(e.File); } catch { }
        return (200, new { ok = true, scan });
    }
}
