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
    [ObservableProperty] private string _cannotAddText = "";
    [ObservableProperty] private string _store = "";
    [ObservableProperty] private string _location = "";
    [ObservableProperty] private string _tags = "";
    [ObservableProperty] private IReadOnlyList<string> _stores = [];
    [ObservableProperty] private IReadOnlyList<string> _locations = [];
    public bool HasSelected => Selected is not null;

    public HistoryViewModel(MainViewModel main, IdentifyViewModel scan)
    {
        _main = main;
        Scan = scan;
    }

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        Scan.FlushSessionCards();
        _all = [.. PastSession.All(Scan.ExportFolder)];
        try
        {
            using var inv = new Inventory(Scan.AppPaths.Inventory);
            var f = inv.Facets();
            Stores = f.Stores;
            Locations = f.Locations;
        }
        catch (Exception ex) { Log.Error("Collection", ex); }
        Note = "";
        Filter();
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
            Store = Scan.Settings.DefaultStore;
            Location = Scan.Settings.DefaultLocation;
            Tags = "";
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
            var priced = cards.Where(c => c.Card is not null && c.Price is not null).ToList();
            var top = priced.MaxBy(c => c.Price);
            lines.Add($"Total {Numbers.Dollars(priced.Sum(c => c.Price!.Value))}" + (top is null ? "" : $" · highest {top.Card!.Name} {Numbers.Dollars(top.Price)}"));
            int pinned = cards.Count(c => c.IsUncheckedPin), waiting = cards.Count(c => c.WaitsForReview), inCollection = cards.Count(c => c.Committed);
            lines.Add($"{pinned} pinned not marked yet · {waiting} to review · {inCollection} already in the collection");
        }
        Details = string.Join("\n", lines);
        CanMark = cards is not null;
        CanAdd = cards is not null && s.Record.Catalog;
        CannotAddText = cards is null ? "This session is from before the app kept each card, so it can't be added to the collection or marked here. Its CSVs are in its folder."
                      : s.Record.Catalog ? "" : "Sort sessions aren't added to the collection (Catalog sessions are).";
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
            if (Scan.AddToCollection(s.Folder, s.Record, Store ?? "", Location ?? "", Tags) is { } r)
                Note = $"Added {r.Added} card{(r.Added == 1 ? "" : "s")} to the collection" + (r.NeedsReview > 0 ? $" ({r.NeedsReview} still need review)." : ".");
        }
        catch (Exception ex) { Log.Error("Add to collection", ex); Note = "Couldn't add them: " + ex.Message; }
        ShowDetails(s);
    }

    [RelayCommand] private void OpenCollection() => _main.ShowCollection();
    [RelayCommand] private void Back() => _main.GoBack();
}
