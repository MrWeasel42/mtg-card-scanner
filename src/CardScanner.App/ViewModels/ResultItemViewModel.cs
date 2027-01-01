using System.Collections.ObjectModel;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CardScanner.Core.Vision;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

public enum Verdict { None, TopCorrect, LowerCorrect, NameOnly, NotListed }

/// <summary>One photo's result: the straightened card, the top matches, and the user's verdict.</summary>
public partial class ResultItemViewModel : ObservableObject
{
    private readonly IdentifyViewModel _owner;
    private Bitmap? _fullImage;

    public RecognitionResult? Result { get; }
    public string Photo { get; }
    /// <summary>Order the card came in (1 = first card scanned this session). Shown as "Scan 0001".</summary>
    public int ScanNumber { get; set; }
    public string ScanLabel => ScanNumber > 0 ? $"Scan {ScanNumber:0000}" : Photo;
    /// <summary>When you marked it: the Done tab lists the most recent first.</summary>
    public DateTime? VerifiedAt { get; set; }
    public CandidateViewModel? Chosen => Candidates.FirstOrDefault(c => c.IsChosen);

    /// <summary>Search box: card name (any candidate), set code / name, scan number or photo file name.
    /// Close: names that almost match, for when no card in the list has the text as typed.</summary>
    internal bool MatchesSearch(string query, IReadOnlyCollection<string>? close = null)
    {
        var q = query.Trim();
        if (q.Length == 0) return true;
        if (close is { Count: > 0 }) return Candidates.Any(c => close.Contains(c.Card.Name) || close.Contains(NameSearch.AltOf(c.Card.SetCode, c.Card.CollectorNumber)));
        bool Has(string? s) => s is not null && s.Contains(q, StringComparison.OrdinalIgnoreCase);
        if (Has(Photo) || Has(ScanLabel) || ScanNumber.ToString("0000").Contains(q.TrimStart('#'))) return true;
        var shown = Chosen ?? Top;
        return Candidates.Any(c => Has(c.Card.Name) || NameSearch.CardRank(c.Card.Name, c.Card.SetCode, c.Card.CollectorNumber, q) < NameSearch.NotInName) || Has(shown?.Card.SetCode) || Has(shown?.Card.SetLabel);
    }
    /// <summary>The straightened card as JPEG: from the outline at first, replaced by the overlay-straightened
    /// version once the top match's catalog image is available.</summary>
    private byte[]? _cardJpeg;
    /// <summary>Downsized copy for the list (saves memory).</summary>
    [ObservableProperty] private Bitmap? _cardImage;
    /// <summary>Full-resolution straightened photo, loaded the first time the compare view needs it.</summary>
    public Bitmap? FullImage { get { _fullImage ??= Images.Full(_cardJpeg); Images.Keep(this, ForgetFull, _fullImage); return _fullImage; } }
    public bool Straightened { get; private set; }
    public string? Error { get; }
    public bool HasError => Error is not null;
    public bool HasResult => Result is not null;
    public ObservableCollection<CandidateViewModel> Candidates { get; } = [];
    public CandidateViewModel? Top => Candidates.FirstOrDefault();
    public ObservableCollection<CandidateViewModel> Others { get; } = [];

    public string Notes
    {
        get
        {
            if (Result is null) return "";
            if (_saved) return "";
            var notes = new List<string>();
            if (!Result.CardOutlineFound) notes.Add("Couldn't find the card's edges — used the whole photo. Try a plain, contrasting background.");
            if (Result.UpsideDown) notes.Add("Card was upside down (handled).");
            notes.Add($"{Result.Elapsed.TotalSeconds:0.0} s");
            return string.Join("  ·  ", notes);
        }
    }

    /// <summary>What the scanner read off the card, shown so you can see why it chose what it chose.</summary>
    public string ReadText
    {
        get
        {
            if (Result is null || _saved) return "";
            var name = Result.NameRead is { Length: > 0 } n ? $"“{n}”" : "couldn't read";
            var coll = (_secondLook?.Collector ?? Result.Collector).Raw is { Length: > 0 } c ? $"“{c}”" : "couldn't read";
            var foil = (Result.FoilFromCollector ?? _secondLook?.Collector.Foil) switch { true => " · ★ foil", false => " · • non-foil", _ => "" };
            var border = Result.BorderColor is { } b ? $"   ·   Border: {b}" : "";
            return $"Read name: {name}   ·   Collector line: {coll}{foil}{border}";
        }
    }

    /// <summary>What was read off the card, short: kept with the session, and shown under your photo in the big view.</summary>
    internal CardRead Read => _keptRead ?? (Result is null || _saved ? CardRead.None
        : new(Result.NameRead ?? "", (_secondLook?.Collector ?? Result.Collector).Raw, Result.FoilFromCollector ?? _markFoil));
    private CardRead? _keptRead;
    /// <summary>A saved card was read again: the card stays, but now it's known what is on it.</summary>
    internal void TakeRead(CardRead read)
    {
        _keptRead = read;
        foreach (var c in Candidates) c.FinishChanged();
    }
    internal bool IsSetCode(string code) => _owner.IsSetCode(code);

    /// <summary>Whether the current filter tab shows this result.</summary>
    [ObservableProperty] private bool _isShown = true;

    // ---- Detail check: close-up comparison against each look-alike printing's catalog image ----

    /// <summary>Pinned by the detail check (set symbol, text box, artist line) after the images loaded.</summary>
    private bool _detailPinned;
    private string? _detailNote;
    public string DetailPick { get; private set; } = "";
    public double DetailMargin { get; private set; }

    /// <summary>The small print read again after the card was lined up, when that settled the printing.</summary>
    private SecondLook? _secondLook;
    /// <summary>The promo pack stamp on the lined-up card, when it could be told there.</summary>
    private bool? _stamp;
    /// <summary>The foil shooting star, looked for on the lined-up card.</summary>
    private double _starScore;
    private bool _newerStar, _shimmer;      // the shooting star of newer old-frame foils; rainbow colors in the photo

    /// <summary>Which rules last looked at the photo (see LookAgain).</summary>
    internal int Looked { get; set; } = IdentifyViewModel.LookVersion;
    /// <summary>A second look at a saved card, not on the page (yet): it saves nothing.</summary>
    internal bool Trial { get; set; }
    /// <summary>The new look at this card came in while it was open in the big view.</summary>
    internal ResultItemViewModel? LookedWaiting { get; set; }
    /// <summary>Looked at again, and it doesn't agree with how the card was pinned.</summary>
    internal string? LookNote { get; private set; }
    internal string? PhotoPath => Result?.FilePath ?? PhotoFile;
    internal byte[] Straight => _cardJpeg ?? [];
    internal void CheckSignedSoon() => _ = CheckSignedAsync();

