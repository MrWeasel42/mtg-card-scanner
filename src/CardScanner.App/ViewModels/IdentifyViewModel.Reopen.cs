using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using CardScanner.Core.Vision;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>Taking cards back out of a scan (with Undo), and opening a saved session again to check, fix or remove its cards.
/// An opened session is in the same state as one that was just stopped: review, then Finish.</summary>
public partial class IdentifyViewModel
{
    /// <summary>The open session is an old one, opened again.</summary>
    private bool _reopened;
    /// <summary>The session that just finished, while its cards are still on the page.</summary>
    private SessionRecord? _finished;
    /// <summary>The last card the phone added.</summary>
    private ResultItemViewModel? _lastItem;

    /// <summary>Set by the main window: opens the page with every past session.</summary>
    public Action? RequestHistory { get; set; }
    [RelayCommand] private void OpenHistory() => RequestHistory?.Invoke();

    private static bool IsBasic(CardInfo c) => c.TypeLine.StartsWith("Basic ", StringComparison.Ordinal);

    // ---- removing a card ----
    internal sealed record RemovedCard(ResultItemViewModel Item, int At, int InSession, (string Key, string File)? Phone);

    /// <summary>Takes a card off the list and out of its session, so it's never added to the collection. Undo puts it back.
    /// A card that is in the collection already stays: it is removed there.</summary>
    internal void RemoveCard(ResultItemViewModel item)
    {
        if (item.Committed || !Results.Contains(item)) return;
        if (Compare is { } open && open.Item == item)
        {
            AdvanceCompare(open);
            _history.Remove(item);
            if (Compare?.Item == item) Compare = null;
        }
        _answers.Push(new UndoStep([], TakeOut(item)));
        UndoChanged();
        UpdateScore();
        RewriteFinished();
    }

    private RemovedCard TakeOut(ResultItemViewModel item)
    {
        var phone = _phoneItems.FirstOrDefault(p => ReferenceEquals(p.Value.Item, item));
        var gone = new RemovedCard(item, Results.IndexOf(item), _sessionItems.IndexOf(item), phone.Key is null ? null : (phone.Key, phone.Value.File));
        if (phone.Key is not null) _phoneItems.Remove(phone.Key);
        if (gone.InSession >= 0) _sessionItems.RemoveAt(gone.InSession);
        ShiftEmptied(gone.InSession, -1);
        if (ReferenceEquals(_lastItem, item)) { _lastItem = null; _lastCardId = null; }       // laid down again, it counts
        Results.Remove(item);
        SessionSizeChanged(gone.InSession);
        return gone;
    }

    private void PutBack(RemovedCard gone)
    {
        if (gone.InSession >= 0)
        {
            int at = Math.Min(gone.InSession, _sessionItems.Count);
            ShiftEmptied(at, +1);
            _sessionItems.Insert(at, gone.Item);
        }
        if (gone.Phone is { } p) _phoneItems[p.Key] = (gone.Item, p.File);
        Results.Insert(Math.Clamp(gone.At, 0, Results.Count), gone.Item);
        SessionSizeChanged(gone.InSession);
        UpdateScore();
        RewriteFinished();
    }

    /// <summary>"Emptied" remembers how many cards there were: keep it pointing at the same card.</summary>
    private void ShiftEmptied(int at, int by)
    {
        if (at < 0 || _session is null) return;
        foreach (var (bin, count) in _session.Emptied.ToList())
            if (count > at) _session.Emptied[bin] = count + by;
    }

    private void SessionSizeChanged(int at)
    {
        if (at < 0) return;
        if (_session is not null) _session.Cards = _sessionItems.Count;
        Recount();
        SaveSessionCards();              // now, and also when that was the last card
    }

    /// <summary>The session was finished already: its count and CSVs follow.</summary>
    private void RewriteFinished()
    {
        if (_session is not null || _finished is not { } s || !Directory.Exists(_sessionDir)) return;
        _session = s;
        s.Cards = _sessionItems.Count;
        try { if (s.Catalog) WriteExports(_sessionItems, _sessionDir, s); Recount(); }
        finally { _session = null; }
    }

