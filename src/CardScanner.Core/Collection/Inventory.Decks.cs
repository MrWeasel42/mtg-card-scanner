using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using CardScanner.Core.Catalog;
using CardScanner.Core.Sorting;

namespace CardScanner.Core.Collection;

/// <summary>A deck from the Decks page. Cards: all its copies; Missing: the ones that aren't in the collection.</summary>
public sealed record SavedDeck(string Id, string Name, string Format, int Cards, int Missing);

/// <summary>
/// The decks from the Decks page, as the cloud sync last saw them, to use as a bin's list or the watch list. The same
/// as deck_list in machine/sorter/inventory.py: change them together.
/// </summary>
public sealed partial class Inventory
{
    internal void SaveDecks(IEnumerable<JsonObject> rows)
    {
        using var tx = _con.BeginTransaction();
        foreach (var o in rows)
            if ((bool?)o["deleted"] ?? false) Run("DELETE FROM cloud_decks WHERE id = $1", [(string)o["id"]!], tx);
            else Run("INSERT OR REPLACE INTO cloud_decks VALUES ($1, $2, $3)", [(string)o["id"]!, (string?)o["name"] ?? "", (string?)o["format"] ?? ""], tx);
        tx.Commit();
    }

    internal void SaveDeckCards(IEnumerable<JsonObject> rows)
    {
        using var tx = _con.BeginTransaction();
        foreach (var o in rows)
            if ((bool?)o["deleted"] ?? false) Run("DELETE FROM cloud_deck_cards WHERE id = $1", [(string)o["id"]!], tx);
            else Run("INSERT OR REPLACE INTO cloud_deck_cards VALUES ($1, $2, $3, $4, $5, $6)",
                     [(string)o["id"]!, (string?)o["deck_id"] ?? "", (string?)o["card_id"] ?? "", (string?)o["name"] ?? "", (int?)o["qty"] ?? 0, (string?)o["board"] ?? "main"], tx);
        tx.Commit();
    }

    internal void ForgetDecks() =>
        Run("DELETE FROM cloud_decks; DELETE FROM cloud_deck_cards; DELETE FROM cloud_state WHERE key IN ('decks_since', 'deck_cards_since')", []);

    /// <summary>The front face's name, so "Fable of the Mirror-Breaker" is the same card with or without its back.</summary>
    private static string DeckKey(string name) => DeckList.Norm(name.Split(" // ")[0]);

    private Dictionary<string, int> Owned()
    {
        var owned = new Dictionary<string, int>();
        using var c = Command("SELECT name, SUM(qty) FROM items GROUP BY name", []);
        using var r = c.ExecuteReader();
        while (r.Read()) owned[DeckKey(Str(r, 0))] = owned.GetValueOrDefault(DeckKey(Str(r, 0))) + r.GetInt32(1);
        return owned;
    }

    /// <summary>A deck's lines: commander, main deck, sideboard (not the maybeboard). Missing: less what is owned, by name.</summary>
    private List<(string CardId, string Name, int Qty)> DeckLines(string id, Dictionary<string, int>? owned)
    {
        var left = owned is null ? null : new Dictionary<string, int>(owned);
        var lines = new List<(string, string, int)>();
        using var c = Command("SELECT card_id, name, qty FROM cloud_deck_cards WHERE deck_id = $1 AND board <> 'maybe' AND qty > 0 " +
                              "ORDER BY CASE board WHEN 'commander' THEN 0 WHEN 'main' THEN 1 ELSE 2 END, name, id", [id]);
        using var r = c.ExecuteReader();
        while (r.Read())
        {
            int qty = r.GetInt32(2);
            if (left is not null)
            {
                var key = DeckKey(Str(r, 1));
                int have = Math.Min(qty, left.GetValueOrDefault(key));
                left[key] = left.GetValueOrDefault(key) - have;
                qty -= have;
            }
            if (qty > 0) lines.Add((Str(r, 0), Str(r, 1), qty));
        }
        return lines;
    }

    public List<SavedDeck> Decks()
    {
        var found = new List<(string Id, string Name, string Format)>();
        using (var c = Command("SELECT id, name, format FROM cloud_decks", []))
        using (var r = c.ExecuteReader())
            while (r.Read()) found.Add((r.GetString(0), Str(r, 1), Str(r, 2)));
        if (found.Count == 0) return [];
        var owned = Owned();
        return [.. found.OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
            .Select(d => new SavedDeck(d.Id, d.Name, d.Format, DeckLines(d.Id, null).Sum(l => l.Qty), DeckLines(d.Id, owned).Sum(l => l.Qty)))];
    }

    /// <summary>A deck as a list ("1 Sol Ring (CMM) 400"); null when there is no such deck here.</summary>
    /// <param name="lookup">card id → the card, for the printing of each line</param>
    public (string Name, string List)? DeckAsList(string id, bool missing, Func<IReadOnlyCollection<string>, IReadOnlyDictionary<string, CardInfo>>? lookup = null)
    {
        string name;
        using (var c = Command("SELECT name FROM cloud_decks WHERE id = $1", [id]))
            if (c.ExecuteScalar() is string n) name = n; else return null;
        var lines = DeckLines(id, missing ? Owned() : null);
        var cards = lookup?.Invoke([.. lines.Select(l => l.CardId).Distinct()]);
        return (name, string.Join("\n", lines.Select(l => $"{l.Qty} {l.Name}{Printing(cards?.GetValueOrDefault(l.CardId))}")));
    }

    private static string Printing(CardInfo? c) => c is null || !SetCode().IsMatch(c.SetCode) ? ""
        : $" ({c.SetCode.ToUpperInvariant()})" + (CollectorNumber().IsMatch(c.CollectorNumber) ? " " + c.CollectorNumber : "");

    // what DeckList reads back
    [GeneratedRegex("^[A-Za-z0-9]{2,6}$")] private static partial Regex SetCode();
    [GeneratedRegex(@"^[A-Za-z0-9\-★]+$")] private static partial Regex CollectorNumber();
}