    /// <summary>The new look disagrees with the saved pin: flagged, with the saved printing as the second choice.</summary>
    internal void Disagrees(CardInfo saved, string note)
    {
        LookNote = note;
        if (Top is { } top && saved.Id != top.Card.Id)
        {
            var second = Candidates.FirstOrDefault(c => c.Card.Id == saved.Id) ?? new CandidateViewModel(new Candidate(saved, 0, 0, true, false, false), 2, this);
            Rebuild([top, second, .. Candidates.Where(c => c != top && c.Card.Id != saved.Id)]);
            _ = ShowPicture(Candidates[1]);
        }
        OnPropertyChanged(string.Empty);
    }

    private async Task ShowPicture(CandidateViewModel vm)
    {
        vm.ImagePath ??= await _owner.Thumbs.GetPathAsync(vm.Card);
        await UnpackAsync();
    }

    /// <summary>The printing stands, but the finish it was saved with may be wrong: "Check finish".</summary>
    internal void DoubtFinish(string why) { FinishUnsure = true; FinishNote = why; _owner.ApplyFilter(); }

    public bool IsPinned => LookNote is null && !Searched && PinnedByScan;
    private bool PinnedByScan => Result?.Pinned == true || _secondLook is not null || _detailPinned;
    public string? PinReason => LookNote is not null || Searched ? null : _secondLook is { } look ? look.Reason : Result?.Pinned == true ? Result.PinReason : _detailPinned ? "card details (set symbol, text box, artist line)" : null;
    /// <summary>Pins that lean on more than a printed set code: worth a closer look when spot-checking.</summary>
    public bool IsSoftPin => IsPinned && PinReason is { } r && !r.StartsWith("name + set");
    public string PinText => IsSoftPin ? $"📌 Pinned by {PinReason}" : "📌 Pinned: name + set + number agree";
    public string? FlagReason => Searched ? Verdict == Verdict.None ? "pick the printing of the card you searched for" : null : LookNote ?? (_detailPinned || _secondLook is not null ? null : Result?.FlagReason);
    public bool IsFlagged => FlagReason is not null;

