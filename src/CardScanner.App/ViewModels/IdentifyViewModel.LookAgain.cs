using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.ComponentModel;

namespace CardScanner.App.ViewModels;

/// <summary>A saved session opened again: the cards you haven't answered are identified once more from their photos, because the version
/// they were scanned with may have known less. One at a time in the background, flagged ones first. Never touches an answer.</summary>
public partial class IdentifyViewModel
{
    /// <summary>Goes up when the scanner learns something worth looking at saved cards again for.</summary>
    internal const int LookVersion = 3;

    [ObservableProperty] private string _lookAgainText = "";

    private static bool CanLookAgain(ResultItemViewModel i) =>
        !i.Settled && i.Find is null && !i.Committed && i.Looked < LookVersion && i.PhotoPath is { } f && File.Exists(f);

    /// <summary>Identifies one photo; tests put their own here.</summary>
    internal Func<string, Task<ResultItemViewModel?>>? LookAt { get; set; }

    internal async Task LookAgainAsync(IReadOnlyList<ResultItemViewModel> items)
    {
        if (_recognizer is null && LookAt is null) return;
        var session = _session;
        bool Open() => SessionActive && SessionReviewing && ReferenceEquals(_session, session);
        var todo = items.Where(CanLookAgain).OrderBy(i => i.IsPinned && !i.FinishUnsure).ToList();
        if (todo.Count == 0) return;
        int done = 0, settled = 0, differ = 0;
        foreach (var item in todo)
        {
            if (!Open()) { LookAgainText = ""; return; }                     // the rest: the next time it's opened
            LookAgainText = $"Looking again at the cards you haven't answered: {done} of {todo.Count}. You can go on checking meanwhile.";
            done++;
            if (!Results.Contains(item) || !CanLookAgain(item)) continue;
            ResultItemViewModel? now;
            await _gate.WaitAsync();
            try { now = await (LookAt ?? LookAtPhotoAsync)(item.PhotoPath!); }
            catch (Exception ex) { Log.Error($"Look again {item.ScanLabel}", ex); now = null; }
            finally { _gate.Release(); }
            // answered, removed or opened big meanwhile: leave it as it is
            if (!Open() || !Results.Contains(item) || item.Settled || item.Find is not null) continue;
            if (Compare?.Item == item) { if (now is not null) item.LookedWaiting = now; continue; }
            switch (TakeLook(item, now))
            {
                case SessionCards.Look.Replace: settled++; break;
                case SessionCards.Look.Differs: differ++; break;
            }
        }
        if (!Open()) { LookAgainText = ""; return; }
        LookAgainText = $"Looked again at {done} card{(done == 1 ? "" : "s")} you hadn't answered: {settled} flagged one{(settled == 1 ? "" : "s")} read again"
            + $", {differ} pinned one{(differ == 1 ? "" : "s")} now flagged because the new look says something else.";
    }

    private async Task<ResultItemViewModel?> LookAtPhotoAsync(string file)
    {
        var result = await Task.Run(() => _recognizer!.IdentifyFile(file));
        var now = new ResultItemViewModel(result, this) { Trial = true };
        await now.LoadThumbnailsAsync(_thumbs);
        return now;
    }

    /// <summary>Uses what the new look found for a card that has no answer yet.</summary>
    internal SessionCards.Look TakeLook(ResultItemViewModel old, ResultItemViewModel? now)
    {
        old.Looked = LookVersion;
        var was = old.ShownCard;
        var look = SessionCards.LookAgain(was, old.IsPinned, now?.ShownCard, now?.IsPinned == true, now?.Result?.StampDoubt == true && now.IsPinned == false);
        if (look == SessionCards.Look.Keep || now is null)
        {
            // the same printing, but this time the photo shows a foil (or that it isn't one)
            if (now is { FinishUnsure: false } && now.ShownCard?.Id == was?.Id && now.HasFinishChoice && now.SelectedFinish is { } f && old.SelectedFinish is { } g && f.Key != g.Key)
                old.DoubtFinish($"saved as {g.Label.ToLowerInvariant()}, but looked at again: {now.FinishReason}");
            if (now?.Read is { HasAny: true } read) old.TakeRead(read);
            SessionCardsChanged();
            return SessionCards.Look.Keep;
        }
        if (look == SessionCards.Look.Differs && was is not null)
            now.Disagrees(was, was.Id == now.ShownCard!.Id ? CardScanner.Core.Catalog.PromoTwin.Doubt
                : $"pinned as {was.SetCode.ToUpperInvariant()} #{was.CollectorNumber} when it was scanned, but looked at again it's more like {now.ShownCard.SetCode.ToUpperInvariant()} #{now.ShownCard.CollectorNumber}");
        // A saved foil was read off the card or set by hand: that isn't lost.
        if (old.SelectedFinish is { Key: not "nonfoil" } kept && kept.Key != now.SelectedFinish?.Key && now.FinishOptions.FirstOrDefault(o => o.Key == kept.Key) is { } same) now.SetFinish(same, "as it was saved");
        now.ScanNumber = old.ScanNumber;
        now.Trial = false;
        if (now.Result is { } r)
        {
            now.CropFile = SaveCropDiagnostics(r) ?? old.CropFile;
            if (now.Straightened) SaveStraightenedCrop(now, now.Straight);
        }
        ReplaceInSession(old, now);
        now.NeedsLook = FlagWhy(now, _session?.Catalog ?? true) is not null;
        Results[Results.IndexOf(old)] = now;
        now.CheckSignedSoon();
        _ = now.OfferPrintingsAsync();
        UpdateScore();
        ApplyFilter();
        return look;
    }

    /// <summary>The printings of a card that aren't in its list yet, the ones that look most like the photo first.</summary>
    internal List<(CardInfo Card, float Similarity)> ClosestPrintings(string name, byte[] picture, HashSet<string> have)
    {
        var more = Catalog.PrintingsOf(name).Where(c => !have.Contains(c.Id)).Reverse().ToList();
        if (picture.Length > 0 && _recognizer is { } reader)
            try { return reader.ByLook(picture, more); }
            catch (Exception ex) { Log.Error("Closest printings", ex); }
        return [.. more.Select(c => (c, 0f))];                        // newest first
    }
}
