namespace CardScanner.Core.Collection;

public sealed record PackCard(string Name, string Set, string Number, string Rarity, decimal Price, string Location);
public sealed record Pack(int Number, List<PackCard> Cards) { public decimal Value => Cards.Sum(c => c.Price); }
/// <summary>How many of each a pack gets. Rares takes rares and mythics; Any takes whatever is left.</summary>
public sealed record PackRecipe(int Commons, int Uncommons, int Rares, int Any);
/// <summary>Short: how many cards of a kind were missing over all the packs ("uncommon" → 4).</summary>
public sealed record PackResult(List<Pack> Packs, Dictionary<string, int> Short);

/// <summary>Random packs or lots from the collection: a pick list, nothing is taken out of it. Same as build_packs in the
/// machine app (inventory.py): the rares go out most valuable first, back and forth over the packs, so no pack gets
/// all the good ones.</summary>
public static class PackBuilder
{
    public static PackResult Build(IEnumerable<(PackCard Card, int Qty)> lines, int packs, PackRecipe recipe, Random? random = null)
    {
        var rnd = random ?? new Random();
        // every copy is its own entry, so two copies of a card can go to two packs
        var pool = lines.SelectMany(l => Enumerable.Range(0, l.Qty).Select(_ => new Copy(l.Card))).ToList();
        var result = Enumerable.Range(1, packs).Select(n => new Pack(n, [])).ToList();
        var missing = new Dictionary<string, int>();
        foreach (var (kind, each) in new[] { ("rare", recipe.Rares), ("uncommon", recipe.Uncommons), ("common", recipe.Commons), ("any", recipe.Any) })
        {
            if (each <= 0) continue;
            var left = pool.Where(c => !c.Used && (kind == "any" || Kind(c.Card.Rarity) == kind)).ToArray();
            rnd.Shuffle(left);
            if (kind == "rare") left = [.. left.OrderByDescending(c => c.Card.Price)];
            int need = each * packs;
            if (left.Length < need) missing[kind] = need - left.Length;
            for (int i = 0; i < Math.Min(need, left.Length); i++)
            {
                int at = i % packs, round = i / packs;
                result[round % 2 == 0 ? at : packs - 1 - at].Cards.Add(left[i].Card);
                left[i].Used = true;
            }
        }
        return new PackResult(result, missing);
    }

    private static string Kind(string rarity) => rarity.ToLowerInvariant() is "mythic" ? "rare" : rarity.ToLowerInvariant();
    private sealed class Copy(PackCard card) { public PackCard Card { get; } = card; public bool Used { get; set; } }
}