    // ---- Scan session: where the machine sends this card (decided when it was scanned) ----
    public CardScanner.Core.Sorting.BinChoice? Bin { get; set; }
    public string? SessionId { get; set; }
    /// <summary>In a combined session: where the card came from.</summary>
    internal (string Session, int Scan) From { get; set; } = ("", 0);
    /// <summary>Already added to the collection.</summary>
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(CanRemove))] private bool _committed;
    public bool CanRemove => !Committed;
    /// <summary>The straightened picture's file, kept with the session.</summary>
    internal string? CropFile { get; set; }
    /// <summary>The photo of a card that couldn't be read.</summary>
    internal string? PhotoFile { get; set; }
    /// <summary>"Same card as Scan 0012, right before it": maybe scanned twice by accident.</summary>
    [ObservableProperty] private string _twinText = "";
    /// <summary>The photo of the card, as it was cut out.</summary>
    internal byte[] Picture => Result?.CardImageJpeg ?? _cardJpeg ?? [];
    [RelayCommand] private void Remove() => _owner.RemoveCard(this);
    [ObservableProperty] private string _binText = "";
    public string? DetailNote => _detailNote;

    /// <summary>
    /// Once the candidates' catalog images are on disk: compare the photo up close against every printing
    /// of the top card. A clear lead moves that printing to the top; a big lead pins it. Never overrides a
    /// printing pinned by its printed set code and number.
    /// </summary>
    private async Task RunDetailCheckAsync()
    {
        if (Result is null || Top is null || Settled || _secondLook is not null) return;
        var group = Candidates.Where(c => c.Card.Name == Top.Card.Name && c.ImagePath is not null).ToList();
        // Versions that print the same (promo pack, prerelease) look the same up close: the stamp decides, so only one of them takes part.
        var stamp = _stamp ?? Result.Stamp;
        var all = Candidates.Select(c => c.Card).ToList();
        group = [.. group.Where(c => PromoTwin.Version(c.Card, false, all) is not { } plain || c.Card.Id == ((stamp == true ? PromoTwin.Version(c.Card, true, all) : null) ?? plain).Id)];
        if (group.Count == 1 && group[0] != Top && PromoTwin.Same(group[0].Card, Top.Card)) Rebuild([group[0], .. Candidates.Where(c => c != group[0])]);
        var jpeg = _cardJpeg ?? Result.CardImageJpeg;
        // A List reprint is the original plus its symbol: seen or clearly absent, that rules one of them out.
        if (group.Any(c => c.Card.IsListReprint))
        {
            var list = await Task.Run(() => ListSymbol.Score(jpeg));
            if (list < ListSymbol.AbsentBelow || list >= ListSymbol.SeenAt)
                group = group.Where(c => c.Card.IsListReprint == list >= ListSymbol.SeenAt).ToList() is { Count: > 0 } fits ? fits : group;
        }
        if (group.Count == 1 && !Result.Pinned && (stamp is not null || !PromoTwin.Matters(group[0].Card, all)))
        {
            // Everything else is ruled out: enough when it also looks right up close.
            var only = group[0];
            var known = all.Select(c => c.Id).ToHashSet();
            if (_owner.Catalog.PrintingsOf(only.Card.Name).Any(c => !known.Contains(c.Id) && !IsRare(c))) return;
            var close = await Task.Run(() => DetailCompare.Score(jpeg, [(only.Card.Id, only.ImagePath!)]));
            if (Settled || close is not [var one] || one.Score < DetailCompare.OnlyOneAt) return;
            if (only != Top) Rebuild([only, .. Candidates.Where(c => c.Card.Id != only.Card.Id)]);
            _detailPinned = true;
            OnPropertyChanged(string.Empty);
            RefreshFinish();
            _owner.ApplyFilter();
            return;
        }
        if (group.Count < 2) return;
        var scores = await Task.Run(() => DetailCompare.Score(jpeg, group.Select(c => (c.Card.Id, c.ImagePath!))));
        if (scores.Count < 2 || Settled) return;
        var ranked = scores.OrderByDescending(x => x.Score).ToList();
        // Summer Magic is pixel-identical to Revised (and Anthologies to 5th...): a small lead for one of
        // those rare reprints is noise, so the common printing keeps the spot.
        static bool Rare(CandidateViewModel c) => IsRare(c.Card);
        var byId = group.ToDictionary(c => c.Card.Id);
        if (Rare(byId[ranked[0].Id]) && ranked[0].Score - ranked.Skip(1).FirstOrDefault(x => !Rare(byId[x.Id])).Score < DetailCompare.PinMargin)
        {
            var common = ranked.FirstOrDefault(x => !Rare(byId[x.Id]));
            if (common.Id is not null) { ranked.Remove(common); ranked.Insert(0, common); }
        }
        var pick = group.First(c => c.Card.Id == ranked[0].Id);
        // The lead over the printings it could really be; a rare look-alike only has to be behind by a little.
        var rivals = ranked.Skip(1).ToList();
        double likely = rivals.Where(x => !Rare(byId[x.Id])).Select(x => x.Score).DefaultIfEmpty(0).Max(), rare = rivals.Where(x => Rare(byId[x.Id]) && !byId[x.Id].Card.IsSerialized).Select(x => x.Score).DefaultIfEmpty(0).Max();
        DetailMargin = ranked[0].Score - likely;
        bool clear = DetailMargin >= DetailCompare.PinMargin && ranked[0].Score - rare >= DetailCompare.ReorderMargin && ranked[0].Score >= DetailCompare.PinAtLeast;
        DetailPick = $"{pick.Card.SetCode} {pick.Card.CollectorNumber}";
        bool printedPin = Result.Pinned && Result.PinReason?.StartsWith("name + set + number") == true;
        if (printedPin || DetailMargin < DetailCompare.ReorderMargin) return;

        if (pick != Top)
        {
            var order = new List<CandidateViewModel> { pick };
            order.AddRange(Candidates.Where(c => c != pick));
            Rebuild(order);
            _detailNote = $"Close-up check preferred {pick.Card.SetCode.ToUpperInvariant()} #{pick.Card.CollectorNumber} over the picture match.";
        }
        if (clear && !Result.Pinned && await AnotherFitsAsync(name: pick.Card.Name, jpeg, ranked[0].Score)) clear = false;
        if (Settled) return;
        if (clear && !Result.Pinned && (stamp is not null || !PromoTwin.Matters(pick.Card, all))) _detailPinned = true;
        OnPropertyChanged(string.Empty);   // everything about this card may have changed
        RefreshFinish();
        _owner.ApplyFilter();
    }

    /// <summary>Only the best few printings were compared: is there another one that looks (almost) as close?</summary>
    private async Task<bool> AnotherFitsAsync(string name, byte[] jpeg, double score)
    {
        var have = Candidates.Select(c => c.Card.Id).ToHashSet();
        var near = (await Task.Run(() => _owner.ClosestPrintings(name, jpeg, have))).Where(m => m.Similarity >= 0 && !IsRare(m.Card) && !m.Card.IsListReprint).Take(6).ToList();
        var paths = await Task.WhenAll(near.Select(async m => (m.Card.Id, Path: await _owner.Thumbs.GetPathAsync(m.Card))));
        var close = await Task.Run(() => DetailCompare.Score(jpeg, paths.Where(p => p.Path is not null).Select(p => (p.Id, p.Path!))));
        return close.Any(c => c.Score > score - DetailCompare.PinMargin);
    }

    private static bool IsRare(CardInfo c) => c.IsSerialized || c.SetType == "memorabilia" || c.SetCode is "sum" or "ath" or "brb" or "btd" or "dkm" or "ced" or "cei";

    // ---- Every printing of the card, when the right one isn't among the best matches ----
    [ObservableProperty] private bool _allPrintingsShown;
    [ObservableProperty] private string _allPrintingsText = "";
    public bool CanShowAllPrintings => HasResult && !AllPrintingsShown && Top is not null;

    /// <summary>Narrows the printings shown: set code ("HOB", "hob") or part of the set name ("hobbit").
    /// Several at once with commas.</summary>
    [ObservableProperty] private string _printingFilter = "";
    partial void OnPrintingFilterChanged(string value)
    {
        RefilterOthers();
        // searching means "the right one isn't up there": bring in every printing to search through
        if (value.Trim().Length > 0 && !AllPrintingsShown && Top is not null) _ = ShowAllPrintings();
    }

    private static bool PrintingMatches(CardInfo c, string filter)
    {
        var terms = filter.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (terms.Length == 0) return true;
        return terms.Any(t => c.SetCode.Equals(t, StringComparison.OrdinalIgnoreCase)
                              || c.SetName.Contains(t, StringComparison.OrdinalIgnoreCase)
                              || (t.Length >= 2 && c.SetCode.StartsWith(t, StringComparison.OrdinalIgnoreCase))
                              || c.CollectorNumber.Equals(t.TrimStart('#'), StringComparison.OrdinalIgnoreCase));
    }

    private void RefilterOthers()
    {
        Others.Clear();
        foreach (var c in Candidates.Where(c => c.Rank > 1 && PrintingMatches(c.Card, PrintingFilter))) Others.Add(c);
        NoPrintingMatch = Others.Count == 0 && PrintingFilter.Trim().Length > 0;
    }
    [ObservableProperty] private bool _noPrintingMatch;
    partial void OnAllPrintingsShownChanged(bool value) => OnPropertyChanged(nameof(CanShowAllPrintings));

    [RelayCommand]
    private Task ShowAllPrintings() => AddPrintingsAsync(int.MaxValue);

    /// <summary>How many printings a card that isn't certain brings in by itself (a basic land has hundreds).</summary>
    private const int OfferedPrintings = 24;
    private Task? _offered;
    /// <summary>Not certain, or saved without its other choices: its other printings are listed right away, closest look first.</summary>
    internal Task OfferPrintingsAsync() =>
        Result is null || Trial || Settled || AllPrintingsShown || !_owner.HasReader || (IsPinned && !_saved) ? Task.CompletedTask : _offered ??= AddPrintingsAsync(OfferedPrintings);

    private async Task AddPrintingsAsync(int max)
    {
        if (Top?.Card.Name is not { } name || Result is not { } r) return;
        var picture = _cardJpeg ?? r.CardImageJpeg;
        var have = Candidates.Select(c => c.Card.Id).ToHashSet();
        var list = _list;
        var more = await Task.Run(() => _owner.ClosestPrintings(name, picture, have));
        if (_list != list) return;                                            // another card was searched for meanwhile
        var offer = max == int.MaxValue ? more : more.Where(m => m.Similarity > CardScanner.Core.Recognition.Recognizer.OtherBorder).Take(max).ToList();
        bool all = offer.Count == more.Count;
        if (max == int.MaxValue) AllPrintingsShown = true;
        var added = new List<CandidateViewModel>();
        void Append()
        {
            int rank = Candidates.Count + 1;
            foreach (var (c, sim) in offer)
            {
                if (Candidates.Any(x => x.Card.Id == c.Id)) continue;
                var vm = new CandidateViewModel(new Candidate(c, 0, Math.Max(0, sim), true, false, false), rank++, this);
                Candidates.Add(vm);
                if (PrintingMatches(vm.Card, PrintingFilter)) Others.Add(vm);
                added.Add(vm);
            }
            AllPrintingsShown |= all;
            AllPrintingsText = more.Count == 0 ? "That's every printing of this card."
                : all ? $"Every printing of {name} is here, closest look first." : $"The {OfferedPrintings} printings of {name} that look most like your photo are here.";
            NoPrintingMatch = Others.Count == 0 && PrintingFilter.Trim().Length > 0;
            if (_owner.Compare is { } open && open.Item == this) open.MoreOptions();
        }
        async Task Pictures(CandidateViewModel vm)
        {
            try
            {
                vm.ImagePath ??= await _owner.Thumbs.GetPathAsync(vm.Card);
                await UnpackAsync();
            }
            catch (Exception ex) { Log.Error($"Printing picture {vm.Card.Id}", ex); }
        }
        if (_owner.Compare?.Item == this || max == int.MaxValue)            // you're looking at the list: nothing in it moves
        {
            Append();
            foreach (var vm in added) await Pictures(vm);
            return;
        }
        var paths = new Dictionary<string, string>();
        foreach (var c in Candidates.Where(c => c.ImagePath is not null && c.Card.Name == name)) paths[c.Card.Id] = c.ImagePath!;
        foreach (var (id, path) in await Task.WhenAll(offer.Select(async m => (m.Card.Id, Path: await _owner.Thumbs.GetPathAsync(m.Card)))))
            if (path is not null) paths[id] = path;
        var close = await Task.Run(() => DetailCompare.Score(picture, paths.Select(p => (p.Key, p.Value))).ToDictionary(x => x.Id, x => x.Score));
        var sims = more.ToDictionary(m => m.Card.Id, m => (double)m.Similarity);
        double Closeness(CandidateViewModel c) => close.GetValueOrDefault(c.Card.Id) + .5 * sims.GetValueOrDefault(c.Card.Id, c.Source.ImageSimilarity);
        if (_list != list) return;
        Append();
        foreach (var vm in added) { vm.ImagePath = paths.GetValueOrDefault(vm.Card.Id); await Pictures(vm); }
        // Answered or opened big meanwhile: only the end of the list changed.
        if (Settled || _list != list || _owner.Compare?.Item == this || Top is not { } top) return;
        // the versions that print the same stay next to the best match
        Rebuild([top, .. Candidates.Skip(1).OrderByDescending(c => PromoTwin.Same(c.Card, top.Card)).ThenByDescending(c => c.Card.Name == name).ThenByDescending(Closeness)]);
        OnPropertyChanged(string.Empty);
    }

    /// <summary>Re-number the candidates in a new order, keeping their pictures.</summary>
    private void Rebuild(List<CandidateViewModel> order)
    {
        var old = order.ToList();
        Candidates.Clear(); Others.Clear();
        int rank = 1;
        foreach (var o in old)
        {
            var vm = new CandidateViewModel(o.Source, rank++, this) { ImagePath = o.ImagePath, Thumbnail = o.Thumbnail };
            Candidates.Add(vm);
            if (vm.Rank > 1 && PrintingMatches(vm.Card, PrintingFilter)) Others.Add(vm);
        }
    }

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(VerdictText), nameof(IsReviewed), nameof(VerdictBrush))]
    private Verdict _verdict;

    public bool IsReviewed => Verdict != Verdict.None;

    public IBrush VerdictBrush => Verdict switch
    {
        Verdict.TopCorrect => new SolidColorBrush(Color.Parse("#22C55E")),
        Verdict.LowerCorrect => new SolidColorBrush(Color.Parse("#F5B942")),
        Verdict.NameOnly => new SolidColorBrush(Color.Parse("#FB923C")),
        Verdict.NotListed => new SolidColorBrush(Color.Parse("#F87171")),
        _ => Brushes.Transparent,
    };

    public string VerdictText => Verdict switch
    {
        Verdict.TopCorrect => "✓ Exact printing was the top match",
        Verdict.LowerCorrect when Searched => "✓ The card you searched for",
        Verdict.LowerCorrect when Candidates.Count > 0 && Candidates[0].IsChosen => "✓ The printing you picked",
        Verdict.LowerCorrect => $"✓ Exact printing was #{Candidates.ToList().FindIndex(c => c.IsChosen) + 1}",
        Verdict.NameOnly => "≈ Right card, wrong printing",
        Verdict.NotListed => "✗ Wrong card",
        _ => "",
    };

    public ResultItemViewModel(RecognitionResult result, IdentifyViewModel owner)
    {
        _owner = owner;
        Result = result;
        Photo = string.IsNullOrEmpty(result.Folder) ? result.Source : $"{result.Folder} / {result.Source}";
        _cardJpeg = result.CardImageJpeg;
        int rank = 1;
        foreach (var c in result.Candidates)
        {
            var vm = new CandidateViewModel(c, rank++, this);
            Candidates.Add(vm);
            if (vm.Rank > 1) Others.Add(vm);
        }
        RefreshFinish();
    }

    // ---- Finish (foil / non-foil / etched) for the printing currently selected ----

    private bool _finishByUser, _settingFinish;
    private int _lastRank;

    /// <summary>The printing this result currently stands for: the one you picked, else the top match.</summary>
    public CardInfo? SelectedCard => (Candidates.FirstOrDefault(c => c.IsChosen) ?? Top)?.Card;

    [ObservableProperty] private IReadOnlyList<Finish.Option> _finishOptions = [];
    [ObservableProperty] private Finish.Option? _selectedFinish;
    [ObservableProperty] private string _finishNote = "";
    [ObservableProperty] private bool _finishUnsure;
    public string FinishDetectedKey { get; private set; } = "";
    public string FinishReason { get; private set; } = "";
    public bool HasFinishChoice => FinishOptions.Count > 1;

    /// <summary>The photo itself couldn't show the finish (before any "assume non-foil" setting).</summary>
    private bool _photoUnsure;

    internal void RefreshFinish()
    {
        if (SelectedCard is not { } card) return;
        var keep = _finishByUser ? SelectedFinish?.Key : null;
        bool? foilMark = Result?.FoilFromCollector ?? _markFoil;
        var (key, reason, sure) = Finish.Detect(card, foilMark, Result is null || _saved ? null : Math.Max(Result.ShootingStarScore, _starScore), _newerStar, _shimmer);
        if (_markFoil is { } m && Result?.FoilFromCollector is null && sure)
            reason = m ? "★ found in the photo" : "• found in the photo";
        var options = Finish.OptionsFor(card);
        _photoUnsure = !sure && options.Count > 1;
        if (_photoUnsure && !_shimmer && _owner.AssumeNonFoil && options.Any(o => o.Key == "nonfoil"))
        {
            key = "nonfoil"; reason = "assumed non-foil (setting)"; sure = true;
        }
        FinishDetectedKey = key; FinishReason = reason;
        _settingFinish = true;
        FinishOptions = options;
        SelectedFinish = FinishOptions.FirstOrDefault(o => o.Key == keep) ?? FinishOptions.FirstOrDefault(o => o.Key == key);
        _settingFinish = false;
        FinishUnsure = !sure && FinishOptions.Count > 1 && !_finishByUser;
        FinishNote = FinishOptions.Count <= 1 ? $"({reason})" : sure ? $"detected: {reason}" : reason;
        OnPropertyChanged(nameof(HasFinishChoice));
        foreach (var c in Candidates) c.FinishChanged();                      // the mark may have been read meanwhile
    }

    /// <summary>The finish picked on the phone while scanning: counts like one you set here.</summary>
    internal void SetFinish(Finish.Option finish, string note = "set on the phone")
    {
        _finishByUser = true;
        _settingFinish = true;
        SelectedFinish = finish;
        _settingFinish = false;
        FinishUnsure = false;
        FinishNote = finish.Key == FinishDetectedKey ? $"detected: {FinishReason}" : note;
    }

    // ---- Condition: set by hand, NM unless you say otherwise. Doesn't count as verifying the card. ----
    public IReadOnlyList<string> Conditions => ConditionList;
    public static readonly IReadOnlyList<string> ConditionList = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
    public static string ConditionCode(string c) => c switch
    {
        "Lightly Played" => "LP", "Moderately Played" => "MP", "Heavily Played" => "HP", "Damaged" => "DMG", _ => "NM",
    };
    [ObservableProperty] private string _condition = "Near Mint";
    /// <summary>The condition picked on the phone while scanning; null = the session's default.</summary>
    internal string? PhoneCondition { get; set; }
    /// <summary>Held up to the phone's camera, not run through the sorter: it has no bin.</summary>
    internal bool FromPhone { get; set; }
    /// <summary>Asked for with "another copy" on the phone. Null = not known.</summary>
    internal bool? Copy { get; set; }
    /// <summary>Needed a look when it came in (not sure of the printing or the finish).</summary>
    internal bool NeedsLook { get; set; }
    [ObservableProperty] private bool _altered;
    [ObservableProperty] private bool _misprint;
    /// <summary>A proxy, not the real card: it goes to My proxies, never into the collection.</summary>
    [ObservableProperty] private bool _proxy;
    [ObservableProperty] private bool _signed;
    /// <summary>Who signed it: the artist or anyone else. Only counts while Signed is ticked.</summary>
    [ObservableProperty] private string _signedBy = "";
    partial void OnConditionChanged(string value) { RecordIfVerified(); OnPropertyChanged(nameof(HasWearSuggestion)); }
    partial void OnAlteredChanged(bool value) => RecordIfVerified();
    partial void OnMisprintChanged(bool value) => RecordIfVerified();
    partial void OnProxyChanged(bool value) { if (!_opening) _owner.SessionCardsChanged(); }
    partial void OnSignedChanged(bool value) { if (_opening) return; _owner.SessionCardsChanged(); OnPropertyChanged(nameof(AskSigned)); }
    partial void OnSignedByChanged(string value) { if (!_opening) _owner.SessionCardsChanged(); }
    private void RecordIfVerified()
    {
        if (_opening) return;
        _owner.SessionCardsChanged();
        if (Verdict != Verdict.None) _owner.Record(this, _lastRank);
    }

    /// <summary>The printing on screen for this card: what you picked, or the top match.</summary>
    public CardInfo? ShownCard => (Chosen ?? Top)?.Card;
    /// <summary>The bin setup of the session it was scanned in: its run options can change the price.</summary>
    internal CardScanner.Core.Sorting.BinSetup? Setup { get; set; }
    /// <summary>What the card counts as: the market price, or the session's stand-in when there is none, less for a
    /// worn card if the session prices by condition. Bins, filters, exports and the collection all use this.</summary>
    public decimal? Price => ShownCard is null ? null : CardScanner.Core.Sorting.RunOptions.Price(Setup, MarketPrice, Condition).Price;
    /// <summary>Market price of that printing in the finish set for this card.</summary>
    public decimal? MarketPrice => Prices?.Marked(SelectedFinish?.Key);

    private CardScanner.Core.Prices.PriceSnapshot? _prices;
    private string _pricesFor = "";
    /// <summary>Every seller's price for the printing on screen, as they were when it was first shown.</summary>
    public CardScanner.Core.Prices.PriceSnapshot? Prices
    {
        get
        {
            if (ShownCard is not { } c) return null;
            if (_pricesFor != c.Id) (_prices, _pricesFor) = (_owner.PricesOf(c), c.Id);
            return _prices;
        }
    }
    /// <summary>A price just arrived: read them again.</summary>
    internal void ForgetPrices() => _pricesFor = "";

    partial void OnSelectedFinishChanged(Finish.Option? value)
    {
        foreach (var c in Candidates) c.FinishChanged();                      // the price shown is that finish's
        if (_settingFinish || value is null) return;
        _finishByUser = true;
        FinishUnsure = false;
        _owner.ApplyFilter();
        FinishNote = value.Key == FinishDetectedKey ? $"detected: {FinishReason}" : "set by you";
        if (Verdict != Verdict.None) _owner.Record(this, _lastRank);   // keep the log up to date
    }

    private ResultItemViewModel(string photo, string error, IdentifyViewModel owner)
    {
        _owner = owner;
        Photo = photo;
        Error = error;
    }

    /// <summary>Being filled in from a saved session: nothing to save or log yet.</summary>
    private bool _opening;
    /// <summary>Opened again from a saved session: what was settled then isn't worked out anew.</summary>
    private bool _saved;

    /// <summary>A card of a saved session, as it was left: its picture, printing, finish, answer and the rest.</summary>
    internal static ResultItemViewModel FromSession(SessionCard c, byte[] picture, string? cropFile, string? photo, IEnumerable<CardInfo> others, IdentifyViewModel owner)
    {
        ResultItemViewModel item;
        if (c.Card is not { } card)
            item = new ResultItemViewModel($"Scan {c.Scan:0000}", "This card couldn't be read.", owner) { _cardJpeg = picture, PhotoFile = photo };
        else
        {
            bool finishOnly = c.Why == IdentifyViewModel.FoilOrNot;
            item = new ResultItemViewModel(new RecognitionResult
            {
                Source = Path.GetFileName(photo ?? cropFile ?? ""), FilePath = photo, CardImageJpeg = picture, CardOutlineFound = true, UpsideDown = false, Elapsed = TimeSpan.Zero,
                Pinned = !c.Flagged || finishOnly, PinReason = !c.Flagged || finishOnly ? "name + set + number, when it was scanned" : null,
                FlagReason = c.Flagged && !finishOnly ? c.Why.Length > 0 ? c.Why : "not sure of the printing" : null,
                Candidates = [.. others.Prepend(card).Select(k => new Candidate(k, 0, 0, true, false, false))],
            }, owner);
        }
        item._opening = item._saved = true;
        item.ScanNumber = c.Scan;
        item.From = (c.FromSession, c.FromScan);
        item.Looked = c.Looked;
        item._keptRead = c.Read;
        (item.CropFile, item.Committed, item.NeedsLook, item.Copy) = (cropFile, c.Committed, c.Flagged, c.Copy);
        (item.Condition, item.Altered, item.Misprint, item.Proxy, item.Signed, item.SignedBy) = (c.Condition, c.Altered, c.Misprint, c.Proxy, c.Signed, c.SignedBy);
        if (item.Result is not null)
        {
            var (verdict, rank) = c.Verdict switch { "ok" => (Verdict.TopCorrect, 1), "picked" => (Verdict.LowerCorrect, 1), "notlisted" => (Verdict.NameOnly, -1), "wrong" => (Verdict.NotListed, 0), _ => (Verdict.None, 0) };
            item.Restore(new Answer(verdict, rank == 1 ? item.Top : null, rank, null, c.Finish, c.Why != IdentifyViewModel.FoilOrNot));
            if (item._finishByUser && item.HasFinishChoice) item.FinishNote = "as it was saved";              // by the scanner or by you: that isn't kept
        }
        item._opening = false;
        return item;
    }

    public static ResultItemViewModel Failed(string photo, string error, IdentifyViewModel owner) => new(photo, error, owner);

    /// <summary>Downloads the candidates' pictures, then straightens the crop and runs the ★/• and card-detail
    /// checks (they can pin the card or settle its finish). Runs once; calling it again returns the same task, so a
    /// session scan can wait for it before the card's bin is chosen.</summary>
    public Task LoadThumbnailsAsync(ThumbnailCache cache) => _loadTask ??= LoadCoreAsync(cache);
    private Task? _loadTask;

    private async Task LoadCoreAsync(ThumbnailCache cache)
    {
        async Task GetAsync(CandidateViewModel c) { c.ImagePath = await cache.GetPathAsync(c.Card); _ = UnpackAsync(); }
        // The best match first: lining the photo up only needs that one, while the others are still on their way
        var all = Candidates.Select(GetAsync).ToList();
        if (_saved) await Task.WhenAll(all);
        else if (all.Count > 0) await all[0];
        if (_saved)
        {
            try { await StraightenSavedAsync(); }
            catch (Exception ex) { Log.Error($"Straighten {Photo}", ex); }
            if (!IsPinned) _ = OfferPrintingsAsync();
            return;
        }
        try { await StraightenAsync(); }
        catch (Exception ex) { Log.Error($"Straighten {Photo}", ex); }
        try { await CheckStarAsync(); }
        catch (Exception ex) { Log.Error($"Star check {Photo}", ex); }
        await Task.WhenAll(all);
        try { await RunDetailCheckAsync(); }
        catch (Exception ex) { Log.Error($"Detail check {Photo}", ex); }
        try { await CheckDateAsync(); }
        catch (Exception ex) { Log.Error($"Date stamp check {Photo}", ex); }
        try { await CheckShimmerAsync(); }
        catch (Exception ex) { Log.Error($"Shimmer check {Photo}", ex); }
        _ = OfferPrintingsAsync();                                            // (sorting doesn't wait for it)
        if (!Trial) _ = CheckSignedAsync();                                   // only a hint: sorting doesn't wait for it
    }

    /// <summary>The text reader missed the ★ / • : look for the mark itself in the straightened photo.</summary>
    private bool? _markFoil;
    private async Task CheckStarAsync()
    {
        if (Result is null || Result.FoilFromCollector is not null || _markFoil is not null || !_photoUnsure) return;
        var jpeg = _cardJpeg ?? Result.CardImageJpeg;
        if (jpeg.Length == 0) return;
        var score = await Task.Run(() => StarMark.Score(jpeg));
        if (StarMark.Read(score, Result.Collector.MaybeDot || _secondLook?.Collector.MaybeDot == true,
                Result.Collector.MaybeStar || _secondLook?.Collector.MaybeStar == true) is not { } foil) return;
        _markFoil = foil;
        RefreshFinish();
        _owner.ApplyFilter();
    }

    /// <summary>The prerelease version prints the same as the regular one, plus a gold date on the picture. It only comes in foil.</summary>
    private async Task CheckDateAsync()
    {
        if (Settled || !Straightened || _cardJpeg is not { } jpeg || Top is not { ImagePath: { } regular } top) return;
        if (SelectedFinish?.Key == "nonfoil" && !_photoUnsure) return;
        if (PromoTwin.Dated(top.Card, Candidates.Select(c => c.Card)) is not { } card || Candidates.First(c => c.Card.Id == card.Id) is not { ImagePath: { } dated } pick) return;
        int.TryParse(card.ReleasedAt.AsSpan(0, Math.Min(4, card.ReleasedAt.Length)), out int year);
        if (!await Task.Run(() => DateStamp.Seen(jpeg, regular, dated, year)) || Settled || Top != top) return;
        if (IsPinned || Result?.StampDoubt == true) ApplySecondLook(new SecondLook(card, _secondLook?.Collector ?? Result!.Collector) { Reason = SecondLook.PinReasonDate });
        else Rebuild([pick, .. Candidates.Where(c => c != pick)]);
        RefreshFinish();
        _owner.ApplyFilter();
    }

    /// <summary>No mark could be read: strong rainbow colors in the photo make foil the likely answer. You still get asked.</summary>
    private async Task CheckShimmerAsync()
    {
        if (Result is null || !_photoUnsure || _shimmer || !Straightened || _cardJpeg is not { } jpeg || Top?.ImagePath is not { } print) return;
        if (await Task.Run(() => Shimmer.Score(jpeg, print)) < Shimmer.FoilAt) return;
        _shimmer = true;
        RefreshFinish();
        _owner.ApplyFilter();
    }

    /// <summary>A saved card whose crop was never straightened (it was too far off for the version it was scanned with). Only the
    /// picture changes. Not when the answer was that none of the printings is right: there's nothing to line it up with.</summary>
    private async Task StraightenSavedAsync()
    {
        if (CropFile is not { } crop || crop.EndsWith("_straightened.jpg", StringComparison.OrdinalIgnoreCase) || Verdict is Verdict.NotListed or Verdict.NameOnly) return;
        if (PhotoPath is not { } photo || !File.Exists(photo) || (Chosen ?? Top)?.ImagePath is not { } print) return;
        if (await Task.Run(() => CardScanner.Core.Recognition.Recognizer.StraightenPicture(photo, print)) is { } jpeg && _owner.Results.Contains(this)) ShowStraightened(jpeg);
    }

    private void ShowStraightened(byte[] jpeg)
    {
        _cardJpeg = jpeg;
        Straightened = true;
        PhotoChanged();
        _owner.SaveStraightenedCrop(this, jpeg);
    }

    /// <summary>Line the photo up with the top match's catalog image to get a properly square crop.</summary>
    private async Task StraightenAsync()
    {
        if (Result is null || Top?.ImagePath is not { } refPath) return;
        var r = Result;
        var done = await Task.Run(() => _owner.Straighten(r, refPath));
        if (done is not var (jpeg, look, stamp)) return;
        _stamp = stamp;
        ShowStraightened(jpeg);
        if (Top is { } t && Finish.HasShootingStarEra(t.Card))
        {
            _starScore = await Task.Run(() => ShootingStar.Score(jpeg));
            RefreshFinish();
        }
        else if (Top is { } newer && Finish.HasNewerStar(newer.Card))
        {
            _newerStar = await Task.Run(() => ShootingStar.NewerScore(jpeg)) >= ShootingStar.NewerFoilAt;
            RefreshFinish();
        }
        if (look is not null) ApplySecondLook(look);
    }

    /// <summary>The set code and number read this time: that printing goes on top and is pinned.</summary>
    internal void ApplySecondLook(SecondLook look)
    {
        if (Settled || Candidates.FirstOrDefault(c => c.Card.Id == look.Card.Id) is not { } pick) return;
        _secondLook = look;
        if (pick != Top) Rebuild([pick, .. Candidates.Where(c => c != pick)]);
        _markFoil ??= look.Collector.Foil;
        OnPropertyChanged(string.Empty);   // everything about this card may have changed
        RefreshFinish();
        _owner.ApplyFilter();
    }

    /// <summary>The card's answer as it was before the last one, for Undo.</summary>
    internal sealed record Answer(Verdict Verdict, CandidateViewModel? Chosen, int Rank, DateTime? At, string? Finish, bool FinishByUser, ShownList? List = null);

    internal Answer CurrentAnswer => new(Verdict, Chosen, _lastRank, VerifiedAt, SelectedFinish?.Key, _finishByUser, _list);

    /// <summary>Undo: back to an earlier answer (or to none at all, so the card waits for review again).</summary>
    internal void Restore(Answer a)
    {
        Find = null;
        _beforeWrong = null;
        if (a.List is { } list && list != _list) ShowList(list);
        foreach (var c in Candidates) c.IsChosen = c == a.Chosen;
        Verdict = a.Verdict;
        VerifiedAt = a.At;
        _lastRank = a.Rank;
        _finishByUser = false;
        RefreshFinish();
        if (a.FinishByUser && FinishOptions.FirstOrDefault(o => o.Key == a.Finish) is { } finish)
        {
            _settingFinish = true;
            SelectedFinish = finish;
            _settingFinish = false;
            _finishByUser = true;
            FinishUnsure = false;
            FinishNote = finish.Key == FinishDetectedKey ? $"detected: {FinishReason}" : "set by you";
        }
        OnPropertyChanged(nameof(VerdictText));
    }

    // ---- Signature hint: pen marks the clean print doesn't have? The card then waits in "To verify", and only you can
    // tick Signed. One photo at a time, so a big batch doesn't slow the card reader down.
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(AskSigned))]
    private bool _looksSigned;
    public bool AskSigned => LooksSigned && !Signed;
    private static readonly SemaphoreSlim SignedGate = new(1);

    [RelayCommand] private void MarkSigned() => Signed = true;

    private async Task CheckSignedAsync()
    {
        if (Result is not { } r || Top?.ImagePath is not { } print) return;
        var jpeg = _cardJpeg ?? r.CardImageJpeg;
        if (jpeg.Length == 0) return;
        await SignedGate.WaitAsync();
        try { if ((await Task.Run(() => SignatureHint.Of(jpeg, print))).Signed) ShowLooksSigned(); }
        catch (Exception ex) { Log.Error($"Signature hint {Photo}", ex); }
        finally { SignedGate.Release(); }
    }

    internal void ShowLooksSigned() { LooksSigned = true; _owner.ApplyFilter(); }

    // ---- Condition hint: does the photo show worn edges? (a hint, not a grade)
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(HasWearSuggestion), nameof(WearSuggestionText))]
    private WearHintResult? _wear;
    public bool HasWearSuggestion => Wear?.Condition is { } c && c != Condition;
    public string WearSuggestionText => $"Use {Wear?.Condition}";

    [RelayCommand]
    private async Task CheckWear()
    {
        if (Result is null) return;
        if (!Result.CardOutlineFound) { Wear = new("Couldn't find the card's edges in the photo.", null, null); return; }
        var jpeg = Result.CardImageJpeg;
        try { Wear = await Task.Run(() => WearHint.Of(jpeg)); }
        catch (Exception ex) { Log.Error($"Condition hint {Photo}", ex); Wear = new("Couldn't check this photo.", null, null); }
    }

    [RelayCommand] private void UseWear() { if (Wear?.Condition is { } c) Condition = c; }

    internal void Choose(CandidateViewModel? chosen, Verdict? verdict = null)
    {
        Find = null;
        Mark(chosen, verdict);
    }

    private void Mark(CandidateViewModel? chosen, Verdict? verdict = null)
    {
        _owner.RememberAnswer(this);
        _beforeWrong = null;
        foreach (var c in Candidates) c.IsChosen = c == chosen;
        VerifiedAt = DateTime.Now;
        Verdict = verdict ?? (chosen is null ? Verdict.NotListed : chosen.Rank == 1 && !Searched ? Verdict.TopCorrect : Verdict.LowerCorrect);
        OnPropertyChanged(nameof(VerdictText));
        if (Searched) { OnPropertyChanged(nameof(FlagReason)); OnPropertyChanged(nameof(IsFlagged)); }
        int rank = Verdict switch { Verdict.NameOnly => -1, _ => chosen?.Rank ?? 0 };
        _lastRank = rank;
        RefreshFinish();
        _owner.Record(this, rank);
    }

    internal void OpenCompare(CandidateViewModel candidate) => _owner.OpenCompare(this, candidate);

    [RelayCommand] private void MarkTopCorrect() => Choose(Top);
    [RelayCommand] private void MarkNameOnly() => Choose(null, Verdict.NameOnly);
    /// <summary>"Wrong card": marked wrong, and asks which card it is.</summary>
    [RelayCommand] private void MarkNotListed() => OpenFind();
    [RelayCommand] private void Compare() { if (Top is { } t) OpenCompare(t); }
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(FlipLabel))]
    private bool _isFlipping;

    public string FlipLabel => IsFlipping ? "↻ Flipping…" : "↻ Flip";

    /// <summary>Re-identify turned around. Takes a few seconds, so show it's working and ignore extra clicks.</summary>
    [RelayCommand]
    private async Task Flip()
    {
        if (IsFlipping) return;
        IsFlipping = true;
        try { await _owner.FlipAsync(this); }
        finally { IsFlipping = false; }
    }

    /// <summary>True if the user turned this card around with the Flip button.</summary>
    public bool WasFlipped { get; init; }
    public bool CanFlip => Result?.FilePath is not null;
}

