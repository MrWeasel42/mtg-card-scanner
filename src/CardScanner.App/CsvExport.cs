using System.Globalization;
using System.Text;
using CardScanner.App.ViewModels;
using CardScanner.Core.Prices;
using CardScanner.Core.Sorting;

namespace CardScanner.App;

/// <summary>
/// The export formats. Each writes one file for a set of reviewed cards. Formats follow what each site's own
/// import expects (ManaBox: its own export's columns; Moxfield and Deckbox: their collection CSVs; TCGplayer: a
/// Mass Entry list; General: everything we know about each card).
/// </summary>
public static class CsvExport
{
    public sealed record Format(string Key, string Title, string Description, string FileSuffix);

    public static readonly Format[] Formats =
    [
        new("ManaBox", "ManaBox", "Exact printing by Scryfall ID, with finish, condition and language. Import in ManaBox: Collection → Import → CSV.", "ManaBox.csv"),
        new("Moxfield", "Moxfield", "Moxfield collection import (Collection → Import → CSV). Unreviewed flagged cards are tagged needs-check.", "Moxfield.csv"),
        new("Deckbox", "Deckbox", "Deckbox inventory import (also read by many other collection sites).", "Deckbox.csv"),
        new("TCGplayer", "TCGplayer list", "A Mass Entry list (1 Card Name [SET]) to paste at tcgplayer.com/massentry to price or buy the cards. TCGplayer has no collection import for non-sellers.", "TCGplayer Mass Entry.txt"),
        new("Roca", "ROCA / TCGplayer", "Same columns as a ROCA Sorter export: one row per scan with TCGplayer product ID, bin, REJECT for flagged cards, confidence and photo. Good for comparing runs and for TCGplayer-based tools.", "ROCA style.csv"),
        new("General", "General CSV", "One row per scanned card with everything: printing, finish, price, colors, type, bin, why it was flagged.", "All details.csv"),
        new("TCGplayerSeller", "TCGplayer seller inventory", "Seller Portal inventory import: TCGplayer product ID, condition and quantity to add, listed at market price × your selling factor, never under your price floor (Settings → Selling).", "TCGplayer Seller Inventory.csv"),
        new("CardKingdomSell", "Card Kingdom sell list", "Name, set, foil and quantity for Card Kingdom's sell-to-us list upload.", "Card Kingdom Sell List.csv"),
        new("SaleList", "Sale list (eBay, Facebook…)", "One line per card with a ready-made listing title, condition, quantity and asking price.", "Sale List.csv"),
    ];

    private sealed record Row(CardScanner.Core.Catalog.CardInfo Card, string Finish, string Condition, bool Altered, bool Misprint,
                              bool Unchecked, int Qty, BinTarget? Binder = null, bool Signed = false, string SignedBy = "", bool Proxy = false);

    /// <summary>Asking prices: market price × Factor, never under Floor (Settings → Selling).</summary>
    public sealed record Selling(decimal Floor = 0.25m, decimal Factor = 1m);

    private static string Q(string? v) => "\"" + (v ?? "").Replace("\"", "\"\"") + "\"";

