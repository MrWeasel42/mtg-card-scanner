using System.Collections.ObjectModel;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using CardScanner.Core.Vision;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>"Wrong card": search for the card it really is. Picking a name puts that card's printings in place of what the scanner found.</summary>
public partial class FindCardViewModel(ResultItemViewModel item, Func<string, List<CardInfo>> search) : ObservableObject
{
    /// <param name="Line">The other name printed on it (Barrow-Downs), else its type.</param>
    public sealed record Hit(string Name, string Line);

    [ObservableProperty] private string _text = "";
    [ObservableProperty] private string _note = "";
    /// <summary>Still looking for the name. After that, its printings are in the list to pick from.</summary>
    [ObservableProperty] private bool _choosing = true;
    public static readonly Avalonia.Data.Converters.IValueConverter CloseLabel = new Avalonia.Data.Converters.FuncValueConverter<bool, string>(b => b ? "Cancel, it's not wrong" : "Close the search");
    public ObservableCollection<Hit> Hits { get; } = [];

    /// <summary>The last search, for tests to wait for.</summary>
    internal Task Searching { get; private set; } = Task.CompletedTask;
    private int _typed;
    private bool _setting;

    partial void OnTextChanged(string value) { if (!_setting) Searching = SearchAsync(++_typed, value.Trim()); }

    private async Task SearchAsync(int typed, string text)
    {
        Choosing = true;
        if (text.Length < 2) { Hits.Clear(); Note = ""; return; }
        await Task.Delay(120);                                                // still typing?
        if (typed != _typed) return;
        List<CardInfo> found;
        try { found = await Task.Run(() => search(text)); }
        catch (Exception ex) { Log.Error("Search for the right card", ex); found = []; }
        if (typed != _typed) return;
        Hits.Clear();
        foreach (var c in found.DistinctBy(c => c.Name))
            Hits.Add(new Hit(c.Name, NameSearch.AltOf(c.SetCode, c.CollectorNumber) is { Length: > 0 } alt ? $"also printed as {alt}" : c.TypeLine));
        Note = Hits.Count == 0 ? "No card with that name." : "";
    }

    /// <summary>Enter: the first name in the list.</summary>
    [RelayCommand]
    private async Task PickFirst()
    {
        await Searching;
        if (Choosing && Hits.Count > 0) await Pick(Hits[0]);
    }

    [RelayCommand]
    private async Task Pick(Hit hit)
    {
        _typed++;
        _setting = true;
        Text = hit.Name;
        _setting = false;
        Hits.Clear();
        Note = $"Looking up the printings of {hit.Name}…";
        bool found = await item.ShowPrintingsOfAsync(hit.Name);
        if (item.Find != this) return;
        Choosing = !found;
        Note = found ? "Now pick the printing: “Correct printing” above, or one of the pictures below." : "This PC's card database has no printings of it.";
    }

    [RelayCommand] private void Close() => item.CloseFind();
    [RelayCommand] private void CantFind() => item.MarkWrong();
}