    /// <summary>A clearer picture of the card before it: takes that one's place in the list.</summary>
    private void BetterPicture(ResultItemViewModel old, ResultItemViewModel now, string file)
    {
        now.ScanNumber = old.ScanNumber;
        if (old.SelectedFinish is { } f && old.FinishDetectedKey != f.Key && now.FinishOptions.FirstOrDefault(o => o.Key == f.Key) is { } same) now.SetFinish(same);
        ReplaceInSession(old, now);
        now.NeedsLook = FlagWhy(now, _session?.Catalog ?? true) is not null;
        foreach (var k in _phoneItems.Where(p => ReferenceEquals(p.Value.Item, now)).Select(p => p.Key).ToList()) _phoneItems[k] = (now, file);
        Results[Results.IndexOf(old)] = now;
        _lastItem = now;
        Recount();
        _ = now.LoadThumbnailsAsync(_thumbs);
    }

    // ---- the same card twice in a row ----
    private void FindTwins()
    {
        var text = new Dictionary<ResultItemViewModel, string>();
        for (int i = 1; i < _sessionItems.Count; i++)
        {
            var (a, b) = (_sessionItems[i - 1], _sessionItems[i]);
            if (!AreTwins(a, b)) continue;
            text[b] = $"Same card as {a.ScanLabel}, right before it";
            text.TryAdd(a, $"Same card as {b.ScanLabel}, right after it");
        }
        foreach (var r in _sessionItems) r.TwinText = text.GetValueOrDefault(r, "");
        if (_toCompare.Count > 0 && !_comparing) _ = ComparePhotosAsync();
    }

    /// <summary>What comparing two cards' photos said, and the pairs still to compare.</summary>
    private readonly Dictionary<(ResultItemViewModel, ResultItemViewModel), bool> _photosSame = [];
    private readonly HashSet<(ResultItemViewModel, ResultItemViewModel)> _toCompare = [];
    private bool _comparing;
    /// <summary>Do two photos show the same print? Null when they can't tell. (Tests put their own here.)</summary>
    internal Func<byte[], byte[], bool?> SamePhoto { get; set; } = SameCard.Of;

    private static bool IsSure(ResultItemViewModel i) => i.Verdict is Verdict.TopCorrect or Verdict.LowerCorrect || (i.Verdict == Verdict.None && i.IsPinned);

    /// <summary>Two printings that were both read for sure are two cards, also a promo pack version next to its regular one: the stamp tells them apart.</summary>
    private static bool ClearlyDifferent(ResultItemViewModel a, ResultItemViewModel b) =>
        a.ShownCard is { } x && b.ShownCard is { } y && x.Id != y.Id && IsSure(a) && IsSure(b);

    private bool AreTwins(ResultItemViewModel a, ResultItemViewModel b)
    {
        if (b.Copy == true) return false;                              // you asked for it on the phone
        if (a.ShownCard is not { } x || b.ShownCard is not { } y || x.Name != y.Name || IsBasic(x) || ClearlyDifferent(a, b)) return false;
        if (x.Id == y.Id || a.Picture.Length == 0 || b.Picture.Length == 0) return true;
        if (_photosSame.TryGetValue((a, b), out var same)) return same;
        _toCompare.Add((a, b));                                        // not sure of a printing: the photos say
        return false;
    }

    private async Task ComparePhotosAsync()
    {
        _comparing = true;
        try
        {
            while (_toCompare.Count > 0)
            {
                foreach (var (a, b) in _toCompare.ToList())
                {
                    _photosSame[(a, b)] = await PhotosMatchAsync(a, b) ?? true;
                    _toCompare.Remove((a, b));
                }
                ApplyFilter();                                         // may find new neighbors
            }
        }
        finally { _comparing = false; }
    }

