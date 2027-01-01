using Avalonia.Threading;
using CardScanner.Core.Collection;

namespace CardScanner.App.ViewModels;

/// <summary>The session's cards, kept in its folder (cards.json) while it runs and after Finish, so History can still
/// mark them, and add them to the collection.</summary>
public partial class IdentifyViewModel
{
    private readonly DispatcherTimer _cardsTimer = new() { Interval = TimeSpan.FromSeconds(1) };
    /// <summary>The mode of the session that just finished (its cards can still be reviewed here).</summary>
    private bool _lastCatalog = true;

    /// <summary>A card came in or was changed: save them shortly (many changes at once are one save).</summary>
    internal void SessionCardsChanged()
    {
        if (_sessionItems.Count > 0 && !_cardsTimer.IsEnabled) _cardsTimer.Start();
    }

    internal void FlushSessionCards()
    {
        if (!_cardsTimer.IsEnabled) return;
        _cardsTimer.Stop();
        SaveSessionCards();
    }

    private void SaveSessionCards()
    {
        _cardsTimer.Stop();
        if (!Directory.Exists(_sessionDir)) return;                  // deleted since
        try { SessionCards.Save(_sessionDir, LiveCards()); }
        catch (Exception ex) { Log.Error("Save session cards", ex); }
    }

    private List<SessionCard> LiveCards() => [.. _sessionItems.Select(i => new SessionCard
    {
        Scan = i.ScanNumber, Card = i.HasResult ? i.ShownCard : null, Finish = i.SelectedFinish?.Key ?? "nonfoil", Condition = i.Condition,
        Altered = i.Altered, Misprint = i.Misprint, Proxy = i.Proxy, Signed = i.Signed, SignedBy = i.Signed ? i.SignedBy.Trim() : "", Price = i.Price, Bin = i.Bin?.Bin ?? 0, DeckBin = i.Bin?.DeckBin ?? 0, DeckLine = i.Bin?.DeckLine ?? -1, Committed = i.Committed,
        FromSession = i.From.Session, FromScan = i.From.Scan, Copy = i.Copy,
        Flagged = !i.HasResult || FlagWhy(i, _session?.Catalog ?? _lastCatalog) is not null,
        Why = i.HasResult ? FlagWhy(i, _session?.Catalog ?? _lastCatalog) ?? "" : "",
        Photo = InSession(i.CropFile), File = i.Result?.FilePath ?? i.PhotoFile ?? "",
        Others = [.. i.Candidates.Select(c => c.Card.Id).Where(id => id != i.ShownCard?.Id).Take(8)], Looked = i.Looked, Read = i.Read.HasAny ? i.Read : null,
        Verdict = i.Verdict switch { Verdict.TopCorrect => "ok", Verdict.LowerCorrect => "picked", Verdict.NameOnly => "notlisted",
                                     Verdict.NotListed => "wrong", _ => "" },
    })];

    /// <summary>A file as the session keeps it: relative while it is in the session's own folder.</summary>
    private string InSession(string? file) =>
        file is null ? "" : _sessionDir.Length > 0 && Path.GetRelativePath(_sessionDir, file) is var r && !r.StartsWith("..") && !Path.IsPathRooted(r) ? r : file;

    /// <summary>The session whose cards are on the scan page (running, or finished last).</summary>
    private bool IsLive(string folder) =>
        _sessionItems.Count > 0 && _sessionDir.Length > 0 && Path.GetFullPath(folder) == Path.GetFullPath(_sessionDir);

    /// <summary>The card database is loaded (page tests run without it).</summary>
    internal bool ReaderReady => _recognizer is not null;

    /// <summary>The session that is open (running, or stopped and waiting for Finish).</summary>
    internal bool IsOpenSession(string folder) =>
        SessionActive && _sessionDir.Length > 0 && Path.GetFullPath(folder) == Path.GetFullPath(_sessionDir);

    /// <summary>Renames the open session (its file is written from memory, so changing the file isn't enough).</summary>
    internal void RenameOpenSession(string name)
    {
        if (_session is null) return;
        _session.Name = name;
        SaveSession();
        UpdateSessionText();
    }

    /// <summary>A session's cards; null when it is from before cards were kept.</summary>
    internal List<SessionCard>? CardsOf(string folder) => IsLive(folder) ? LiveCards() : SessionCards.Load(folder);

    /// <summary>Adds a session's cards to the collection. Null when it has no cards kept.</summary>
    internal CommitResult? AddToCollection(string folder, SessionRecord s, string store, string location, string tags, OpenedBox? from = null)
    {
        if (s.Friend is not null || CardsOf(folder) is not { } cards) return null;
        using var inv = new Inventory(_paths.Inventory);
        var r = inv.Commit(cards, s.Id, s.Name, store, location, tags, s.Bins, from);
        if (IsLive(folder))
            for (int i = 0; i < cards.Count; i++) _sessionItems[i].Committed = cards[i].Committed;
        SessionCards.Save(folder, cards);
        return r;
    }

    /// <summary>Marks a session's sure, unchecked cards correct (up to a price). Null when it has no cards kept.</summary>
    internal int? ConfirmPinned(string folder, decimal? maxPrice)
    {
        if (IsLive(folder))
        {
            var live = LiveCards();
            int n = MarkCorrect(_sessionItems.Where((x, i) => live[i].IsUncheckedPin && !x.LooksSigned && SessionCards.Within(x.Price, maxPrice)));
            FlushSessionCards();
            return n;
        }
        if (SessionCards.Load(folder) is not { } cards) return null;
        int marked = SessionCards.ConfirmPinned(cards, maxPrice);
        SessionCards.Save(folder, cards);
        return marked;
    }

    /// <summary>Flipped (identified again the other way up): it takes the old card's place in the session. The card is
    /// already in its bin, so the bin stays.</summary>
    internal void ReplaceInSession(ResultItemViewModel old, ResultItemViewModel now)
    {
        now.Setup = old.Setup;
        now.Condition = old.Condition;
        now.Altered = old.Altered;
        now.Misprint = old.Misprint;
        now.Proxy = old.Proxy;
        now.Signed = old.Signed;
        now.SignedBy = old.SignedBy;
        now.Bin = old.Bin;
        now.BinText = old.BinText;
        now.FromPhone = old.FromPhone;
        now.NeedsLook = old.NeedsLook;
        now.SessionId = old.SessionId;
        now.From = old.From;
        now.Copy = old.Copy;
        now.Committed = old.Committed;
        if (ReferenceEquals(_lastItem, old)) _lastItem = now;
        if (old.Result is { } a && now.Result is { } b) b.Folder = a.Folder;
        int i = _sessionItems.IndexOf(old);
        if (i >= 0) _sessionItems[i] = now;
        foreach (var (k, v) in _phoneItems.Where(p => ReferenceEquals(p.Value.Item, old)).ToList()) _phoneItems[k] = (now, v.File);
    }
}