public partial class CandidateViewModel(Candidate candidate, int rank, ResultItemViewModel owner) : ObservableObject
{
    public Candidate Source { get; } = candidate;
    private Bitmap? _fullImage;

    public ResultItemViewModel Owner { get; } = owner;
    public CardInfo Card { get; } = candidate.Card;
    public int Rank { get; } = rank;
    public string Name => Card.Name;
    public string SetLabel => Card.SetLabel;
    public string Rarity => Card.RarityLabel;
    public bool HasRarity => Rarity.Length > 0;
    public IBrush RarityBackground => RarityStyle.Background(Card.Rarity);
    public IBrush RarityForeground => RarityStyle.Foreground(Card.Rarity);
    public IBrush RarityBorder => RarityStyle.Border(Card.Rarity);
    public string Extra
    {
        get
        {
            var parts = new List<string>();
            if (Card.IsListReprint) parts.Add("The List");
            if (FinishKey != "nonfoil" && !string.IsNullOrEmpty(Card.SpecialFoil)) parts.Add(Card.SpecialFoil);
            if (Card.PromoTypes.Contains("prerelease")) parts.Add("Prerelease");
            if (Card.PromoTypes.Contains("promopack")) parts.Add("Promo pack");
            parts.Add(FinishKey switch
            {
                "foil" when Card.PriceUsdFoil is { } f => $"${f:0.00} foil",
                "etched" when Card.PriceUsdEtched is { } e => $"${e:0.00} etched",
                "nonfoil" when Card.PriceUsd is { } p => $"${p:0.00}",
                "nonfoil" => Card.BestPriceText ?? "no price",
                var k => Card.PriceUsd is { } p ? $"no {k} price, ${p:0.00} non-foil" : Card.BestPriceText ?? "no price",
            });
            return string.Join(" · ", parts);
        }
    }
    /// <summary>The finish set for the card, or the first one this printing was made in.</summary>
    private string FinishKey
    {
        get
        {
            var made = Finish.OptionsFor(Card);
            return Owner.SelectedFinish is { } f && made.Any(o => o.Key == f.Key) ? f.Key : made.FirstOrDefault()?.Key ?? "nonfoil";
        }
    }
    internal void FinishChanged() { OnPropertyChanged(nameof(Extra)); OnPropertyChanged(nameof(ReadBack)); }

