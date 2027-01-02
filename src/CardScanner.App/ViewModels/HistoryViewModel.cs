using System.Collections.ObjectModel;
using System.ComponentModel;
using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>Every session on this PC: find one, run it again with the same settings, mark its pinned cards correct,
/// add it to the collection. The same page as Sessions on the machine's screen.</summary>
public partial class HistoryViewModel : ObservableObject
{
    private readonly MainViewModel _main;
    public IdentifyViewModel Scan { get; }
    private List<PastSession> _all = [];
    private bool _quiet;

    public static readonly string[] ModeList = ["Any mode", "Catalog", "Sort"];
    public static readonly string[] StateList = ["Any state", "Finished", "Not finished"];

    public ObservableCollection<PastSession> Shown { get; } = [];
    [ObservableProperty] private string _search = "";
    [ObservableProperty] private string _mode = ModeList[0];
    [ObservableProperty] private string _state = StateList[0];
    [ObservableProperty] private DateTime? _from;
    [ObservableProperty] private DateTime? _to;
    [ObservableProperty] private string _sets = "";
    [ObservableProperty] private string _countText = "";
    [ObservableProperty] private string _note = "";

    [ObservableProperty] [NotifyPropertyChangedFor(nameof(HasSelected))] private PastSession? _selected;
    [ObservableProperty] private string _details = "";
    [ObservableProperty] private string _renameText = "";
    [ObservableProperty] private string _maxPriceText = "";
    [ObservableProperty] private bool _canMark;
    [ObservableProperty] private bool _canAdd;
    [ObservableProperty] private bool _canDeck;
    [ObservableProperty] private string _cannotAddText = "";
    [ObservableProperty] private string _store = "";
    [ObservableProperty] private string _location = "";
    [ObservableProperty] private string _tags = "";
    [ObservableProperty] private IReadOnlyList<string> _stores = [];
    [ObservableProperty] private IReadOnlyList<string> _locations = [];
    /// <summary>"Came from": a pack or box from the Opened packs and boxes page, or none (the first one).</summary>
    public sealed record FromChoice(OpenedBox? Box)
    {
        public override string ToString() => Box is null ? "Not from a pack or box" : $"{Box.Name} · {Numbers.Dollars(Box.Price)}";
    }
    private static readonly FromChoice NoBox = new((OpenedBox?)null);
    [ObservableProperty] private IReadOnlyList<FromChoice> _boxes = [NoBox];
    [ObservableProperty] private FromChoice? _cameFrom = NoBox;
    public bool HasSelected => Selected is not null;
    /// <summary>Two or more are ticked.</summary>
    [ObservableProperty] private bool _canCombine;
    [ObservableProperty] private string _combineText = "";
    [ObservableProperty] private bool _isCombined;

    // ---- a friend's session
    [ObservableProperty] private string _friendText = "";
    [ObservableProperty] private bool _canSend;
    // ---- box labels
    public sealed partial class LabelRow(BinContents bin, string title) : ObservableObject
    {
        public BinContents Bin { get; } = bin;
        public string Text => $"Bin {Bin.Bin} · {Bin.Cards} cards";
        [ObservableProperty] private string? _title = title;
    }
    public ObservableCollection<LabelRow> Labels { get; } = [];
    [ObservableProperty] private bool _labelsOpen;