    private async Task<bool?> PhotosMatchAsync(ResultItemViewModel a, ResultItemViewModel b)
    {
        var (x, y) = (a.Picture, b.Picture);
        try { return await Task.Run(() => SamePhoto(x, y)); }
        catch (Exception ex) { Log.Error("Compare two photos", ex); return null; }
    }

    // ---- opening a saved session again ----
    /// <summary>A session's cards leave the page (they are saved). Returns what to tell the user when some still waited for a look.</summary>
    private string LeaveList()
    {
        int waiting = Results.Count(r => r.SessionId is not null && r.NeedsLook && r.Verdict == Verdict.None);
        Compare = null;
        _history.Clear();
        _answers.Clear();
        _photosSame.Clear();
        _toCompare.Clear();
        UndoChanged();
        _bulk = true;
        try { foreach (var r in Results.Where(r => r.SessionId is not null).ToList()) Results.Remove(r); }
        finally { _bulk = false; }
        var name = _finished?.Name;
        _finished = null;
        return waiting == 0 || name is null ? "" : $"{waiting} card{(waiting == 1 ? "" : "s")} of “{name}” still need a look: open it again under Past sessions.";
    }

    /// <summary>Puts a saved session's cards back on this page. Null when it worked, else what to tell the user.</summary>
    internal async Task<string?> ReopenAsync(PastSession s)
    {
        if (IsOpenSession(s.Folder)) return null;                                                   // it's here already
        if (SessionActive && !_reopened) return "A session is open: finish it on the Scan page first.";
        if (IsBusy) return "Photos are still being identified. Try again in a moment.";
        FlushSessionCards();
        List<SessionCard>? cards;
        try { cards = SessionCards.Load(s.Folder); }
        catch (Exception ex) { Log.Error("Open session", ex); return "Couldn't open it: " + ex.Message; }
        if (cards is null) return "This session is from before the app kept each card, so its cards can't be opened. Its CSVs are in its folder.";
        if (cards.Count == 0) return "This session has no cards.";
        if (s.Record.Phone) SessionCards.FindCopies(cards);

        List<ResultItemViewModel> items;
        var stamps = new List<(SessionCard Card, SessionCards.StampCheck Result)>();
        IsBusy = true;
        BusyText = $"Opening “{s.Name}” ({cards.Count} cards)";
        try
        {
            var known = new Dictionary<string, CardInfo>();
            var versions = new Dictionary<string, List<string>>();
            if (_recognizer is { } reader)
            {
                await GetReadyAsync();
                foreach (var c in cards.Select(c => c.Card).OfType<CardInfo>()) versions.TryAdd(c.Id, reader.VersionsOf(c));
                foreach (var ids in cards.SelectMany(c => c.Others ?? []).Concat(versions.Values.SelectMany(v => v)).Distinct().Chunk(400))
                    foreach (var (id, card) in reader.Catalog.GetMany(ids)) known[id] = card;
            }
            items = await Task.Run(() =>
            {
                var photos = PhotosOf(s.Folder, cards);
                // The version scanned with may not have looked for the promo pack stamp, nor kept the other choices.
                foreach (var (c, (crop, _)) in cards.Zip(photos))
                {
                    if (c.Card is not { } card || versions.GetValueOrDefault(card.Id) is not { Count: > 0 } ids) continue;
                    var same = ids.Select(id => known.GetValueOrDefault(id)).OfType<CardInfo>().ToList();
                    if (crop is null) { c.Others = [.. same.Select(v => v.Id).Union(c.Others ?? [])]; continue; }
                    bool? stamp = !c.Committed && PromoTwin.Matters(card, same) ? PromoStamp.Read(File.ReadAllBytes(crop), PromoStamp.IsOddLayout(card.Layout)) : null;
                    var was = SessionCards.CheckStamp(c, stamp, same, FoilOrNot);
                    known.TryAdd(card.Id, card);
                    if (was != SessionCards.StampCheck.Fine) stamps.Add((c, was));
                }
                return cards.Select((c, i) =>
                {
                    var (crop, photo) = photos[i];
                    return ResultItemViewModel.FromSession(c, crop is null ? [] : File.ReadAllBytes(crop), crop, photo,
                        (c.Others ?? []).Select(id => known.GetValueOrDefault(id)).OfType<CardInfo>(), this);
                }).ToList();
            });
        }
        catch (Exception ex) { Log.Error("Open session", ex); return "Couldn't open it: " + ex.Message; }
        finally { IsBusy = false; }
        if (SessionActive)
        {
            if (!_reopened) return "The phone started a new session meanwhile: finish that one first.";
            Finish(showFolder: false);
        }

        LeaveList();
        LookAgainText = "";
        var labels = BinSorter.BinLabels(s.Record.Bins);
        foreach (var (item, c) in items.Zip(cards))
        {
            item.SessionId = s.Record.Id;
            item.FromPhone = s.Record.Phone;
            if (!s.Record.Phone) item.Setup = s.Record.Bins;
            if (item.Result is { } r) r.Folder = s.Name;
            if (c.Bin <= 0 || c.Bin > labels.Count) continue;
            item.Bin = new BinChoice(c.Bin, labels[c.Bin - 1], c.Flagged ? 0 : c.Bin, "", c.DeckBin, c.DeckLine);
            item.BinText = $"→ Bin {c.Bin} · {labels[c.Bin - 1]}";
        }
        _sessionItems.Clear();
        _sessionItems.AddRange(items);
        _phoneItems.Clear();
        (_lastItem, _lastCardId) = (null, null);
        _sessionDir = s.Folder;
        _session = s.Record;
        _session.Cards = items.Count;
        ShowLeftOut();
        _scanCount = Math.Max(_scanCount, items.Max(i => i.ScanNumber));
        _reopened = true;
        _goneOn = null;
        _stopRequested = true;
        SessionPaused = false;
        SessionHasBins = !s.Record.Phone;
        if (s.Record.Phone) BinTiles.Clear(); else ShowBinTiles(s.Record.Bins);
        SessionActive = true;
        SessionReviewing = true;
        ExportText = "";
        _bulk = true;
        try { foreach (var i in items) Results.Insert(0, i); }
        finally { _bulk = false; }
        SearchText = "";
        Filter = items.Any(i => Matches(i, ReviewFilter.Queue)) ? ReviewFilter.Queue : ReviewFilter.All;
        OnPropertyChanged(nameof(CanToDeck));
        Recount();
        UpdateScore();
        ApplyFilter();
        ExportText = StampText(stamps);
        if (stamps.Any(x => x.Result != SessionCards.StampCheck.AnswerDiffers)) SessionCardsChanged();
        _ = LoadPicturesAsync(items);
        _ = LookAgainAsync(items);
        return null;
    }

