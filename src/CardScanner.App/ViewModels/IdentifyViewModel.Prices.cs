using CardScanner.Core.Sorting;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Prices;

namespace CardScanner.App.ViewModels;

/// <summary>Whose price a card counts as (Settings → Prices), and the binders its bins can go to.</summary>
public partial class IdentifyViewModel
{
    internal static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMinutes(3) };
    internal PriceBook Prices { get; }

    internal PriceSnapshot? PricesOf(CardInfo card)
    {
        try { return Prices.Snapshot(card, _settings.PriceSource, _settings.PriceAverageOf); }
        catch (Exception ex)                                 // a damaged price file never stops a scan
        {
            Log.Error("Prices", ex);
            return new PriceSnapshot(DateTime.Now, PriceBook.Default, [], null, new Dictionary<string, SellerPrice>
                { [PriceBook.Default] = new(card.PriceUsd, card.PriceUsdFoil, card.PriceUsdEtched) });
        }
    }

    /// <summary>What a card in the collection counts as in this finish. Null when it isn't known.</summary>
    internal decimal? PriceOf(string cardId, string finish) => _recognizer?.Catalog.Get(cardId) is { } card ? PricesOf(card)?.Marked(finish) : null;

    /// <summary>Cardmarket has no list to download, so its price is fetched per card, before the bin is chosen, and only
    /// when it counts.</summary>
    private async Task LookUpPricesAsync(ResultItemViewModel item)
    {
        bool counts = _settings.PriceSource == "cardmarket" || (_settings.PriceSource == PriceBook.AverageKey && _settings.PriceAverageOf.Contains("cardmarket"));
        if (!counts || item.ShownCard is not { } card) return;
        await Prices.LookUpCardmarketAsync(card.Id);
        item.ForgetPrices();
    }

    /// <summary>The names offered for "Its cards go to".</summary>
    private void LoadBinders()
    {
        try
        {
            using var inv = new Inventory(_paths.Inventory);
            LoadDecks(inv);
            BinEditor.SetBinders([.. inv.Binders().Select(b => (b.Name, b.Kind)), .. inv.Facets().Locations.Select(l => (l, "box"))]);
        }
        catch (Exception ex) { Log.Error("Binders for the bins", ex); }
    }

    // ---- the decks from the Decks page, for the bins and the watch list
    private (string Name, string List)? DeckNow(Inventory inv, string id, bool missing) => inv.DeckAsList(id, missing, ids => _recognizer?.Catalog.GetMany(ids) ?? []);

    private void LoadDecks(Inventory inv)
    {
        var decks = inv.Decks();
        if (!decks.SequenceEqual(BinEditor.Decks)) BinEditor.SetDecks(decks);
    }

    /// <summary>A sync may have brought decks in.</summary>
    internal void LoadDecks()
    {
        try
        {
            using var inv = new Inventory(_paths.Inventory);
            LoadDecks(inv);
        }
        catch (Exception ex) { Log.Error("Decks for the bins", ex); }
    }

    private (string Name, string List)? DeckNow(string id, bool missing)
    {
        try
        {
            using var inv = new Inventory(_paths.Inventory);
            return DeckNow(inv, id, missing);
        }
        catch (Exception ex) { Log.Error("Deck for a bin", ex); return null; }
    }

    /// <summary>The same setup, with every list that is a deck as the deck is now.</summary>
    internal BinSetup WithDecks(BinSetup setup)
    {
        var s = setup.Clone();
        try
        {
            using var inv = new Inventory(_paths.Inventory);
            s.UseDecks((id, missing) => DeckNow(inv, id, missing));
        }
        catch (Exception ex) { Log.Error("Decks for the bins", ex); }
        return s;
    }
}