    /// <summary>Writes the chosen formats into dir. Returns the files written and the card count.</summary>
    public static (List<string> Files, int Cards, int Unreviewed) Write(IReadOnlyList<ResultItemViewModel> items, string dir, string baseName,
                                                                        IEnumerable<string> formats, BinSetup? bins = null, Selling? selling = null)
    {
        var usable = items.Where(r => r.HasResult && r.ShownCard is not null && r.Verdict is not (Verdict.NotListed or Verdict.NameOnly)).ToList();
        var rows = usable
            .GroupBy(r => (r.ShownCard!.Id, Finish: r.SelectedFinish?.Key ?? "nonfoil", r.Condition, r.Altered, r.Misprint,
                           Unchecked: r.Verdict == Verdict.None && (r.NeedsLook || r.IsFlagged),
                           Binder: r.Bin is { } b ? bins?.TargetOf(b.Bin) : null,
                           r.Signed, SignedBy: r.Signed ? r.SignedBy.Trim() : "", r.Proxy))
            .Select(g => new Row(g.First().ShownCard!, g.Key.Finish, g.Key.Condition, g.Key.Altered, g.Key.Misprint, g.Key.Unchecked, g.Count(), g.Key.Binder, g.Key.Signed, g.Key.SignedBy, g.Key.Proxy))
            .OrderBy(r => r.Card.Name).ToList();
        var files = new List<string>();
        if (rows.Count == 0) return (files, 0, 0);
        foreach (var f in Formats.Where(f => formats.Contains(f.Key)))
            files.Add(Save(dir, baseName, f, f.Key switch { "Roca" => Roca(items), "General" => General(usable, bins), _ => Grouped(f.Key, f.Key is "ManaBox" or "Moxfield" ? rows : [.. rows.Where(r => !r.Proxy)], selling ?? new())      /* the others have no column for a proxy */ }));
        return (files, rows.Sum(r => r.Qty), rows.Where(r => r.Unchecked).Sum(r => r.Qty));
    }

    /// <summary>The formats the collection can be written in (the others are about one session's scans).</summary>
    public static IEnumerable<Format> CollectionFormats => Formats.Where(f => f.Key is not ("Roca" or "General"));

    /// <summary>Writes lines of the collection. Returns the file.</summary>
    public static string WriteCollection(IEnumerable<CardScanner.Core.Collection.InventoryExportRow> lines, string dir, string format, Selling? selling = null, string baseName = "Collection") =>
        Save(dir, baseName, Formats.First(f => f.Key == format),
             Grouped(format, [.. lines.Select(l => new Row(l.Card, l.Finish, l.Condition, l.Altered, l.Misprint, false, l.Qty, l.Location.Length > 0 ? new BinTarget(l.Location, l.LocationKind) : null, l.Signed, l.SignedBy))], selling ?? new()));

