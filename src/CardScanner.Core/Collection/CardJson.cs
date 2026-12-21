using System.Text.Json;
using System.Text.Json.Nodes;
using CardScanner.Core.Catalog;

namespace CardScanner.Core.Collection;

/// <summary>A printing in the machine app's card JSON (engine/catalog.py json()), as kept on every collection line.</summary>
public static class CardJson
{
    private static JsonArray List(string csv) =>
        [.. csv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(x => (JsonNode?)x)];

    public static string Write(CardInfo c) => new JsonObject
    {
        ["id"] = c.Id, ["name"] = c.Name, ["setCode"] = c.SetCode, ["setName"] = c.SetName, ["number"] = c.CollectorNumber,
        ["rarity"] = c.Rarity, ["colors"] = c.Colors, ["typeLine"] = c.TypeLine, ["lang"] = c.Lang, ["finishes"] = List(c.Finishes),
        ["prices"] = new JsonObject { ["nonfoil"] = c.PriceUsd, ["foil"] = c.PriceUsdFoil, ["etched"] = c.PriceUsdEtched },
        ["imageUrl"] = c.ImageUrl, ["promoTypes"] = List(c.PromoTypes), ["frame"] = c.Frame,
        ["tcgplayerId"] = c.TcgplayerId, ["tcgplayerEtchedId"] = c.TcgplayerEtchedId,
        ["releasedAt"] = c.ReleasedAt, ["setType"] = c.SetType, ["manaValue"] = c.ManaValue,
    }.ToJsonString();

    /// <summary>Null when the text isn't a card.</summary>
    public static CardInfo? Read(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var e = doc.RootElement;
            if (e.ValueKind != JsonValueKind.Object) return null;
            string S(string name) => !e.TryGetProperty(name, out var v) ? "" : v.ValueKind switch
            {
                JsonValueKind.String => v.GetString() ?? "",
                JsonValueKind.Number => v.GetRawText(),
                JsonValueKind.Array => string.Join(",", v.EnumerateArray().Select(x => x.ToString())),
                _ => "",
            };
            static decimal? Number(JsonElement o, string name) =>
                o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDecimal() : null;
            var prices = e.TryGetProperty("prices", out var p) ? p : default;
            return new CardInfo(S("id"), S("name"), S("setCode"), S("setName"), S("number"), S("releasedAt"), S("frame"), S("finishes"),
                S("promoTypes"), "", Number(prices, "nonfoil"), Number(prices, "foil"), Number(prices, "etched"), S("imageUrl"), S("rarity"),
                S("colors"), S("typeLine"), S("lang") is { Length: > 0 } lang ? lang : "en", S("tcgplayerId"), S("tcgplayerEtchedId"))
            { SetType = S("setType"), ManaValue = Number(e, "manaValue") };
        }
        catch (JsonException) { return null; }
    }
}
