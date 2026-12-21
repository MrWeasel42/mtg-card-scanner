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
            BinEditor.SetBinders([.. inv.Binders().Select(b => (b.Name, b.Kind)), .. inv.Facets().Locations.Select(l => (l, "box"))]);
        }
        catch (Exception ex) { Log.Error("Binders for the bins", ex); }
    }
}
