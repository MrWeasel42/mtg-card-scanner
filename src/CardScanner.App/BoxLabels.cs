using System.Net;
using System.Text;
using CardScanner.App.ViewModels;
using CardScanner.Core.Cloud;
using CardScanner.Core.Collection;
using QRCoder;

namespace CardScanner.App;

/// <summary>What one bin of a session holds, for its label.</summary>
public sealed record BinContents(int Bin, string Rule, int Cards, decimal Value, string First, string Last, IReadOnlyList<string> Sets)
{
    public static List<BinContents> Of(IEnumerable<SessionCard> cards, IReadOnlyList<string> rules) =>
        [.. cards.Where(c => c.Card is not null && c.Bin > 0).GroupBy(c => c.Bin).OrderBy(g => g.Key).Select(g =>
        {
            var names = g.Select(c => c.Card!.Name).Order(StringComparer.CurrentCultureIgnoreCase).ToList();
            return new BinContents(g.Key, g.Key <= rules.Count ? rules[g.Key - 1] : "", g.Count(), g.Sum(c => c.Price ?? 0), names[0], names[^1],
                [.. g.GroupBy(c => c.Card!.SetCode.ToUpperInvariant()).OrderByDescending(s => s.Count()).Select(s => s.Key)]);
        })];
}

/// <summary>Printable box labels, one per bin, 3.5 × 1.2 in (89 × 30 mm): what's in it, and a QR code that opens that box in
/// the phone and web app. A page for the browser, which does the printing.</summary>
public static class BoxLabels
{
    private const string Site = "https://schmidt-tcg.vercel.app/#folder/";

    /// <param name="folderOf">the cloud id of a box by its name; null = no QR code</param>
    public static string Html(string session, IEnumerable<(BinContents Bin, string Title)> labels, Func<string, string?> folderOf)
    {
        static string E(string s) => WebUtility.HtmlEncode(s);
        var sb = new StringBuilder($$"""
            <!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Box labels: {{E(session)}}</title><style>
            body { font: 9pt/1.3 "Segoe UI", sans-serif; margin: 12px; color: #000; background: #fff }
            .sheet { display: flex; flex-wrap: wrap; gap: 3mm }
            .label { box-sizing: border-box; width: 89mm; height: 30mm; padding: 2mm; border: 1px dashed #999; display: flex; gap: 3mm; overflow: hidden; break-inside: avoid }
            .qr, .qr svg { width: 25mm; height: 25mm; flex: none }
            .t { font-size: 12pt; font-weight: 700; line-height: 1.15 }
            .text { min-width: 0 } .text div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
            @media print { .noprint { display: none } body { margin: 0 } }
            </style></head><body><p class="noprint"><button onclick="print()">Print</button> Print at 100% scale. Each label is 3.5 × 1.2 in (89 × 30 mm).</p><div class="sheet">
            """);
        foreach (var (b, title) in labels)
        {
            sb.Append("<div class=\"label\">");
            if (folderOf(title) is { } id) sb.Append($"<div class=\"qr\">{Qr(Site + id)}</div>");
            sb.Append($"<div class=\"text\"><div class=\"t\">{E(title)}</div><div>{E(b.Rule)}</div><div>{E(b.First == b.Last ? b.First : $"{b.First} → {b.Last}")}</div>")
              .Append($"<div>{E(string.Join(" · ", b.Sets.Take(6)))}{(b.Sets.Count > 6 ? $" +{b.Sets.Count - 6}" : "")}</div>")
              .Append($"<div><b>{b.Cards} card{(b.Cards == 1 ? "" : "s")} · {Numbers.Dollars(b.Value)}</b> · {DateTime.Now:MMM d, yyyy}</div></div></div>");
        }
        return sb.Append("</div></body></html>").ToString();
    }

    private static string Qr(string url)
    {
        using var data = QRCodeGenerator.GenerateQrCode(url, QRCodeGenerator.ECCLevel.M);
        using var svg = new SvgQRCode(data);
        return svg.GetGraphic(4, "#000000", "#ffffff", drawQuietZones: false, sizingMode: SvgQRCode.SizingMode.ViewBoxAttribute);
    }

    /// <summary>The box a name stands for: the binder with that name, else the one a sync will make for it.</summary>
    public static Func<string, string?> Folders(Inventory inv, string? user)
    {
        var known = inv.Binders().GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().Id, StringComparer.OrdinalIgnoreCase);
        return name => user is null || name.Trim().Length == 0 ? null : known.GetValueOrDefault(name.Trim()) ?? CloudSync.BoxId(user, name.Trim());
    }
}
