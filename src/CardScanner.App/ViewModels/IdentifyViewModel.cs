using System.Collections.ObjectModel;
using System.Globalization;
using Avalonia.Media.Imaging;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

public enum ReviewFilter { Queue, Good, Finish, Twice, Done, All }

/// <summary>
/// "Identify photos" page: drop in photos, see the top matches, mark each one right or wrong.
/// Every verdict is written to logs/identify_log.csv so accuracy can be measured on real cards.
/// </summary>
public partial class IdentifyViewModel : ObservableObject
{
    public static readonly string[] ImageExtensions = [".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"];

    private readonly Recognizer _recognizer;
    private readonly AppPaths _paths;
    private readonly ThumbnailCache _thumbs;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly string _logPath;
    private int _scanCount;
    private readonly UiSettings _settings;

    public ObservableCollection<ResultItemViewModel> Results { get; } = [];

    [ObservableProperty] private bool _isBusy;
    [ObservableProperty] private string _busyText = "";
    [ObservableProperty] private string _scoreText = "Drop some card photos in to get started.";

    public IdentifyViewModel(Recognizer recognizer, AppPaths paths)
    {
        _recognizer = recognizer;
        _paths = paths;
        _thumbs = new ThumbnailCache(paths);
        _logPath = Path.Combine(paths.LogsDir, "identify_results_v7.csv");
        _settings = UiSettings.Load(paths);
        BinEditor.AttachStore(_settings);
        BinEditor.DeckNow = DeckNow;
        Prices = new CardScanner.Core.Prices.PriceBook(Path.Combine(paths.Root, "prices.sqlite"), Http);
        PhoneLink.Instance.StatusChanged += t => Avalonia.Threading.Dispatcher.UIThread.Post(() => PhoneLinkStatus = t);
        PhoneLinkStatus = PhoneLink.Instance.Status;
        PhoneLink.Instance.Handler = HandlePhoneRequestAsync;
        if (_settings.PhoneLink) PhoneLink.Instance.Start();
        _ = MachineBackupLoopAsync();
        _cardsTimer.Tick += (_, _) => FlushSessionCards();
        Results.CollectionChanged += (_, _) => { OnPropertyChanged(nameof(HasResults)); ApplyFilter(); };
    }

    public bool HasResults => Results.Count > 0;