    /// <summary>What looking for the promo pack stamp again changed, with the scan numbers.</summary>
    internal static string StampText(IReadOnlyList<(SessionCard Card, SessionCards.StampCheck Result)> found)
    {
        string List(SessionCards.StampCheck which) => string.Join(", ", found.Where(f => f.Result == which).Select(f => $"{f.Card.Scan:0000} {f.Card.Card?.Name}"));
        var lines = new List<string>();
        if (List(SessionCards.StampCheck.Changed) is { Length: > 0 } a) lines.Add("Promo pack stamp checked again, now the other version: " + a + ".");
        if (List(SessionCards.StampCheck.Unsure) is { Length: > 0 } b) lines.Add("Can't tell if the promo pack stamp is there, please look: " + b + ".");
        if (List(SessionCards.StampCheck.AnswerDiffers) is { Length: > 0 } c) lines.Add("You already answered these, but the photo's stamp says otherwise (not changed): " + c + ".");
        return string.Join("\n", lines);
    }

    /// <summary>When scanning went on again, and with how many cards (for the cards per minute).</summary>
    private (DateTime At, int Cards)? _goneOn;

    /// <summary>A stopped or opened-again session takes cards again: the phone's and the machine's next ones join it.</summary>
    [RelayCommand]
    private void KeepScanning()
    {
        if (_session is null || !SessionReviewing) return;
        if (_session.Friend?.SentAt is not null) { ExportText = "This session was already sent to your friend: start a new one for more cards."; return; }
        _goneOn = (DateTime.Now, _sessionItems.Count);
        if (_reopened && _sessionItems.LastOrDefault() is { ShownCard: { } card } last)               // held up again, it's still the same card
            (_lastItem, _lastCardId) = (last, $"{card.Id}|{last.SelectedFinish?.Key}");
        _reopened = false;
        _stopRequested = false;
        _session.Ended = null;
        if (_recognizer is not null) _recognizer.SetLock = _session.SetLock.Count > 0 ? new HashSet<string>(_session.SetLock) : null;
        SessionReviewing = false;
        SessionPaused = false;
        ExportText = "";
        OnPropertyChanged(nameof(CanToDeck));
        SaveSession();
        UpdateSessionText();
    }