    /// <summary>What was read off your card, line for line next to this printing. Null when nothing was kept.</summary>
    public ReadBack? ReadBack => ReadBack.Of(Owner.Read, Card, FinishKey, Owner.IsSetCode);
    public string ScoreText
    {
        get
        {
            var why = new List<string>();
            if (candidate.NameMatched) why.Add("name");
            if (candidate.SetMatched) why.Add("set");
            if (candidate.NumberMatched) why.Add("number");
            var matched = why.Count > 0 ? $"matched {string.Join(" + ", why)} · " : "";
            // (a session opened again doesn't know how close the picture was)
            return candidate.ImageSimilarity > 0 ? $"{matched}picture {candidate.ImageSimilarity * 100:0}%" : matched.TrimEnd(' ', '·');
        }
    }

    public string? ImagePath { get; set; }
    public Bitmap? FullImage { get { _fullImage ??= Images.FullFromFile(ImagePath); Images.Keep(this, () => _fullImage = null, _fullImage); return _fullImage; } }

    [ObservableProperty] private Bitmap? _thumbnail;
    [ObservableProperty] private bool _isChosen;

    [RelayCommand] private void Pick() => Owner.Choose(this);
    [RelayCommand] private void Compare() => Owner.OpenCompare(this);
}

/// <summary>Helpers for decoding images at the right size.</summary>
internal static class Images
{
    internal static long Size(Bitmap? b) => b is null ? 0 : 4L * b.PixelSize.Width * b.PixelSize.Height;

