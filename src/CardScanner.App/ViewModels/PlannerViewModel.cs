using System.Collections.ObjectModel;
using CardScanner.Core.Sorting;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

public sealed record PlanRow(PlanPass Pass)
{
    public string Title => $"Pass {Pass.Step}: {Pass.Stack} · {Pass.Cards:N0} cards";
    public IReadOnlyList<PlanBin> Bins => Pass.Bins;
}

/// <summary>The A–Z sort planner: which passes put a stack of any size in order. The same page as on the machine's screen,
/// for a past session or a pasted list of names.</summary>
public partial class PlannerViewModel(MainViewModel main, IdentifyViewModel scan) : ObservableObject
{
    public static readonly int[] HandList = [20, 40, 80, 150];
    private const string Typed = "The names typed below";
    private List<PastSession> _sessions = [];
    private bool _quiet;

    [ObservableProperty] private IReadOnlyList<string> _stacks = [Typed];
    [ObservableProperty] private int _stack;
    [ObservableProperty] private string _names = "";
    [ObservableProperty] private int _handMax = 40;
    [ObservableProperty] private string _note = "";
    public bool IsTyped => Stack <= 0;
    public ObservableCollection<PlanRow> Passes { get; } = [];
    public bool HasPasses => Passes.Count > 0;

    partial void OnStackChanged(int value) { OnPropertyChanged(nameof(IsTyped)); if (!_quiet) Plan(); }
    partial void OnHandMaxChanged(int value) { if (!_quiet) Plan(); }

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        var keep = Stack > 0 && Stack <= _sessions.Count ? _sessions[Stack - 1].Folder : null;
        Load(keep);
    }

    /// <summary>Opened from History for one session.</summary>
    internal void Pick(PastSession s) => Load(s.Folder);

    private void Load(string? folder)
    {
        scan.FlushSessionCards();
        _quiet = true;
        _sessions = [.. PastSession.All(scan.ExportFolder).Where(s => CardScanner.Core.Collection.SessionCards.Exists(s.Folder)).Take(100)];
        Stacks = [Typed, .. _sessions.Select(s => $"{s.Name} ({s.Record.Cards} cards, {s.When})")];
        Stack = folder is null ? 0 : _sessions.FindIndex(s => s.Folder == folder) + 1;
        _quiet = false;
        Plan();
    }

    private List<string> CardNames()
    {
        if (!IsTyped)
            return [.. (scan.CardsOf(_sessions[Stack - 1].Folder) ?? []).Where(c => c.Card is not null && c.Verdict != "wrong").Select(c => c.Card!.Name)];
        return [.. DeckList.Parse(Names).SelectMany(l => Enumerable.Repeat(l.Name, l.Qty))];
    }

    [RelayCommand]
    private void Plan()
    {
        Passes.Clear();
        try
        {
            var names = CardNames();
            var plan = SortPlanner.Plan(names, Math.Max(1, scan.Settings.Bins.BinsInUse - 1), HandMax);
            foreach (var p in plan.Passes) Passes.Add(new PlanRow(p));
            Note = names.Count == 0 ? (IsTyped ? "Pick a session, or type or paste card names (one per line)." : "This session has no cards.")
                 : plan.Passes.Count == 0 ? $"These {names.Count} cards are few enough to sort by hand. No passes needed."
                 : $"{names.Count:N0} cards: {plan.Passes.Count} machine pass{(plan.Passes.Count == 1 ? "" : "es")}, then {plan.HandSorts} small pile{(plan.HandSorts == 1 ? "" : "s")} to finish by hand."
                   + (plan.Numbers > 0 ? $" {plan.Numbers} whose names don't start with a letter go to the end bin." : "");
        }
        catch (Exception ex) { Log.Error("Sort planner", ex); Note = "Couldn't plan it: " + ex.Message; }
        OnPropertyChanged(nameof(HasPasses));
    }

    /// <summary>The start panel with this pass's bins, as a Sort session.</summary>
    [RelayCommand]
    private void LoadBins(PlanRow row)
    {
        if (scan.SessionActive) { Note = "A session is open: finish it first."; return; }
        main.ShowScan();
        scan.OpenSessionSetup(new SessionRecord { Name = $"A–Z pass {row.Pass.Step}: {row.Pass.Stack}", Catalog = false, Bins = row.Pass.Setup(scan.Settings.Bins.BinsInUse) }, oneTime: true);
    }
}