    // ---- Review queue: unsure cards show up, and drop off once verified ----

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsQueue), nameof(IsGood), nameof(IsFinish), nameof(IsTwice), nameof(IsDone), nameof(IsAll))]
    private ReviewFilter _filter = ReviewFilter.Queue;

    public bool IsQueue => Filter == ReviewFilter.Queue;
    public bool IsGood => Filter == ReviewFilter.Good;
    public bool IsFinish => Filter == ReviewFilter.Finish;
    public bool IsTwice => Filter == ReviewFilter.Twice;
    public bool IsDone => Filter == ReviewFilter.Done;
    public bool IsAll => Filter == ReviewFilter.All;

    [ObservableProperty] private string _queueLabel = "To verify";
    [ObservableProperty] private string _goodLabel = "📌 Pinned";
    [ObservableProperty] private string _doneLabel = "✓ Done";
    [ObservableProperty] private string _finishLabel = "✨ Check finish";
    [ObservableProperty] private string _allLabel = "All";
    [ObservableProperty] private string _twiceLabel = "";
    [ObservableProperty] private bool _hasTwice;
    [ObservableProperty] private string _emptyFilterText = "";
    [ObservableProperty] private bool _canAcceptGood;

    partial void OnFilterChanged(ReviewFilter value) => ApplyFilter();

    /// <summary>Search box above the list: filters whichever tab is open.</summary>
    [ObservableProperty] private string _searchText = "";
    partial void OnSearchTextChanged(string value) => ApplyFilter();

    // ---- Filter menu (funnel button next to the search box): rarity, price, sort ----
    public IReadOnlyList<string> RarityOptions => RarityList;
    private static readonly IReadOnlyList<string> RarityList = ["All rarities", "Mythic", "Rare", "Uncommon", "Common", "Special / timeshifted"];
    public IReadOnlyList<string> PriceOptions => PriceList;
    private static readonly IReadOnlyList<string> PriceList = ["Any price", "Under $1", "$1 – $5", "$5 – $20", "$20 – $100", "$100 and up", "No price"];
    public IReadOnlyList<string> SortOptions => SortList;
    private static readonly IReadOnlyList<string> SortList =
        ["Newest first", "Scan order (0001 first)", "Name A–Z", "Price: high to low", "Price: low to high", "Rarity (mythic first)", "Set"];

    [ObservableProperty] private string _rarityFilter = "All rarities";
    [ObservableProperty] private string _priceFilter = "Any price";
    [ObservableProperty] private string _sortOrder = "Newest first";
    partial void OnRarityFilterChanged(string value) => FiltersChanged();
    partial void OnPriceFilterChanged(string value) => FiltersChanged();
    partial void OnSortOrderChanged(string value) => FiltersChanged();
    private void FiltersChanged() { OnPropertyChanged(nameof(FilterLabel)); ApplyFilter(); }

    /// <summary>Button text: shows how many filters are on.</summary>
    public string FilterLabel
    {
        get
        {
            int n = (RarityFilter != RarityList[0] ? 1 : 0) + (PriceFilter != PriceList[0] ? 1 : 0) + (SortOrder != SortList[0] ? 1 : 0);
            return n == 0 ? "Filter" : $"Filter ({n})";
        }
    }

    [RelayCommand]
    private void ResetFilters()
    {
        RarityFilter = RarityList[0]; PriceFilter = PriceList[0]; SortOrder = SortList[0]; SearchText = "";
    }

    private bool MatchesRarity(ResultItemViewModel r) => RarityFilter switch
    {
        "All rarities" => true,
        "Special / timeshifted" => r.ShownCard?.Rarity is "special" or "bonus",
        var f => string.Equals(r.ShownCard?.Rarity, f, StringComparison.OrdinalIgnoreCase),
    };

    private bool MatchesPrice(ResultItemViewModel r) => (PriceFilter, r.Price) switch
    {
        ("Any price", _) => true,
        ("No price", var p) => p is null,
        (_, null) => false,
        ("Under $1", var p) => p < 1,
        ("$1 – $5", var p) => p >= 1 && p < 5,
        ("$5 – $20", var p) => p >= 5 && p < 20,
        ("$20 – $100", var p) => p >= 20 && p < 100,
        (_, var p) => p >= 100,
    };

    private IEnumerable<ResultItemViewModel> Sorted(IEnumerable<ResultItemViewModel> items) => SortOrder switch
    {
        "Scan order (0001 first)" => items.OrderBy(r => r.ScanNumber),
        "Name A–Z" => items.OrderBy(r => r.ShownCard?.Name ?? "~").ThenBy(r => r.ScanNumber),
        "Price: high to low" => items.OrderByDescending(r => r.Price ?? -1),
        "Price: low to high" => items.OrderBy(r => r.Price ?? decimal.MaxValue),
        "Rarity (mythic first)" => items.OrderBy(r => RarityStyle.Order(r.ShownCard?.Rarity ?? "")).ThenBy(r => r.ShownCard?.Name),
        "Set" => items.OrderBy(r => r.ShownCard?.SetName ?? "~").ThenBy(r => r.ShownCard?.CollectorNumber.PadLeft(5, '0')),
        // Newest first: in Done, the card you marked most recently; elsewhere the newest scan.
        _ when Filter == ReviewFilter.Done => items.OrderByDescending(r => r.VerifiedAt ?? DateTime.MinValue),
        // Pinned tab: the "worth a glance" pins (no printed set code behind them) come first.
        _ when Filter == ReviewFilter.Good => items.OrderByDescending(r => r.IsSoftPin).ThenByDescending(r => r.ScanNumber),
        _ => items.OrderByDescending(r => r.ScanNumber),
    };

    /// <summary>What the list shows: the open tab, matching the search. Done lists the most recently
    /// marked card first so a mis-click is easy to find; the other tabs list newest scans first.</summary>
    public ObservableCollection<ResultItemViewModel> Shown { get; } = [];

    [RelayCommand]
    private void SetFilter(string name) => Filter = Enum.Parse<ReviewFilter>(name);

    private static bool Matches(ResultItemViewModel r, ReviewFilter f) => f switch
    {
        // Anything the scanner couldn't pin down (flagged, unpinned, or failed), not yet marked.
        ReviewFilter.Queue => r.Verdict == Verdict.None && (!r.IsPinned || r.LooksSigned),
        ReviewFilter.Good => r.Verdict == Verdict.None && r.IsPinned && !r.FinishUnsure && !r.LooksSigned,
        // Printing pinned, but foil / non-foil couldn't be read: just check the finish.
        ReviewFilter.Finish => r.Verdict == Verdict.None && r.IsPinned && r.FinishUnsure,
        // The same card back to back: scanned twice by accident, or two copies.
        ReviewFilter.Twice => r.Verdict == Verdict.None && r.TwinText.Length > 0,
        ReviewFilter.Done => r.Verdict != Verdict.None,
        _ => true,
    };

    private bool _bulk;   // "Mark all pinned correct": filter once at the end, not once per card

    internal void ApplyFilter()
    {
        if (_bulk) return;
        SessionCardsChanged();
        if (SessionActive) UpdateSessionText();
        FindTwins();
        var close = SearchText.Trim().Length == 0 || Results.Any(r => r.MatchesSearch(SearchText)) ? []      // a misspelled name: show the closest ones
            : NameSearch.Close(SearchText, [.. Results.SelectMany(r => r.Candidates).SelectMany(c => new[] { c.Card.Name, NameSearch.AltOf(c.Card.SetCode, c.Card.CollectorNumber) }).Where(n => n.Length > 0).Distinct()]);
        foreach (var r in Results) r.IsShown = r.Find is not null || (Matches(r, Filter) && r.MatchesSearch(SearchText, close) && MatchesRarity(r) && MatchesPrice(r));
        var list = Sorted(Results.Where(r => r.IsShown)).ToList();
        var look = (Filter, SearchText, RarityFilter, PriceFilter, SortOrder);
        if (look != _pagedLook) { _pagedLook = look; _page = 0; }
        _found = list.Count;
        _page = Math.Clamp(_page, 0, Math.Max(0, (list.Count - 1) / PageSize));
        SyncShown([.. list.Skip(_page * PageSize).Take(PageSize)]);
        PageChanged();
        int Count(ReviewFilter f) => Results.Count(r => Matches(r, f));
        int q = Count(ReviewFilter.Queue);
        QueueLabel = $"To verify ({q})";
        GoodLabel = $"📌 Pinned ({Count(ReviewFilter.Good)})";
        DoneLabel = $"✓ Done ({Count(ReviewFilter.Done)})";
        FinishLabel = $"✨ Check finish ({Count(ReviewFilter.Finish)})";
        AllLabel = $"All ({Results.Count})";
        int twice = Count(ReviewFilter.Twice);
        TwiceLabel = $"👯 Twice in a row ({twice})";
        HasTwice = twice > 0 || Filter == ReviewFilter.Twice;
        CanAcceptGood = Count(ReviewFilter.Good) > 0;
        EmptyFilterText = !HasResults ? "" : Count(Filter) > 0 ? (Shown.Count == 0 ? "Nothing in this tab matches the search / filters." : "") : Filter switch
        {
            ReviewFilter.Queue => "Queue's clear, nothing left to verify. 🎉 Peek at the Pinned tab if you want to double-check those.",
            ReviewFilter.Good => "No unmarked pinned cards left.",
            ReviewFilter.Done => "Nothing marked yet.",
            ReviewFilter.Finish => "No finishes left to check.",
            ReviewFilter.Twice => "No card is left that was scanned twice in a row.",
            _ => "",
        };
    }

    // ---- a big session a page at a time: only these cards are built and have their pictures in memory. Search, filters, counts and
    // everything done to "all" cards still go over the whole list.
    internal const int PageSize = 100;
    private int _page, _found;
    private (ReviewFilter, string, string, string, string) _pagedLook;
    /// <summary>Another page is shown: the list goes back to its top.</summary>
    public event Action? PageTurned;

    public bool HasPages => _found > PageSize;
    public string PageText => $"Cards {_page * PageSize + 1:N0} to {Math.Min(_found, (_page + 1) * PageSize):N0} of {_found:N0}";
    public bool HasNextPage => (_page + 1) * PageSize < _found;
    public bool HasPreviousPage => _page > 0;
    [RelayCommand] private void NextPage() => Turn(+1);
    [RelayCommand] private void PreviousPage() => Turn(-1);

    private void Turn(int by)
    {
        if (by > 0 ? !HasNextPage : !HasPreviousPage) return;
        _page += by;
        ApplyFilter();
        PageTurned?.Invoke();
    }

    private void PageChanged()
    {
        OnPropertyChanged(nameof(HasPages));
        OnPropertyChanged(nameof(PageText));
        OnPropertyChanged(nameof(HasNextPage));
        OnPropertyChanged(nameof(HasPreviousPage));
    }

    private const int AtOnce = 6;
    private List<ResultItemViewModel> _wanted = [];

    /// <summary>The list shows these cards of the page now: they get their pictures, and those further off give them up.</summary>
    internal void LookingAt(int from, int to) { for (int i = 0; i < Shown.Count; i++) Shown[i].See(i >= from - 3 && i <= to + 3); }

    /// <summary>Update the visible list in place (remove / move / insert) instead of rebuilding it, so
    /// marking a card doesn't redraw hundreds of cards (that made "This is the one" feel sluggish).</summary>
    private void SyncShown(List<ResultItemViewModel> list)
    {
        _wanted = list;
        if (list.SequenceEqual(Shown)) return;
        var keep = list.ToHashSet();
        for (int i = Shown.Count - 1; i >= 0; i--)
            if (!keep.Contains(Shown[i])) { var gone = Shown[i]; Shown.RemoveAt(i); gone.LeavePage(); }
        int added = 0;
        for (int i = 0; i < list.Count; i++)
        {
            if (i < Shown.Count && Shown[i] == list[i]) continue;
            int at = Shown.IndexOf(list[i]);
            if (at >= 0) Shown.Move(at, i);
            else
            {
                // the ones you see first right away, the rest a few at a time, so the window never stands still
                if (added == AtOnce)
                {
                    Avalonia.Threading.Dispatcher.UIThread.Post(() => { if (ReferenceEquals(_wanted, list)) SyncShown(list); }, Avalonia.Threading.DispatcherPriority.Background);
                    return;
                }
                added++;
                Shown.Insert(i, list[i]);
                list[i].EnterPage();
            }
        }
    }

    /// <summary>"Only up to $": the pricier cards (and ones with no price) are left to check by eye. Blank = all.</summary>
    [ObservableProperty] private string _acceptMaxText = "";
    [ObservableProperty] private string _acceptNote = "";
    partial void OnAcceptMaxTextChanged(string value) => AcceptNote = "";

    /// <summary>Marks every pinned card that isn't marked yet as correct, in one go.</summary>
    [RelayCommand]
    private void AcceptGood()
    {
        if (!Numbers.TryMoney(AcceptMaxText, out var max)) { AcceptNote = "Type a price like 5, or leave it blank."; return; }
        var all = Results.Where(r => Matches(r, ReviewFilter.Good) && r.Top is not null).ToList();
        int n = MarkCorrect(all.Where(r => SessionCards.Within(r.Price, max)));
        AcceptNote = max is null ? "" : $"{n} marked correct; {all.Count - n} left to check.";
    }

    private int MarkCorrect(IEnumerable<ResultItemViewModel> items)
    {
        var list = items.ToList();
        RememberAnswers(list);
        _bulk = true;
        try { foreach (var r in list) r.Choose(r.Top); }
        finally { _bulk = false; }
        UpdateScore();
        ApplyFilter();
        return list.Count;
    }

    public async Task AddFilesAsync(IEnumerable<string> paths)
    {
        var files = Expand(paths).ToList();
        if (files.Count == 0) return;

        await _gate.WaitAsync();
        try
        {
            IsBusy = true;
            for (int i = 0; i < files.Count; i++)
            {
                BusyText = $"Identifying {i + 1} of {files.Count}: {Path.GetFileName(files[i])}";
                await IdentifyOneAsync(files[i]);
            }
        }
        finally
        {
            IsBusy = false;
            _gate.Release();
        }
    }

    /// <summary>A photo sent by the phone app: identified like a dropped file, but in the background (no busy
    /// banner, the page stays usable) and only added to the list if a card was actually found.
    /// Call on the UI thread.</summary>
    /// <summary>A photo from the phone or the machine. sets/turn: the machine session's set lock and "turned
    /// around" (identify again); both only for this photo, so the PC's own session is untouched.</summary>
    private async Task<ResultItemViewModel> IdentifyPhonePhotoAsync(string file, string sets = "", bool turn = false)
    {
        await _gate.WaitAsync();
        var keep = _recognizer?.SetLock;
        try
        {
            var locked = sets.Split([',', ' ', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                             .Select(x => x.ToLowerInvariant()).ToHashSet();
            if (locked.Count > 0 && _recognizer is not null) _recognizer.SetLock = locked;
            return await IdentifyOneAsync(file, insert: false, forceUpsideDown: turn ? true : null);
        }
        finally
        {
            if (_recognizer is not null) _recognizer.SetLock = keep;
            _gate.Release();
        }
    }

    internal bool HasReader => _recognizer is not null;
    /// <summary>Told when what reads the cards can't be loaded.</summary>
    internal Action<Exception>? LoadingFailed { get; init; }

    /// <summary>A card is likely to come: load what reads them, so the first one doesn't wait for it.</summary>
    internal async Task GetReadyAsync()
    {
        if (_recognizer is null) return;
        try { await _recognizer.WarmUp(); }
        catch (Exception ex) { Log.Error("Load the card reader", ex); Avalonia.Threading.Dispatcher.UIThread.Post(() => LoadingFailed?.Invoke(ex)); }
    }

    /// <summary>Work with the card reader: one thing at a time, off the UI thread.</summary>
    internal async Task<T> WithReader<T>(Func<Recognizer, T> work)
    {
        await _gate.WaitAsync();
        try { return await Task.Run(() => work(_recognizer ?? throw new InvalidOperationException("The card database isn't loaded yet."))); }
        finally { _gate.Release(); }
    }

    internal void Insert(ResultItemViewModel item)
    {
        item.ScanNumber = ++_scanCount;
        if (SessionActive && !SessionReviewing) AddToSession(item);
        Results.Insert(0, item);
        _ = item.LoadThumbnailsAsync(_thumbs);
    }

    private async Task<ResultItemViewModel> IdentifyOneAsync(string file, bool insert = true, bool? forceUpsideDown = null)
    {
        ResultItemViewModel item;
        try
        {
            var result = await Task.Run(() => _recognizer.IdentifyFile(file, forceUpsideDown: forceUpsideDown));
            item = new ResultItemViewModel(result, this) { CropFile = SaveCropDiagnostics(result) };
        }
        catch (Exception ex)
        {
            Log.Error($"Identify {file}", ex);
            item = ResultItemViewModel.Failed(Path.GetFileName(file), ex.Message, this);
            item.PhotoFile = file;
        }
        await LookUpPricesAsync(item);
        if (insert) Insert(item);
        return item;
    }

    // ---- Settings (gear menu) ----

    /// <summary>Unsure finish → non-foil instead of "Check finish". Off by default.</summary>
    public bool AssumeNonFoil
    {
        get => _settings.AssumeNonFoil;
        set
        {
            if (_settings.AssumeNonFoil == value) return;
            _settings.AssumeNonFoil = value; _settings.Save();
            OnPropertyChanged();
            foreach (var r in Results) r.RefreshFinish();
            ApplyFilter();
        }
    }

    /// <summary>Listen for the Android scanner app on this network.</summary>
    public bool PhoneLinkOn
    {
        get => _settings.PhoneLink;
        set
        {
            if (_settings.PhoneLink == value) return;
            _settings.PhoneLink = value; _settings.Save();
            OnPropertyChanged();
            if (value) PhoneLink.Instance.Start(); else PhoneLink.Instance.Stop();
        }
    }

    [ObservableProperty] private string _phoneLinkStatus = "";

    [ObservableProperty] private string _firewallText = "";

    [RelayCommand]
    private async Task AllowFirewall()
    {
        FirewallText = "Click Yes on the Windows prompt…";
        bool ok = await PhoneLink.AllowThroughFirewallAsync();
        FirewallText = ok ? "✓ Allowed on this network. Try the phone again." : "Not changed (the Windows prompt was declined or failed).";
        if (ok && PhoneLinkOn) { PhoneLink.Instance.Stop(); PhoneLink.Instance.Start(); }
    }

    internal static IEnumerable<string> Expand(IEnumerable<string> paths)
    {
        foreach (var p in paths)
        {
            if (Directory.Exists(p))
            {
                foreach (var f in Directory.EnumerateFiles(p).Order())
                    if (ImageExtensions.Contains(Path.GetExtension(f).ToLowerInvariant())) yield return f;
            }
            else if (File.Exists(p))
            {
                yield return p;
            }
        }
    }

    /// <summary>The session's own Crops folder while a session runs, else Logs\Crops\&lt;date&gt;.</summary>
    private string CropsDir() => SessionActive && _sessionDir.Length > 0
        ? Path.Combine(_sessionDir, "Crops")
        : Path.Combine(_paths.LooseCropsDir, DateTime.Now.ToString("yyyy-MM-dd"));

    /// <summary>
    /// Keeps a copy of each straightened card (what the scanner actually looked at) in logs/crops, plus how
    /// its outline was found, so crop problems can be investigated from the files alone.
    /// </summary>
    private string? SaveCropDiagnostics(RecognitionResult result)
    {
        try
        {
            var dir = CropsDir();
            Directory.CreateDirectory(dir);
            var safe = string.Concat($"{result.Folder}_{Path.GetFileNameWithoutExtension(result.Source)}".Split(Path.GetInvalidFileNameChars()));
            var crop = Path.Combine(dir, safe + ".jpg");
            File.WriteAllBytes(crop, result.CardImageJpeg);
            var index = Path.Combine(dir, "crops.csv");
            bool newFile = !File.Exists(index);
            using var w = new StreamWriter(index, append: true);
            if (newFile) w.WriteLine("time,photo,outline_method,corners_tl_tr_br_bl,upside_down,app_version");
            w.WriteLine(string.Join(",", new[]
            {
                DateTime.Now.ToString("s"), $"{result.Folder} / {result.Source}", result.OutlineMethod,
                result.OutlineCorners, result.UpsideDown.ToString(),
                typeof(IdentifyViewModel).Assembly.GetName().Version?.ToString(3) ?? "",
            }.Select(Csv)));
            return crop;
        }
        catch (Exception ex) { Log.Error("Save crop diagnostics", ex); return null; }
    }

    /// <summary>Overwrite the saved crop with the overlay-straightened one (diagnostics).</summary>
    /// <summary>Lines the photo up with a catalog picture, and reads the small print again if it's still needed.</summary>
    internal (byte[] Jpeg, SecondLook? Look, bool? Stamp)? Straighten(RecognitionResult r, string referencePath) =>
        _recognizer is { } rec ? rec.Straighten(r, referencePath) : Recognizer.RefineCrop(r, referencePath) is { } jpeg ? (jpeg, null, null) : null;

    internal void SaveStraightenedCrop(ResultItemViewModel item, byte[] jpeg)
    {
        try
        {
            if (item.Result is not { } r || item.Trial) return;
            var dir = CropsDir();
            Directory.CreateDirectory(dir);
            var safe = string.Concat($"{r.Folder}_{Path.GetFileNameWithoutExtension(r.Source)}".Split(Path.GetInvalidFileNameChars()));
            var file = Path.Combine(dir, safe + "_straightened.jpg");
            File.WriteAllBytes(file, jpeg);
            item.CropFile = file;
            SessionCardsChanged();
        }
        catch (Exception ex) { Log.Error("Save straightened crop", ex); }
    }

    /// <summary>Re-identifies a photo with the card turned the other way up, replacing its result.</summary>
    internal async Task<ResultItemViewModel?> FlipAsync(ResultItemViewModel item)
    {
        if (item.Result?.FilePath is not { } file) return null;
        if (!Results.Contains(item)) return null;
        bool nowUpsideDown = !item.Result.UpsideDown;
        // The recognizer handles one photo at a time: wait for any batch that's still running.
        await _gate.WaitAsync();
        try
        {
            var result = await Task.Run(() => _recognizer.IdentifyFile(file, forceUpsideDown: nowUpsideDown));
            var replacement = new ResultItemViewModel(result, this) { WasFlipped = true, ScanNumber = item.ScanNumber, CropFile = SaveCropDiagnostics(result) };
            int index = Results.IndexOf(item);        // looked up now: cards may have come in (or gone) meanwhile
            if (index < 0) return null;
            ReplaceInSession(item, replacement);
            Results[index] = replacement;
            await replacement.LoadThumbnailsAsync(_thumbs);
            UpdateScore();
            return replacement;
        }
        catch (Exception ex) { Log.Error($"Flip {file}", ex); return null; }
        finally { _gate.Release(); }
    }

    /// <summary>Flip from the big compare view: re-identify upside down and stay in the compare view.</summary>
    private async Task FlipInCompare(CompareViewModel from)
    {
        var replacement = await FlipAsync(from.Item);
        if (Compare == from && replacement?.Top is { } top) OpenCompare(replacement, top, from.BottomOnly);
    }

    // ---- Compare view (big side-by-side) ----

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsComparing))]
    private CompareViewModel? _compare;

    public bool IsComparing => Compare is not null;

    /// <summary>Where the compare view puts the card info and buttons. Remembered between runs.</summary>
    public CompareLayout Layout
    {
        get => _settings.Layout;
        set { _settings.Layout = value; _settings.Save(); }
    }

    internal void OpenCompare(ResultItemViewModel item, CandidateViewModel candidate, bool bottomOnly = false)
    {
        if (item.LookedWaiting is { } now && !item.Settled && Results.Contains(item))        // looked at again while it was open
        {
            item.LookedWaiting = null;
            if (TakeLook(item, now) != SessionCards.Look.Keep && now.Top is { } top) (item, candidate) = (now, top);
        }
        ShowCompare(item, candidate, bottomOnly);
        _ = item.OfferPrintingsAsync();
    }

    private void ShowCompare(ResultItemViewModel item, CandidateViewModel candidate, bool bottomOnly) =>
        Compare = new CompareViewModel(item, candidate, () => Compare = null, AdvanceCompare, bottomOnly, QueueText(item), FlipInCompare,
            HasHistory ? GoBack : null, Layout, l => Layout = l, id => _recognizer?.Catalog.TextOf(id)) { ShowText = Compare?.ShowText ?? _showText };

    private HashSet<string>? _setCodes;
    /// <summary>Whether a set with this code exists (the catalog's sets, looked up once).</summary>
    internal bool IsSetCode(string code)
    {
        if (_recognizer is null) return true;
        try { _setCodes ??= [.. Catalog.Sets().Select(s => s.Code.ToLowerInvariant())]; }
        catch (Exception ex) { Log.Error("Set codes", ex); _setCodes = []; }
        return _setCodes.Contains(code.ToLowerInvariant());
    }

    /// <summary>The rules text stays open from card to card.</summary>
    private bool _showText;
    partial void OnCompareChanging(CompareViewModel? oldValue, CompareViewModel? newValue) { if (oldValue is not null) _showText = oldValue.ShowText; }

    partial void OnCompareChanged(CompareViewModel? oldValue, CompareViewModel? newValue) { oldValue?.Item.CompareMoved(); newValue?.Item.CompareMoved(); }

    private static bool Waiting(ResultItemViewModel r) => r.IsShown && r.Verdict == Verdict.None && r.Top is not null;

    private string QueueText(ResultItemViewModel current)
    {
        int left = Results.Count(r => Waiting(r) || r == current && r.Verdict == Verdict.None);
        return left == 1 ? "Last card to check" : $"{left} cards left to check";
    }

    /// <summary>After marking (or skipping) a card in the big view, go straight to the next card
    /// still waiting in this tab, keeping the zoom setting. Closes when nothing's left.</summary>
    private void AdvanceCompare(CompareViewModel from)
    {
        _history.Add(from.Item);
        int start = Results.IndexOf(from.Item);
        for (int k = 1; k <= Results.Count; k++)
        {
            var next = Results[(start + k + Results.Count) % Results.Count];
            if (next == from.Item || !Waiting(next)) continue;
            OpenCompare(next, next.Top!, from.BottomOnly);
            return;
        }
        Compare = null;
    }

    [RelayCommand]
    private void CloseCompare() => Compare = null;

    /// <summary>Cards already looked at in the compare view, most recent last ("◀ Last card").</summary>
    private readonly List<ResultItemViewModel> _history = [];
    private bool HasHistory => _history.Any(Results.Contains);

    /// <summary>Back to the card before this one (to fix a mis-click), showing what you picked for it.</summary>
    private void GoBack(CompareViewModel from)
    {
        while (_history.Count > 0)
        {
            var prev = _history[^1];
            _history.RemoveAt(_history.Count - 1);
            if (!Results.Contains(prev) || prev.Top is null) continue;
            OpenCompare(prev, prev.Chosen ?? prev.Top, from.BottomOnly);
            return;
        }
    }

    // ---- Undo: takes back the last answer (or the last "mark all correct"), step by step ----
    private sealed record UndoStep(List<(ResultItemViewModel Item, ResultItemViewModel.Answer Before)> Answers, RemovedCard? Removed = null);
    private readonly Stack<UndoStep> _answers = new();
    public bool CanUndo => _answers.Count > 0;
    public string UndoText => !CanUndo ? "↶ Undo" : _answers.Peek().Removed is { } gone ? $"↶ Put back ({gone.Item.ShownCard?.Name ?? gone.Item.ScanLabel})" : _answers.Peek().Answers is [var one] ? $"↶ Undo ({one.Item.ShownCard?.Name ?? one.Item.ScanLabel})" : $"↶ Undo ({_answers.Peek().Answers.Count} cards)";

    /// <summary>Called just before a card gets its answer.</summary>
    internal void RememberAnswer(ResultItemViewModel item) { if (!_bulk) RememberAnswers([item]); }

    /// <summary>The card's last answer was called off: nothing to undo.</summary>
    internal void ForgetAnswer(ResultItemViewModel item)
    {
        if (_answers.TryPeek(out var last) && last.Answers is [var one] && one.Item == item) _answers.Pop();
        UndoChanged();
    }

    private void RememberAnswers(IReadOnlyList<ResultItemViewModel> items)
    {
        if (items.Count == 0) return;
        _answers.Push(new UndoStep([.. items.Select(i => (i, i.CurrentAnswer))]));
        UndoChanged();
    }

    private void UndoChanged()
    {
        OnPropertyChanged(nameof(CanUndo));
        OnPropertyChanged(nameof(UndoText));
    }

    [RelayCommand]
    private void Undo()
    {
        while (_answers.TryPop(out var last))
        {
            if (last.Removed is { } gone) { PutBack(gone); break; }
            var step = last.Answers;
            step.RemoveAll(s => !Results.Contains(s.Item));            // cleared, or identified again since
            if (step.Count == 0) continue;
            foreach (var (item, before) in step) item.Restore(before);
            SessionCardsChanged();
            UpdateScore();
            ApplyFilter();
            // in the big view, go back to the card whose answer was taken back
            if (Compare is { } open && step[0].Item is { Top: { } top } back)
            {
                if (_history.Count > 0 && _history[^1] == back) _history.RemoveAt(_history.Count - 1);
                OpenCompare(back, back.Chosen ?? top, open.BottomOnly);
            }
            break;
        }
        UndoChanged();
    }

    /// <summary>Called when the user marks a result. rank = 1-based position of the exact printing,
    /// -1 = right card but the exact printing wasn't listed, 0 = wrong card.</summary>
    internal void Record(ResultItemViewModel item, int rank)
    {
        UpdateScore();
        ApplyFilter();
        try
        {
            bool newFile = !File.Exists(_logPath);
            using var w = new StreamWriter(_logPath, append: true);
            if (newFile)
                w.WriteLine("time,folder,photo,rank_of_correct,correct_id,correct_name,correct_set,correct_number,top_id,top_name,top_set,top_number,top_score,name_margin,outline_found,upside_down,flipped_by_user,pinned,flag,name_read,collector_read,foil_read,ms,pin_reason,border,runner_up_set,runner_up_number,runner_up_score,app_version,finish,finish_detected,finish_reason,list_symbol_score,shooting_star_score,outline_method,detail_pick,detail_margin,straightened,rarity,condition,altered,misprint,image_sim,session,bin,bin_wanted,bin_label,bin_reason");
            // What you saw: the current top (after any detail-check reordering), not the first guess.
            // A card you searched for: what the scanner had found is logged, with the right card next to it and rank 0 (not found).
            var seen = item.ScannerList;
            var top = seen.FirstOrDefault()?.Source;
            var second = seen.Skip(1).FirstOrDefault()?.Source;
            // rank is the position in the list as shown (after any detail-check reordering)
            var right = rank > 0 && rank <= item.Candidates.Count ? item.Candidates[rank - 1].Source : null;
            string rightName = right?.Card.Name ?? (rank == -1 ? item.Top?.Source.Card.Name ?? "" : "");
            string[] cols =
            [
                DateTime.Now.ToString("s"), item.Result?.Folder ?? "", item.Photo, (item.Searched ? 0 : rank).ToString(),
                right?.Card.Id ?? "", rightName, right?.Card.SetCode ?? "", right?.Card.CollectorNumber ?? "",
                top?.Card.Id ?? "", top?.Card.Name ?? "", top?.Card.SetCode ?? "", top?.Card.CollectorNumber ?? "",
                (top?.Score ?? 0).ToString("0.0000", CultureInfo.InvariantCulture),
                (item.Result?.NameMargin ?? 0).ToString("0.0000", CultureInfo.InvariantCulture),
                (item.Result?.CardOutlineFound ?? false).ToString(), (item.Result?.UpsideDown ?? false).ToString(),
                item.WasFlipped.ToString(), item.IsPinned.ToString(), item.FlagReason ?? "",
                item.Result?.NameRead ?? "", item.Result?.Collector.Raw ?? "", item.Result?.FoilFromCollector?.ToString() ?? "",
                ((int)(item.Result?.Elapsed.TotalMilliseconds ?? 0)).ToString(),
                item.PinReason ?? "", item.Result?.BorderColor ?? "",
                second?.Card.SetCode ?? "", second?.Card.CollectorNumber ?? "",
                (second?.Score ?? 0).ToString("0.0000", CultureInfo.InvariantCulture),
                typeof(IdentifyViewModel).Assembly.GetName().Version?.ToString(3) ?? "",
                item.SelectedFinish?.Key ?? "", item.FinishDetectedKey, item.FinishReason,
                (item.Result?.ListSymbolScore ?? 0).ToString("0.000", CultureInfo.InvariantCulture),
                (item.Result?.ShootingStarScore ?? 0).ToString("0.000", CultureInfo.InvariantCulture),
                item.Result?.OutlineMethod ?? "",
                item.DetailPick, item.DetailMargin.ToString("0.000", CultureInfo.InvariantCulture),
                item.Straightened.ToString(),
                (right?.Card ?? top?.Card)?.Rarity ?? "", ResultItemViewModel.ConditionCode(item.Condition),
                item.Altered.ToString(), item.Misprint.ToString(),
                (top?.ImageSimilarity ?? 0).ToString("0.000", CultureInfo.InvariantCulture),
                item.SessionId ?? "", item.Bin?.Bin.ToString() ?? "", item.Bin is { } bw ? (bw.WantedBin == 0 ? "flagged" : bw.WantedBin.ToString()) : "",
                item.Bin?.Label ?? "", item.Bin?.Reason ?? "",
            ];
            w.WriteLine(string.Join(",", cols.Select(Csv)));
        }
        catch (Exception ex) { Log.Error("Write identify log", ex); }
    }

    private static string Csv(string s) => s.Contains(',') || s.Contains('"') ? $"\"{s.Replace("\"", "\"\"")}\"" : s;

    internal void UpdateScore()
    {
        var reviewed = Results.Where(r => r.Verdict != Verdict.None).ToList();
        if (reviewed.Count == 0) { ScoreText = "Mark each result ✓ or pick the right card to track accuracy."; return; }
        int n = reviewed.Count;
        int top1 = reviewed.Count(r => r.Verdict == Verdict.TopCorrect);
        int top5 = reviewed.Count(r => r.Verdict is Verdict.TopCorrect or Verdict.LowerCorrect);
        int name = reviewed.Count(r => r.Verdict != Verdict.NotListed);
        string Pct(int k) => $"{k}/{n} ({100.0 * k / n:0}%)";
        ScoreText = $"Exact printing on top: {Pct(top1)}   ·   In top 5: {Pct(top5)}   ·   Right card: {Pct(name)}";
    }

    [RelayCommand]
    private void Clear()
    {
        Results.Clear();
        _scanCount = 0;
        _history.Clear();
        _answers.Clear();
        UndoChanged();
        ScoreText = "Drop some card photos in to get started.";
    }

    [RelayCommand]
    private void OpenLogFolder()
    {
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(_paths.LogsDir) { UseShellExecute = true });
        }
        catch (Exception ex) { Log.Error("Open log folder", ex); }
    }
}