    /// <summary>Opens a saved session and scans on in it. Null when it worked, else what to tell the user.</summary>
    internal async Task<string?> GoOnAsync(PastSession s)
    {
        if (await ReopenAsync(s) is { } said) return said;
        KeepScanning();
        return SessionRunning ? null : ExportText;
    }

    /// <summary>The catalog's pictures, one card after another, the ones on screen first.</summary>
    private async Task LoadPicturesAsync(List<ResultItemViewModel> items)
    {
        foreach (var i in items.OrderByDescending(i => i.OnPage).ThenByDescending(i => i.ScanNumber).ToList())
        {
            if (!Results.Contains(i)) continue;
            try { await i.LoadThumbnailsAsync(_thumbs); }
            catch (Exception ex) { Log.Error("Card pictures", ex); }
        }
    }

    /// <summary>Each card's picture and the photo it came from. Sessions from before v0.15.3 don't say which is which: there the
    /// pictures that were kept, in the order they were taken, are the cards, if there are exactly as many.</summary>
    internal List<(string? Crop, string? Photo)> PhotosOf(string folder, IReadOnlyList<SessionCard> cards)
    {
        static string? There(string? f) => f is { Length: > 0 } && File.Exists(f) ? f : null;
        if (cards.Any(c => c.Photo is { Length: > 0 } || c.File is { Length: > 0 }))
            return [.. cards.Select(c => (There(c.Photo is { Length: > 0 } p ? Path.Combine(folder, p) : null), There(c.File)))];
        var none = cards.Select(_ => ((string?)null, (string?)null)).ToList();
        var crops = Path.Combine(folder, "Crops");
        var index = Path.Combine(crops, "crops.csv");
        if (!File.Exists(index)) return none;
        var rows = File.ReadLines(index).Skip(1).Select(PhotoName).OfType<string>().Distinct().Select(name =>
        {
            int cut = name.LastIndexOf(" / ", StringComparison.Ordinal);
            var (from, file) = cut < 0 ? ("", name) : (name[..cut], name[(cut + 3)..]);
            var safe = string.Concat($"{from}_{Path.GetFileNameWithoutExtension(file)}".Split(Path.GetInvalidFileNameChars()));
            return (Crop: There(Path.Combine(crops, safe + "_straightened.jpg")) ?? There(Path.Combine(crops, safe + ".jpg")), Photo: There(Path.Combine(_paths.PhonePhotosDir, from, file)));
        }).ToList();
        var kept = rows.Where(r => r.Photo is not null).ToList();             // photos without a card, or taken back, were moved or deleted
        return kept.Count == cards.Count ? kept : rows.Count == cards.Count ? rows : none;
    }

    /// <summary>The second column of a line of crops.csv.</summary>
    private static string? PhotoName(string line)
    {
        int a = line.IndexOf(',') + 1;
        if (a <= 0 || a >= line.Length) return null;
        if (line[a] != '"') return line[a..].Split(',')[0];
        int b = line.IndexOf("\",", a + 1, StringComparison.Ordinal);
        return b < 0 ? null : line[(a + 1)..b].Replace("\"\"", "\"");
    }
}