    public HistoryViewModel(MainViewModel main, IdentifyViewModel scan)
    {
        _main = main;
        Scan = scan;
    }

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        OnPropertyChanged(nameof(CollectionShown));
        Scan.FlushSessionCards();
        var ticked = _all.Where(s => s.IsPicked).Select(s => s.Folder).ToHashSet();
        _all = [.. PastSession.All(Scan.ExportFolder)];
        foreach (var s in _all)
        {
            s.IsPicked = ticked.Contains(s.Folder);
            s.PropertyChanged += (_, e) => { if (e.PropertyName == nameof(PastSession.IsPicked)) CountPicked(); };
        }
        CountPicked();
        try
        {
            using var inv = new Inventory(Scan.AppPaths.Inventory);
            var f = inv.Facets();
            Stores = f.Stores;
            Locations = f.Locations;
            ShowBoxes(inv);
        }
        catch (Exception ex) { Log.Error("Collection", ex); }
        Note = "";
        Filter();
    }

    private BasicRule _basics = BasicRule.Usual;

    private void ShowBoxes(Inventory inv)
    {
        _basics = inv.Basics;
        var was = CameFrom?.Box?.Id;
        List<FromChoice> now = [NoBox, .. inv.Opened().Select(b => new FromChoice(b))];
        if (now.SequenceEqual(Boxes)) return;
        Boxes = now;
        CameFrom = now.FirstOrDefault(b => b.Box?.Id == was) ?? NoBox;
    }

    /// <summary>After a sync: a pack or box started a moment ago, here or on the phone, can be picked right away.</summary>
    internal void CheckBoxes()
    {
        try
        {
            using var inv = new Inventory(Scan.AppPaths.Inventory);
            ShowBoxes(inv);
        }
        catch (Exception ex) { Log.Error("Packs and boxes", ex); }
    }

    protected override void OnPropertyChanged(PropertyChangedEventArgs e)
    {
        base.OnPropertyChanged(e);
        if (!_quiet && e.PropertyName is nameof(Search) or nameof(Mode) or nameof(State) or nameof(From) or nameof(To) or nameof(Sets)) Filter();
    }

    private void Filter()
    {
        if (_quiet) return;
        var codes = SetList.SplitCodes(Sets);
        var list = _all.Where(s => s.Name.Contains(Search.Trim(), StringComparison.OrdinalIgnoreCase)
                                   && (Mode is null || Mode == ModeList[0] || s.Mode == Mode)
                                   && (State is null || State == StateList[0] || s.Finished == (State == StateList[1]))
                                   && (From is not { } lo || s.Record.Started.Date >= lo.Date)
                                   && (To is not { } hi || s.Record.Started.Date <= hi.Date)
                                   && (codes.Count == 0 || s.HasSet(codes))).ToList();
        var keep = Selected?.Folder;
        Shown.Clear();
        foreach (var s in list) Shown.Add(s);
        CountText = _all.Count == 0 ? "No sessions yet." : list.Count == 0 ? "No sessions match."
                  : $"{list.Count} session{(list.Count == 1 ? "" : "s")} · {list.Sum(s => s.Record.Cards):N0} cards";
        Selected = Shown.FirstOrDefault(s => s.Folder == keep);
    }

    [RelayCommand]
    private void QuickDates(string days)
    {
        _quiet = true;
        To = DateTime.Today;
        From = days == "year" ? new DateTime(DateTime.Today.Year, 1, 1) : DateTime.Today.AddDays(-int.Parse(days));
        _quiet = false;
        Filter();
    }

    [RelayCommand]
    private void ClearFilters()
    {
        _quiet = true;
        (Search, Mode, State, From, To, Sets) = ("", ModeList[0], StateList[0], null, null, "");
        _quiet = false;
        Filter();
    }

    partial void OnSelectedChanged(PastSession? oldValue, PastSession? newValue)
    {
        if (newValue is not { } s) return;
        RenameText = s.Name;
        if (oldValue?.Folder != s.Folder)
        {
            LabelsOpen = false;
            Store = Scan.Settings.DefaultStore;
            Location = Scan.Settings.DefaultLocation;
            Tags = "";
            CameFrom = NoBox;
            Note = "";
        }
        ShowDetails(s);
    }

    private void ShowDetails(PastSession s)
    {
        List<SessionCard>? cards = null;
        try { cards = Scan.CardsOf(s.Folder); }
        catch (Exception ex) { Log.Error("Read session cards", ex); }
        var lines = new List<string> { $"{s.When} · {s.Summary}" + (s.Finished ? "" : " · not finished") };
        if (s.Record.SetLock.Count > 0) lines.Add("Locked to " + string.Join(", ", s.Record.SetLock.Select(x => x.ToUpperInvariant())));
        if (cards is not null)
        {
            var priced = cards.Where(c => c.Card is not null && c.Price is not null && !c.Proxy).ToList();
            var top = priced.MaxBy(c => c.Price);
            lines.Add($"Total {Numbers.Dollars(priced.Sum(c => c.Price!.Value))}" + (top is null ? "" : $" · highest {top.Card!.Name} {Numbers.Dollars(top.Price)}"));
            int pinned = cards.Count(c => c.IsUncheckedPin), waiting = cards.Count(c => c.WaitsForReview), inCollection = cards.Count(c => c.Committed);
            lines.Add($"{pinned} pinned not marked yet · {waiting} to review · {inCollection} already in the collection");
            var ready = cards.Where(c => c.Card is not null && !c.Committed && !c.LeftOut && !c.WaitsForReview && !c.Proxy).ToList();
            if (cards.Count(c => c.Proxy && c.Card is not null && !c.LeftOut) is > 0 and var proxies) lines.Add(proxies == 1 ? "1 is a proxy: it goes to My proxies, not the collection" : $"{proxies:N0} are proxies: they go to My proxies, not the collection");
            if (s.Record.Catalog && s.Record.Friend is null && ready.Count(c => BasicLands.StaysOut(c, _basics)) is > 0 and var lands)
                lines.Add($"{ready.Count - lands:N0} cards to add to the collection (minus {BasicLands.Text(lands)}; a deck's box takes those too)");
        }
        Details = string.Join("\n", lines);
        CanMark = cards is not null;
        IsCombined = s.IsCombined;
        var friend = s.Record.Friend;
        CanAdd = cards is not null && s.Record.Catalog && friend is null;
        CanDeck = cards is { Count: > 0 } && friend is null;
        CanSend = cards is not null && friend is { TokenLocked.Length: > 0 };
        FriendText = friend is null ? "" : $"Scanned for {friend.Email}. " + (friend.SentAt is { } at ? $"{friend.Sent} cards sent {at:MMM d, h:mm tt}." : "Not sent yet.")
                   + (!CanSend ? " They're signed out here." : "");
        CannotAddText = cards is null ? "This session is from before the app kept each card, so it can't be added to the collection or marked here. Its CSVs are in its folder."
                      : s.Record.Catalog || friend is not null ? "" : "Sort sessions aren't added to the collection (Catalog sessions are).";
    }

    [RelayCommand] private void Select(PastSession s) => Selected = s;
    [RelayCommand] private void OpenFolder() { if (Selected is { } s) HomeViewModel.OpenFolder(s.Folder); }

    [RelayCommand]
    private void Rename()
    {
        if (Selected is not { } s) return;
        var said = s.Rename(RenameText, Scan);
        Refresh();
        Note = said;
    }

    [RelayCommand]
    private void Delete()
    {
        if (Selected is not { } s) return;
        var said = s.Delete(Scan);
        Refresh();
        Note = said;
    }

    private void CountPicked()
    {
        var on = _all.Where(s => s.IsPicked).ToList();
        CanCombine = on.Count > 1;
        CombineText = $"🔗 Combine {on.Count} sessions and open them ({on.Sum(s => s.Record.Cards):N0} cards)";
    }

    /// <summary>The ticked sessions become one, opened on the Scan page to check.</summary>
    [RelayCommand]
    private async Task Combine()
    {
        var (made, said) = Scan.Combine([.. _all.Where(s => s.IsPicked)]);
        if (made is null) { Note = said; return; }
        foreach (var s in _all) s.IsPicked = false;
        Refresh();
        Selected = Shown.FirstOrDefault(s => s.Folder == made.Folder);
        Note = await _main.OpenSession(made) ?? "";
    }

    [RelayCommand]
    private void Separate()
    {
        if (Selected is not { } s) return;
        var said = Scan.Separate(s);
        Refresh();
        Note = said;
    }

    /// <summary>Its cards on the Scan page again, to check, fix or remove them.</summary>
    [RelayCommand]
    private async Task OpenCards()
    {
        if (Selected is { } s && await _main.OpenSession(s) is { } said) Note = said;
    }

    /// <summary>Its cards on the Scan page again, and the next scans join them.</summary>
    [RelayCommand]
    private async Task KeepScanning()
    {
        if (Selected is { } s && await _main.GoOnWith(s) is { } said) Note = said;
    }

    /// <summary>The start panel, filled in with this session's name, mode, bins, run options and set lock.</summary>
    [RelayCommand]
    private void RunAgain()
    {
        if (Selected is not { } s) return;
        if (Scan.SessionActive) { Note = "A session is open: finish it first."; return; }
        _main.ShowScan();
        Scan.OpenSessionSetup(s.Record);
    }

    [RelayCommand]
    private void MarkPinned()
    {
        if (Selected is not { } s) return;
        if (!Numbers.TryMoney(MaxPriceText, out var max)) { Note = "Type a price like 5, or leave it blank for every pinned card."; return; }
        try
        {
            int n = Scan.ConfirmPinned(s.Folder, max) ?? 0;
            Note = $"{n} card{(n == 1 ? "" : "s")} marked correct" + (max is null ? "." : "; the pricier ones are left to check.");
        }
        catch (Exception ex) { Log.Error("Mark pinned", ex); Note = "Couldn't mark them: " + ex.Message; }
        ShowDetails(s);
    }

    [RelayCommand]
    private void AddToCollection()
    {
        if (Selected is not { } s || !CanAdd) return;
        try
        {
            if (Scan.AddToCollection(s.Folder, s.Record, Store ?? "", Location ?? "", Tags, CameFrom?.Box) is { } r)
                Note = $"Added {r.Added} card{(r.Added == 1 ? "" : "s")} to {CameFrom?.Box?.Name ?? "the collection"}" + (r.Basics > 0 ? $" (minus {BasicLands.Text(r.Basics)})" : "") + (r.NeedsReview > 0 ? $" ({r.NeedsReview} still need review)." : ".")
                       + (r.Proxies > 0 ? $" {r.Proxies} {(r.Proxies == 1 ? "proxy" : "proxies")} went to My proxies." : "")
                       + (CameFrom?.Box is null ? "" : " Its page shows how you did.");
        }
        catch (Exception ex) { Log.Error("Add to collection", ex); Note = "Couldn't add them: " + ex.Message; }
        ShowDetails(s);
    }

    /// <summary>The session's cards as a new deck, or into one you have.</summary>
    [RelayCommand]
    private void PutInDeck()
    {
        if (Selected is not { } s) return;
        if (Scan.IsOpenSession(s.Folder)) { Note = "This session is still open: finish it on the Scan page first."; return; }
        if (!Scan.SendToDeck(s.Folder, s.Record)) Note = "This session has no cards for a deck.";
    }

    /// <summary>The web app's page of opened packs and boxes: start one there, or see how one did.</summary>
    [RelayCommand] private void OpenedPage() => _main.ShowWeb("opened", "Opened packs and boxes");

    /// <summary>The friend's cards, to the friend's account.</summary>
    [RelayCommand]
    private async Task SendToFriend()
    {
        if (Selected is not { } s) return;
        Note = "Sending…";
        var said = await Scan.SendToFriendAsync(s.Folder, s.Record);
        if (Selected?.Folder != s.Folder) return;
        Note = said;
        ShowDetails(s);
    }

    [RelayCommand]
    private async Task SignOutFriend()
    {
        if (Selected is not { } s) return;
        await Scan.SignOutFriendAsync(s.Folder, s.Record);
        ShowDetails(s);
    }

    [RelayCommand] private void PlanSort() { if (Selected is { } s) _main.ShowPlanner(s); }

    [RelayCommand]
    private void OpenLabels()
    {
        if (Selected is not { } s) return;
        Labels.Clear();
        foreach (var b in BinContents.Of(Scan.CardsOf(s.Folder) ?? [], CardScanner.Core.Sorting.BinSorter.BinLabels(s.Record.Bins)))
            Labels.Add(new LabelRow(b, s.Record.Bins.TargetOf(b.Bin)?.Name ?? $"{s.Name} · bin {b.Bin}"));
        LabelsOpen = Labels.Count > 0;
        Note = LabelsOpen ? "" : "This session has no cards to label.";
    }

    [RelayCommand]
    private void PrintLabels()
    {
        if (Selected is not { } s) return;
        try
        {
            using var inv = new Inventory(Scan.AppPaths.Inventory);
            // a friend's boxes aren't in your account: their labels have no code
            var folders = BoxLabels.Folders(inv, s.Record.Friend is null ? _main.Cloud.Account.Login?.UserId : null);
            var file = Path.Combine(s.Folder, "Box labels.html");
            File.WriteAllText(file, BoxLabels.Html(s.Name, Labels.Select(l => (l.Bin, l.Title?.Trim() ?? "")), folders));
            Note = "The labels open in your browser: press Print there. (Saved in the session's folder.)";
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file) { UseShellExecute = true });
        }
        catch (Exception ex) { Log.Error("Box labels", ex); Note = "Couldn't make the labels: " + ex.Message; }
    }

    public bool CollectionShown => _main.CollectionShown;
    [RelayCommand] private void OpenCollection() => _main.ShowCollection();
    [RelayCommand] private void Back() => _main.GoBack();
}