    /// <summary>The pick list of Packs &amp; lots: same columns as the machine's.</summary>
    public static string WritePacks(CardScanner.Core.Collection.PackResult packs, string dir)
    {
        static string Q(string s) => $"\"{s.Replace("\"", "\"\"")}\"";
        var sb = new StringBuilder("\"Pack\",\"Card\",\"Set\",\"Number\",\"Rarity\",\"Price\",\"Location\"\n");
        foreach (var p in packs.Packs)
            foreach (var c in p.Cards)
                sb.Append(string.Join(",", new[] { p.Number.ToString(CultureInfo.InvariantCulture), c.Name, c.Set.ToUpperInvariant(), c.Number, c.Rarity,
                                                   c.Price.ToString("0.00", CultureInfo.InvariantCulture), c.Location }.Select(Q))).Append('\n');
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, "Packs pick list.csv");
        File.WriteAllText(path, sb.ToString(), new UTF8Encoding(false));
        return path;
    }

    private static string Grouped(string format, List<Row> rows, Selling selling) => format switch
    {
        "ManaBox" => ManaBox(rows), "Moxfield" => Moxfield(rows), "Deckbox" => Deckbox(rows), "TCGplayer" => Tcgplayer(rows),
        "TCGplayerSeller" => TcgplayerSeller(rows, selling), "CardKingdomSell" => CardKingdomSell(rows), "SaleList" => SaleList(rows, selling),
        _ => throw new ArgumentException($"Unknown export format {format}."),
    };

    private static string Save(string dir, string baseName, Format f, string text)
    {
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, $"{baseName} - {f.FileSuffix}");
        File.WriteAllText(path, text, new UTF8Encoding(false));
        return path;
    }

    private static string ManaCond(string c) => c switch
    {
        "Lightly Played" => "lightly_played", "Moderately Played" => "moderately_played",
        "Heavily Played" => "heavily_played", "Damaged" => "damaged", _ => "near_mint",
    };
    private static string Cond(string c) => string.IsNullOrEmpty(c) ? "Near Mint" : c;
    private static string TF(bool b) => b ? "true" : "false";

    // Same columns, order and values as a ManaBox export (checked against one).
    private static string ManaBox(List<Row> rows)
    {
        var sb = new StringBuilder("Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,ManaBox ID,Scryfall ID,Purchase price,Misprint,Altered,Signed,Condition,Language,Proxy,Purchase price currency,Binder Name,Binder Type,Signed By\n");
        foreach (var r in rows)
            sb.Append($"{Q(r.Card.Name)},{r.Card.SetCode.ToUpperInvariant()},{Q(r.Card.SetName)},{r.Card.CollectorNumber},{(r.Finish == "nonfoil" ? "normal" : r.Finish)},{r.Card.Rarity},{r.Qty},,{r.Card.Id},,{TF(r.Misprint)},{TF(r.Altered)},{TF(r.Signed)},{ManaCond(r.Condition)},{r.Card.Lang},{TF(r.Proxy)},,{(r.Binder is { } b ? $"{Q(b.Name)},{b.Kind}" : ",")},{(r.SignedBy.Length > 0 ? Q(r.SignedBy) : "")}\n");
        return sb.ToString();
    }

    // Moxfield's own collection export columns.
    private static string Moxfield(List<Row> rows)
    {
        var sb = new StringBuilder("\"Count\",\"Tradelist Count\",\"Name\",\"Edition\",\"Condition\",\"Language\",\"Foil\",\"Tags\",\"Last Modified\",\"Collector Number\",\"Alter\",\"Proxy\",\"Purchase Price\"\n");
        foreach (var r in rows)
        {
            string foil = r.Finish switch { "foil" => "foil", "etched" => "etched", _ => "" };
            sb.Append($"\"{r.Qty}\",\"0\",{Q(r.Card.Name)},\"{r.Card.SetCode.ToLowerInvariant()}\",{Q(Cond(r.Condition))},{Q(r.Card.LanguageName)},\"{foil}\",\"{(r.Unchecked ? "needs-check" : "")}\",\"\",{Q(r.Card.CollectorNumber)},\"{(r.Altered ? "True" : "False")}\",\"{(r.Proxy ? "True" : "False")}\",\"\"\n");
        }
        return sb.ToString();
    }

    private static string Deckbox(List<Row> rows)
    {
        var sb = new StringBuilder("Count,Tradelist Count,Name,Edition,Card Number,Condition,Language,Foil,Signed,Artist Proof,Altered Art,Misprint,Promo,Textless,My Price\n");
        foreach (var r in rows)
            sb.Append($"{r.Qty},0,{Q(r.Card.Name)},{Q(r.Card.SetName)},{r.Card.CollectorNumber},{Cond(r.Condition)},{r.Card.LanguageName},{(r.Finish == "nonfoil" ? "" : "foil")},{(r.Signed ? "signed" : "")},,{(r.Altered ? "altered" : "")},{(r.Misprint ? "misprint" : "")},,,\n");
        return sb.ToString();
    }

    // TCGplayer Mass Entry: "2 Lightning Bolt [M11]". Double-faced cards go by their front face's name.
    private static string Tcgplayer(List<Row> rows)
    {
        var sb = new StringBuilder();
        foreach (var g in rows.GroupBy(r => (Name: r.Card.Name.Split(" // ")[0], Set: r.Card.SetCode.ToUpperInvariant())))
            sb.Append($"{g.Sum(r => r.Qty)} {g.Key.Name} [{g.Key.Set}]\n");
        return sb.ToString();
    }

    private static decimal? MarketOf(Row r) => r.Finish switch { "foil" => r.Card.PriceUsdFoil, "etched" => r.Card.PriceUsdEtched, _ => r.Card.PriceUsd };
    private static string Asking(Row r, Selling s) =>
        Math.Round(Math.Max((MarketOf(r) ?? 0) * s.Factor, s.Floor), 2).ToString("0.00", CultureInfo.InvariantCulture);

    // TCGplayer Seller Portal → Inventory → import.
    private static string TcgplayerSeller(List<Row> rows, Selling s)
    {
        var sb = new StringBuilder("TCGplayer Id,Product Line,Set Name,Product Name,Number,Rarity,Condition,TCG Market Price,Add to Quantity,TCG Marketplace Price\n");
        foreach (var r in rows)
        {
            var id = r.Finish == "etched" && r.Card.TcgplayerEtchedId.Length > 0 ? r.Card.TcgplayerEtchedId : r.Card.TcgplayerId;
            var rarity = r.Card.Rarity.Length > 0 ? r.Card.Rarity[..1].ToUpperInvariant() : "";
            sb.Append($"{id},Magic,{Q(r.Card.SetName)},{Q(r.Card.Name)},{Q(r.Card.CollectorNumber)},{rarity},{Cond(r.Condition)}{(r.Finish == "nonfoil" ? "" : " Foil")},{MarketOf(r)?.ToString("0.00", CultureInfo.InvariantCulture)},{r.Qty},{Asking(r, s)}\n");
        }
        return sb.ToString();
    }

    private static string CardKingdomSell(List<Row> rows)
    {
        var sb = new StringBuilder("Name,Edition,Foil,Quantity\n");
        foreach (var r in rows) sb.Append($"{Q(r.Card.Name.Split(" // ")[0])},{Q(r.Card.SetName)},{(r.Finish == "nonfoil" ? 0 : 1)},{r.Qty}\n");
        return sb.ToString();
    }

    private static string SaleList(List<Row> rows, Selling s)
    {
        var sb = new StringBuilder("Title,Card,Set,Number,Finish,Condition,Quantity,Price USD\n");
        foreach (var r in rows.OrderByDescending(r => MarketOf(r) ?? 0))
        {
            var title = $"MTG {r.Card.Name} - {r.Card.SetName} #{r.Card.CollectorNumber} {ResultItemViewModel.ConditionCode(Cond(r.Condition))}"
                      + (r.Finish == "nonfoil" ? "" : r.Finish == "foil" ? " Foil" : " Etched");
            sb.Append($"{Q(title.Length > 80 ? title[..80] : title)},{Q(r.Card.Name)},{r.Card.SetCode.ToUpperInvariant()},{Q(r.Card.CollectorNumber)},{r.Finish},{Cond(r.Condition)},{r.Qty},{Asking(r, s)}\n");
        }
        return sb.ToString();
    }

    // ROCA Sorter Max export: same header and value style (rejects first with Sequence ID 0 and bin REJECT,
    // then sorted cards numbered 1, 2, 3...). Names and set names are Scryfall's, not TCGplayer's.
    private static string Roca(IReadOnlyList<ResultItemViewModel> items)
    {
        var sb = new StringBuilder("Sequence ID,Output Bin ID,Rejected,TCGp Product ID,OmniChannel ID,Product Line,Set Name,Card Name,Number,Rarity,Condition ID,Condition,Finish,TCG Market Price,Confidence,Image Path\n");
        static bool Known(ResultItemViewModel r) => r.HasResult && r.ShownCard is not null && r.Verdict is not (Verdict.NotListed or Verdict.NameOnly);
        static bool Rejected(ResultItemViewModel r) => !Known(r) || (r.IsFlagged && r.Verdict == Verdict.None);
        var ordered = items.Where(r => r.HasResult).OrderBy(r => !Rejected(r)).ThenBy(r => r.ScanNumber).ToList();
        int seq = 0;
        foreach (var r in ordered)
        {
            bool rej = Rejected(r);
            var c = Known(r) ? r.ShownCard : null;
            string finish = r.SelectedFinish?.Key ?? "nonfoil";
            string tcgId = c is null ? "" : finish == "etched" && c.TcgplayerEtchedId.Length > 0 ? c.TcgplayerEtchedId
                         : c.TcgplayerId.Length > 0 ? c.TcgplayerId : "Unavailable";
            string cond = Cond(r.Condition);
            int condId = cond switch { "Lightly Played" => 2, "Moderately Played" => 3, "Heavily Played" => 4, "Damaged" => 5, _ => 1 };
            string rarity = c?.Rarity switch
            {
                "common" => "C", "uncommon" => "U", "rare" => "R", "mythic" => "M", "special" => "S", null or "" => "",
                var x => x[..1].ToUpperInvariant(),
            };
            sb.Append(string.Join(",", new[]
            {
                rej ? "0" : (++seq).ToString(CultureInfo.InvariantCulture),
                rej ? "REJECT" : r.Bin?.Bin.ToString(CultureInfo.InvariantCulture) ?? "",
                rej ? "Y" : "N",
                tcgId, "", c is null ? "" : "Magic", Q(c?.SetName), Q(c?.Name), Q(c?.CollectorNumber), rarity,
                condId.ToString(CultureInfo.InvariantCulture), cond,
                c is null ? "" : finish switch { "foil" => "Foil", "etched" => "Etched", _ => "Normal" },
                (r.Price ?? 0m).ToString("0.##", CultureInfo.InvariantCulture),
                c is null ? "None" : r.IsFlagged ? "FAIR" : "GOOD",
                Q(r.Photo),
            }));
            sb.Append('\n');
        }
        return sb.ToString();
    }

    private static string General(List<ResultItemViewModel> items, BinSetup? bins)
    {
        var sb = new StringBuilder("Scan,Name,Set code,Set name,Collector number,Finish,Rarity,Language,Condition,Altered,Misprint,Signed,Signed by,Price USD,Price source,Average USD,TCGplayer USD,Card Kingdom USD,Cardmarket USD,Mana Pool USD,Price time,Colors,Type,Bin,Bin label,Bin reason,Binder,Pinned by,Flagged,Reviewed,Scryfall ID,Photo,Proxy\n");
        foreach (var r in items.OrderBy(i => i.ScanNumber))
        {
            var c = r.ShownCard!;
            var (p, fin) = (r.Prices, r.SelectedFinish?.Key);
            string Usd(string source) => p?.Of(source, fin)?.ToString("0.00", CultureInfo.InvariantCulture) ?? "";
            sb.Append(string.Join(",", new[]
            {
                Q(r.ScanLabel), Q(c.Name), c.SetCode.ToUpperInvariant(), Q(c.SetName), Q(c.CollectorNumber), r.SelectedFinish?.Key ?? "nonfoil",
                c.Rarity, c.LanguageName, Q(Cond(r.Condition)), TF(r.Altered), TF(r.Misprint), TF(r.Signed), Q(r.Signed ? r.SignedBy.Trim() : ""),
                r.Price?.ToString("0.00", CultureInfo.InvariantCulture) ?? "",
                p is null ? "" : PriceBook.NameOf(p.Source), p?.Average(fin)?.ToString("0.00", CultureInfo.InvariantCulture) ?? "",
                Usd("tcgplayer"), Usd("cardkingdom"), Usd("cardmarket"), Usd("manapool"), p?.Time.ToString("yyyy-MM-ddTHH:mm:ss") ?? "", c.Colors, Q(c.TypeLine),
                r.Bin?.Bin.ToString() ?? "", Q(r.Bin?.Label), Q(r.Bin?.Reason), Q(r.Bin is { } bin ? bins?.TargetOf(bin.Bin)?.Name : ""), Q(r.PinReason), Q(r.IsFlagged ? r.FlagReason : ""),
                TF(r.Verdict != Verdict.None), c.Id, Q(r.Photo), TF(r.Proxy),
            }));
            sb.Append('\n');
        }
        return sb.ToString();
    }
}