public partial class ResultItemViewModel
{
    /// <summary>The search for the right card, while it's open.</summary>
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(FindInList))] private FindCardViewModel? _find;
    /// <summary>In the list only while the big view isn't open: it has the search itself then.</summary>
    public FindCardViewModel? FindInList => _owner.IsComparing ? null : Find;
    internal void CompareMoved() => OnPropertyChanged(nameof(FindInList));

    /// <summary>The printings in the list are of a card you searched for, not what the scanner found.</summary>
    internal bool Searched => _list.Searched;
    /// <summary>You answered, or searched for the card: the checks still running must not change it.</summary>
    internal bool Settled => Verdict != Verdict.None || Searched;
    /// <summary>What the scanner had found.</summary>
    internal IReadOnlyList<CandidateViewModel> ScannerList => Searched ? _scanned!.Kept : Candidates;

    /// <summary>One list of printings this card has had, put aside while another one is shown (Undo brings it back).</summary>
    internal sealed class ShownList(bool searched)
    {
        public bool Searched { get; } = searched;
        public List<CandidateViewModel> Kept { get; set; } = [];
        public (bool All, string Text) State { get; set; }
    }
    private ShownList _list = new(false);
    private ShownList? _scanned;

    /// <summary>The answer before "Wrong card" was clicked, while the search is open and no other card was picked yet.</summary>
    private Answer? _beforeWrong;

    /// <summary>"Wrong card": it counts as wrong right away (so it's never added to the collection as that card), and the search for the right one opens.</summary>
    internal void OpenFind()
    {
        if (!HasResult) return;
        var before = CurrentAnswer;
        Find = new FindCardViewModel(this, text => _owner.Catalog.SearchNames(text));
        if (Verdict == Verdict.NotListed) { _owner.ApplyFilter(); return; }
        Mark(null);
        _beforeWrong = before;
    }

    /// <summary>Cancel: it wasn't wrong after all. After a card was picked it only closes the search.</summary>
    internal void CloseFind()
    {
        if (Find is null) return;
        if (_beforeWrong is { } before)
        {
            _owner.ForgetAnswer(this);
            Restore(before);
            _owner.UpdateScore();
        }
        Find = null;
        _owner.ApplyFilter();
    }

    internal void MarkWrong()
    {
        _beforeWrong = null;                                                  // it stays marked
        if (_owner.Compare is { } open && open.Item == this) open.MarkWrong();
        else CloseFind();
    }

    /// <summary>Puts the printings of another card in the list: what the small print fits first, then the closest look. One step of Undo.</summary>
    internal async Task<bool> ShowPrintingsOfAsync(string name)
    {
        var (list, find, picture, line) = (_list, Find, Picture, Result?.Collector ?? CollectorLine.Empty);
        var all = await Task.Run(() => _owner.ClosestPrintings(name, picture, []));
        if (all.Count == 0 || _list != list || Find != find || !_owner.Results.Contains(this)) return false;
        int Printed(CardInfo c) => !line.Numbers.Contains(PromoTwin.Printed(c.SetCode, c.CollectorNumber).Number.ToLowerInvariant().TrimStart('0')) ? 0
            : line.SetCodes.Contains(PromoTwin.Printed(c.SetCode, c.CollectorNumber).Set.ToLowerInvariant()) ? 2 : 1;
        var ranked = all.OrderByDescending(p => Printed(p.Card)).ToList();
        var show = ranked.Take(OfferedPrintings).ToList();

        if (_beforeWrong is null) _owner.RememberAnswer(this);                // else Undo goes back to before "Wrong card"
        _beforeWrong = null;
        var now = new ShownList(true);
        int rank = 1;
        now.Kept = [.. show.Select(p => new CandidateViewModel(new Candidate(p.Card, 0, Math.Max(0, p.Similarity), true, false, false), rank++, this))];
        now.State = (show.Count == all.Count, show.Count == all.Count ? $"Every printing of {name} is here, closest look first."
            : $"The {show.Count} printings of {name} that look most like your photo are here.");
        Verdict = Verdict.None;
        _lastRank = 0;
        LookedWaiting = null;
        LooksSigned = false;                                                  // it was compared with the other card
        ShowList(now);
        RefreshFinish();
        _owner.UpdateScore();
        _owner.ApplyFilter();
        _ = PicturesAsync(now);
        return true;
    }

    private void ShowList(ShownList to)
    {
        _scanned ??= _list;
        _list.Kept = [.. Candidates];
        _list.State = (AllPrintingsShown, AllPrintingsText);
        foreach (var c in Candidates) { Images.Dropped(Images.Size(c.Thumbnail)); c.Thumbnail = null; c.IsChosen = false; }
        _list = to;
        PrintingFilter = "";
        Candidates.Clear();
        foreach (var c in to.Kept) Candidates.Add(c);
        (AllPrintingsShown, AllPrintingsText) = to.State;
        RefilterOthers();
        OnPropertyChanged(string.Empty);                                      // everything about this card changed
        if (_owner.Compare is { } open && open.Item == this) open.ShowTop();
        _ = UnpackAsync();
    }

    private async Task PicturesAsync(ShownList list)
    {
        try
        {
            foreach (var vm in list.Kept)
            {
                if (_list != list) return;
                vm.ImagePath ??= await _owner.Thumbs.GetPathAsync(vm.Card);
                await UnpackAsync();
                if (_owner.Compare is { } open && open.Item == this) open.PictureCame(vm);
                if (vm.Rank != 1 || _list != list) continue;
                // the frame may be one whose foils have a shooting star, when the other card's wasn't
                var jpeg = Picture;
                if (jpeg.Length == 0) continue;
                if (Finish.HasShootingStarEra(vm.Card)) _starScore = await Task.Run(() => ShootingStar.Score(jpeg));
                else if (Finish.HasNewerStar(vm.Card)) _newerStar = await Task.Run(() => ShootingStar.NewerScore(jpeg)) >= ShootingStar.NewerFoilAt;
                if (_list == list) RefreshFinish();
                if (Verdict == Verdict.None) _ = CheckSignedAsync();
            }
        }
        catch (Exception ex) { Log.Error($"Printings of {list.Kept[0].Name}", ex); }
    }
}
