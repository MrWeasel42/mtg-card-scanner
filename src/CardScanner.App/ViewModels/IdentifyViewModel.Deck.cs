using System.Text.Json;
using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>A session's cards into a deck: they're handed to the web app's "Add to deck" sheet (app/js/scan_deck.js: a new
/// deck or one you have, format, commander, and into the collection too if you like), which then says what it did.</summary>
public partial class IdentifyViewModel
{
    /// <summary>Set by the main window: opens a page of the web app.</summary>
    internal Action<string, string>? RequestWeb { get; set; }

    /// <summary>Cards the web page put in the collection, per session id: what an Undo there takes back.</summary>
    private readonly Dictionary<string, (string Folder, HashSet<int> Scans)> _toDeck = [];

    /// <summary>Not for a friend's cards: they go to the friend's account.</summary>
    public bool CanToDeck => RequestWeb is not null && _session is { Friend: null } && _sessionItems.Any(i => i.HasResult);

    [RelayCommand]
    private void FinishToDeck()
    {
        if (!CanToDeck || _session is not { } s) return;
        var folder = _sessionDir;
        Finish(showFolder: false);
        SendToDeck(folder, s);
    }

    /// <summary>Opens the web app's deck sheet with a session's cards. False when it has none.</summary>
    internal bool SendToDeck(string folder, SessionRecord s)
    {
        if (s.Friend is not null || CardsOf(folder) is not { } cards || DeckRoute(s.Id, cards) is not { } route) return false;
        _toDeck[s.Id] = (folder, []);
        RequestWeb?.Invoke(route, "Decks");
        return true;
    }

    /// <summary>"fromscan/…": { s: session, c: [[printing, copies, finish, condition, sure, marks?]] }, read by V.fromscan in scan_deck.js.</summary>
    internal static string? DeckRoute(string session, IEnumerable<SessionCard> cards)
    {
        var rows = cards.Where(c => c.Card is not null && !c.LeftOut)
            .GroupBy(c => (c.Card!.Id, c.Finish, c.Condition, Sure: !c.WaitsForReview, c.Altered, c.Misprint, c.Signed, c.SignedBy, c.Proxy))
            .Select(g =>
            {
                var k = g.Key;
                var row = new List<object> { k.Id, g.Count(), k.Finish, k.Condition, k.Sure ? 1 : 0 };
                if (k.Altered || k.Misprint || k.Signed || k.Proxy) row.Add(new { altered = k.Altered, misprint = k.Misprint, signed = k.Signed, signed_by = k.SignedBy, proxy = k.Proxy });
                return row;
            }).ToList();
        return rows.Count == 0 ? null : "fromscan/" + Uri.EscapeDataString(JsonSerializer.Serialize(new { s = session, c = rows }));
    }

    /// <summary>The web page says the session's cards went into the collection (or an Undo took them out again), so
    /// "Add to collection" here doesn't add them a second time.</summary>
    internal void DeckAdded(string session, bool added)
    {
        if (!_toDeck.TryGetValue(session, out var sent) || !Directory.Exists(sent.Folder) || CardsOf(sent.Folder) is not { } cards) return;
        bool live = IsLive(sent.Folder);
        for (int i = 0; i < cards.Count; i++)
        {
            var c = cards[i];
            if (c.Card is null || c.LeftOut) continue;
            if (added ? c.Committed || !sent.Scans.Add(c.Scan) : !sent.Scans.Remove(c.Scan)) continue;
            c.Committed = added;
            if (live) _sessionItems[i].Committed = added;
        }
        SessionCards.Save(sent.Folder, cards);
    }
}