    // ---- the big pictures: only the last few looked at stay unpacked
    private const int Big = 12;
    private static readonly List<(object Of, Action Forget, long Size)> Recent = [];

    /// <summary>This one was just looked at; the one looked at longest ago is let go. (UI thread.)</summary>
    internal static void Keep(object of, Action forget, Bitmap? full)
    {
        if (full is null) return;
        int i = Recent.FindIndex(r => ReferenceEquals(r.Of, of));
        if (i >= 0) Recent.RemoveAt(i);
        Recent.Add((of, forget, Size(full)));
        if (Recent.Count <= Big) return;
        var old = Recent[0];
        Recent.RemoveAt(0);
        old.Forget();
        Dropped(old.Size);
    }

    // ---- pictures nobody shows any more: .NET doesn't see how big they are, so it would leave them in memory for a long time
    private const long Much = 128L << 20;
    private static long _dropped;

    internal static void Dropped(long bytes)
    {
        if (bytes == 0 || Interlocked.Add(ref _dropped, bytes) < Much) return;
        Interlocked.Exchange(ref _dropped, 0);
        // a moment later, when the page has let go of them
        _ = Task.Delay(500).ContinueWith(_ => GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, blocking: false), TaskScheduler.Default);
    }

    public static Bitmap? Small(byte[]? bytes, int width)
    {
        if (bytes is null) return null;
        try { return Bitmap.DecodeToWidth(new MemoryStream(bytes), width, BitmapInterpolationMode.HighQuality); }
        catch { return null; }
    }

    public static Bitmap? Full(byte[]? bytes)
    {
        if (bytes is null) return null;
        try { return new Bitmap(new MemoryStream(bytes)); } catch { return null; }
    }

    public static Bitmap? SmallFromFile(string? path, int width)
    {
        if (path is null) return null;
        try { using var fs = File.OpenRead(path); return Bitmap.DecodeToWidth(fs, width, BitmapInterpolationMode.HighQuality); }
        catch { return null; }
    }

    public static Bitmap? FullFromFile(string? path)
    {
        if (path is null) return null;
        try { return new Bitmap(path); } catch { return null; }
    }
}
