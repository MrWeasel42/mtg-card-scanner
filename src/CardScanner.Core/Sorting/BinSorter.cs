using System.Globalization;
using System.Text.Json.Serialization;

namespace CardScanner.Core.Sorting;

/// <summary>Quick presets that fill the bins in one go (each bin can then be edited on its own). Saved with the
/// same names as the machine app (machine/sorter/rules.py), so "Mana value" keeps its space.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<SortBy>))]
public enum SortBy
{
    Price, Alphabet, Color, Rarity, Set, Type,
    [JsonStringEnumMemberName("Mana value")] ManaValue,
    Finish,
    /// <summary>Pull out the cards worth at least <see cref="BinSetup.SiftMin"/> first (bin 1), then sort the rest by <see cref="BinSetup.ThenBy"/>.</summary>
    Sift,
}

/// <summary>What one condition looks at. The same kinds, in the same order, as the machine app's KINDS.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<RuleKind>))]
public enum RuleKind
{
    Price, Color, Letters, Rarity, Set, Type, ManaValue, Foil, Released, SetType, Legal, Reserved, Language,
    GameChanger, Banned, Treatment, Rotation, Copies, List, Overflow, Anything, Deck,
}

/// <summary>What the session already holds when a card is placed: cards in each bin since it was last emptied
/// (for lot sizes) and earlier copies of this same card (for the Copies condition).</summary>
public sealed class SortContext
{
    /// <summary>Cards in each bin now (bin number → count), since that bin was last emptied.</summary>
    public IReadOnlyDictionary<int, int> Counts { get; init; } = new Dictionary<int, int>();
    /// <summary>Bins the machine's level sensors say are full: bins that fill in order skip them.</summary>
    public IReadOnlySet<int> Full { get; init; } = new HashSet<int>();
    /// <summary>Earlier cards this session that are the same printing.</summary>
    public int CopiesExact { get; init; }
    /// <summary>Earlier cards this session with the same name (any printing).</summary>
    public int CopiesName { get; init; }
}

/// <summary>
/// One condition: a kind and its settings, plus <see cref="Not"/> to turn it around. A bin's rule is a condition
/// with bin options on top (<see cref="BinRule"/>); its AND conditions and OR groups are plain conditions.
/// The JSON is the machine app's (rules.py docstring), so a setup saved on either side sorts the same way.
/// </summary>
public class BinCondition
{
    public RuleKind Kind { get; set; } = RuleKind.Price;
    /// <summary>Price in USD, mana value, release year, or (Copies) how many copies came before. Both ends included;
    /// either may be open. A card on the edge between two price bins goes to the first of them.</summary>
    public decimal? Min { get; set; }
    public decimal? Max { get; set; }
    /// <summary>W, U, B, R, G, M (multicolour), C (colourless), L (lands). A card counts as one of these (front face).</summary>
    public List<string> Colors { get; set; } = [];
    /// <summary>First letters of the name, e.g. "A-F" or "A-F, Q". "#" = starts with a number or symbol. Longer
    /// prefixes ("SA-SH", "SOL") work too (the machine's full-sort planner makes them).</summary>
    public string Letters { get; set; } = "";
    /// <summary>common, uncommon, rare, mythic, special (special also covers bonus).</summary>
    public List<string> Rarities { get; set; } = [];
    /// <summary>Set codes, e.g. MH3, MH2.</summary>
    public List<string> Sets { get; set; } = [];
    /// <summary>Types, supertypes or subtypes on the front face: Creature, Land, Legendary, Equipment, Goblin…</summary>
    public List<string> Types { get; set; } = [];
    /// <summary>nonfoil, foil, etched.</summary>
    public List<string> Finishes { get; set; } = [];
    /// <summary>Scryfall set types: core, expansion, masters, commander…</summary>
    public List<string> SetTypes { get; set; } = [];
    /// <summary>Legal / Banned: standard, pioneer, modern, legacy, vintage, commander, pauper.</summary>
    public List<string> Formats { get; set; } = [];
    /// <summary>en, ja, de, fr, es, it, pt, ru, ko, zhs, zht, other.</summary>
    public List<string> Languages { get; set; } = [];
    /// <summary>borderless, showcase, extendedart, fullart, retro, serialized, promo, inverted, etchedframe, textless.</summary>
    public List<string> Treatments { get; set; } = [];
    /// <summary>Copies: "exact" = same printing, "name" = same card name.</summary>
    public string DupeBy { get; set; } = "exact";
    /// <summary>Deck / List: the pasted list (any common text format).</summary>
    public string DeckList { get; set; } = "";
    /// <summary>Deck / List: the list is this deck from the Decks page; blank = typed or pasted. <see cref="DeckList"/> then
    /// holds the deck as it last was, and is filled in again when a sort starts (<see cref="BinSetup.UseDecks"/>).</summary>
    public string DeckId { get; set; } = "";
    public string DeckName { get; set; } = "";
    /// <summary>Only the copies of the deck's cards that aren't in the collection yet.</summary>
    public bool DeckMissing { get; set; }
    /// <summary>The condition fits when the card does NOT match it. A card missing the fact (an old catalog with no
    /// mana value) never fits, turned around or not.</summary>
    public bool Not { get; set; }

    public static readonly string[] ColorCodes = ["W", "U", "B", "R", "G", "M", "C", "L"];
    public static readonly string[] ColorNames = ["White", "Blue", "Black", "Red", "Green", "Multicolor", "Colorless", "Lands"];
    public static readonly string[] RarityCodes = ["common", "uncommon", "rare", "mythic", "special"];
    public static readonly string[] TypeNames = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle"];
    public static readonly string[] FinishCodes = ["nonfoil", "foil", "etched"];
    public static readonly string[] FinishNames = ["Non-foil", "Foil", "Etched foil"];
    public static readonly string[] FormatCodes = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"];
    public static readonly string[] SetTypeCodes = ["core", "expansion", "masters", "commander", "draft_innovation", "funny", "promo", "token", "memorabilia"];
    public static readonly string[] LanguageCodes = ["en", "ja", "de", "fr", "es", "it", "pt", "ru", "ko", "zhs", "zht", "other"];
    public static readonly string[] LanguageNames = ["English", "Japanese", "German", "French", "Spanish", "Italian", "Portuguese", "Russian",
                                                     "Korean", "Chinese (Simplified)", "Chinese (Traditional)", "Other (Hebrew, Latin, ...)"];
    public static readonly string[] TreatmentCodes = ["borderless", "showcase", "extendedart", "fullart", "retro", "serialized", "promo", "inverted", "etchedframe", "textless"];
    public static readonly string[] TreatmentNames = ["Borderless", "Showcase", "Extended art", "Full art", "Retro / old frame", "Serialized",
                                                      "Promo (stamped, prerelease…)", "Inverted", "Etched frame", "Textless"];

    /// <summary>Just the condition's own fields (what an AND / OR condition keeps).</summary>
    public BinCondition CloneCondition() => CopyTo(new BinCondition());

    protected T CopyTo<T>(T o) where T : BinCondition
    {
        o.Kind = Kind; o.Min = Min; o.Max = Max; o.Colors = [.. Colors]; o.Letters = Letters; o.Rarities = [.. Rarities];
        o.Sets = [.. Sets]; o.Types = [.. Types]; o.Finishes = [.. Finishes]; o.SetTypes = [.. SetTypes]; o.Formats = [.. Formats];
        o.Languages = [.. Languages]; o.Treatments = [.. Treatments]; o.DupeBy = DupeBy; o.DeckList = DeckList; o.Not = Not;
        o.DeckId = DeckId; o.DeckName = DeckName; o.DeckMissing = DeckMissing;
        return o;
    }

    internal static string Money(decimal d) =>
        "$" + (d == Math.Floor(d) ? d.ToString("0", CultureInfo.InvariantCulture) : d.ToString("0.##", CultureInfo.InvariantCulture));
    private static string Int(decimal d) => ((long)d).ToString(CultureInfo.InvariantCulture);
    private static string Cap(string s) => s.Length == 0 ? s : char.ToUpperInvariant(s[0]) + s[1..];

    private static string RangeText(decimal? lo, decimal? hi) => (lo, hi) switch
    {
        (null, null) => "any",
        (null, { } h) => $"up to {Int(h)}",
        ({ } l, null) => $"{Int(l)}+",
        ({ } l, { } h) => l == h ? Int(l) : $"{Int(l)}–{Int(h)}",
    };

    private static string Names(IEnumerable<string> picked, string[] codes, string[] names) =>
        string.Join(" + ", codes.Select((c, i) => (c, i)).Where(x => picked.Contains(x.c)).Select(x => names[x.i]));

    /// <summary>Words for this condition alone (no name, NOT, AND / OR or lot size).</summary>
    public string DescribeCondition()
    {
        switch (Kind)
        {
            case RuleKind.Price:
                return (Min, Max) switch
                {
                    (null, null) => "Any price",
                    (null, { } hi) => $"Up to {Money(hi)}",
                    ({ } lo, null) => $"Over {Money(lo)}",
                    ({ } lo, { } hi) => $"{Money(lo)}–{Money(hi)[1..]}",
                };
            case RuleKind.Color:
                return Colors.Count == 0 ? "No colors picked" : Names(Colors, ColorCodes, ColorNames);
            case RuleKind.Letters:
                var parts = LetterRanges().Select(r => r == "#" ? "Numbers / symbols" : r.Length == 3 && r[1] == '-' ? $"{r[0]}–{r[2]}" : r).ToList();
                return parts.Count == 0 ? "No letters set" : string.Join(", ", parts);
            case RuleKind.Rarity:
                return Rarities.Count == 0 ? "No rarity picked"
                     : string.Join(" + ", RarityCodes.Where(Rarities.Contains).Select(r => r == "special" ? "Special / bonus" : Cap(r)));
            case RuleKind.Set:
                return Sets.Count == 0 ? "No sets listed" : string.Join(", ", Sets.Select(s => s.ToUpperInvariant()));
            case RuleKind.Type:
            {
                var ts = TypeNames.Where(Types.Contains).Concat(Types.Where(t => !TypeNames.Contains(t))).ToList();
                return ts.Count == 0 ? "No types picked" : string.Join(" + ", ts);
            }
            case RuleKind.ManaValue:
                return "Mana value " + RangeText(Min, Max);
            case RuleKind.Foil:
                return Names(Finishes, FinishCodes, FinishNames) is { Length: > 0 } f ? f : "No finish picked";
            case RuleKind.Released:
                return "Released " + RangeText(Min, Max);
            case RuleKind.SetType:
                return SetTypes.Count == 0 ? "No set type picked" : string.Join(" + ", SetTypes.Select(t => Cap(t.Replace('_', ' ')))) + " sets";
            case RuleKind.Legal:
                return Formats.Count == 0 ? "No format picked" : "Legal in " + string.Join(", ", Formats.Select(Cap));
            case RuleKind.Reserved:
                return "Reserved List";
            case RuleKind.GameChanger:
                return "Commander Game Changers";
            case RuleKind.Banned:
                return Formats.Count == 0 ? "No format picked" : "Banned in " + string.Join(", ", Formats.Select(Cap));
            case RuleKind.Treatment:
                return Names(Treatments, TreatmentCodes, TreatmentNames) is { Length: > 0 } t ? t : "No treatment picked";
            case RuleKind.Rotation:
                return "Standard: next sets to rotate";
            case RuleKind.Language:
                return Names(Languages, LanguageCodes, LanguageNames) is { Length: > 0 } l ? l : "No language picked";
            case RuleKind.Copies:
            {
                string what = DupeBy == "name" ? "same name" : "same printing";
                if (Max == 0 && Min is null or 0) return $"First copy ({what})";
                if (Max is null) return $"Copy {Int((Min ?? 0) + 1)}+ ({what})";
                return $"Copies {Int((Min ?? 0) + 1)}–{Int(Max.Value + 1)} ({what})";
            }
            case RuleKind.List:
            {
                var d = Sorting.DeckList.Parse(DeckList);
                if (DeckId.Length > 0) return DeckLabel(d);
                return d.Count == 0 ? "Empty card list" : $"On list ({d.Count} cards)";
            }
            case RuleKind.Overflow:
                return "Overflow";
            case RuleKind.Deck:
            {
                var d = Sorting.DeckList.Parse(DeckList);
                if (DeckId.Length > 0) return DeckLabel(d);
                return d.Count == 0 ? "Empty deck list" : $"Deck ({Sorting.DeckList.TotalCards(d)} cards)";
            }
            default:
                return "Everything else";
        }
    }

    private string DeckLabel(List<DeckEntry> d) => $"{DeckName} ({Sorting.DeckList.TotalCards(d)} {(DeckMissing ? "missing" : "cards")})";

    /// <summary>"A-F, Q, #" → ["A-F", "Q", "#"].</summary>
    public List<string> LetterRanges() =>
        Letters.ToUpperInvariant().Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(r => new string(r.Where(ch => char.IsLetter(ch) || ch is '-' or '#').ToArray()))
            .Where(r => r.Length > 0).ToList();

    private bool InBounds(decimal v) => (Min is not { } lo || v >= lo) && (Max is not { } hi || v <= hi);

    /// <summary>Does the card fit, before NOT? Null when the card doesn't carry the fact (an old catalog).</summary>
    public bool? Fits(CardFacts c, SortContext? ctx = null)
    {
        switch (Kind)
        {
            case RuleKind.Price: return c.Price is { } p ? InBounds(p) : null;
            case RuleKind.ManaValue: return c.ManaValue is { } mv ? InBounds(mv) : null;
            case RuleKind.Released: return c.ReleasedYear is { } y ? InBounds(y) : null;
            case RuleKind.Color: return Colors.Contains(ColorCodes[BinSorter.ColorIndex(c.Colors, c.TypeLine)]);
            case RuleKind.Letters:
            {
                char first = BinSorter.FirstLetter(c.Name);
                var key = BinSorter.NameKey(c.Name);
                return LetterRanges().Any(r => r == "#" ? first == '\0' : first != '\0' && InRange(key, r));
            }
            case RuleKind.Rarity:
            {
                var r = c.Rarity.ToLowerInvariant();
                if (r is not ("common" or "uncommon" or "rare" or "mythic")) r = "special";
                return Rarities.Contains(r);
            }
            case RuleKind.Set: return Sets.Any(s => s.Equals(c.SetCode, StringComparison.OrdinalIgnoreCase));
            case RuleKind.Type:
            {
                // types, supertypes and subtypes of the front face, as words
                var words = c.TypeLine.Split(" // ")[0].Replace('—', ' ').ToLowerInvariant()
                             .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).ToHashSet();
                return Types.Any(t => words.Contains(t.ToLowerInvariant()));
            }
            case RuleKind.Foil: return Finishes.Contains(c.Finish is { Length: > 0 } f ? f : "nonfoil");
            case RuleKind.SetType:
                return c.SetType is { Length: > 0 } st ? SetTypes.Any(t => t.Equals(st, StringComparison.OrdinalIgnoreCase)) : null;
            case RuleKind.Legal: return c.Legal is { } legal ? Formats.Any(legal.Contains) : null;
            case RuleKind.GameChanger:
                return c.GameChanger is null && c.Layout is null ? null : c.GameChanger == true;
            case RuleKind.Banned:
                return c.Banned is null && c.Layout is null ? null : Formats.Any(f => c.Banned?.Contains(f) == true);
            case RuleKind.Treatment:
            {
                if (c.Layout is null && c.BorderColor is null) return null;              // an old catalog: no frame data
                var fe = c.FrameEffects; var pt = c.PromoTypes;
                bool Has(string t) => t switch
                {
                    "borderless" => c.BorderColor == "borderless",
                    "showcase" or "extendedart" or "inverted" => fe.Contains(t),
                    "fullart" => c.FullArt,
                    "retro" => c.Frame is "1993" or "1997",
                    "serialized" => pt.Contains("serialized"),
                    "promo" => pt.Any(x => x is not ("boosterfun" or "serialized")) || c.SetType == "promo",
                    "etchedframe" => fe.Contains("etched"),
                    "textless" => pt.Contains("textless") || fe.Contains("textless"),
                    _ => false,
                };
                return Treatments.Any(Has);
            }
            case RuleKind.Rotation: return c.RotatesNext;
            case RuleKind.Language:
            {
                var lg = (c.Lang is { Length: > 0 } l ? l : "en").ToLowerInvariant();
                return Languages.Contains(LanguageCodes.Contains(lg) ? lg : "other");
            }
            case RuleKind.Reserved: return c.Reserved;
            case RuleKind.Copies:
                return InBounds(DupeBy == "name" ? ctx?.CopiesName ?? 0 : ctx?.CopiesExact ?? 0);
            case RuleKind.List:
                return Sorting.DeckList.Parse(DeckList).Any(e => Sorting.DeckList.SameCard(e.Name, c.Name));
            case RuleKind.Overflow:
            case RuleKind.Deck:
                return false;
            default:
                return true;
        }
    }

    /// <summary>The condition with NOT applied; a card missing the fact never fits.</summary>
    public bool ConditionMatches(CardFacts c, SortContext? ctx = null) =>
        Fits(c, ctx) is { } v && (Not && Kind != RuleKind.Anything ? !v : v);

    /// <summary>"SA-SH": prefix ranges on the name's letters; "A-F" / "Q": the first letter.</summary>
    private static bool InRange(string key, string r)
    {
        if (key.Length == 0) return false;
        var parts = r.Split('-', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return false;
        if (parts[0].Length > 1 || parts[^1].Length > 1)
        {
            string lo = parts[0], hi = parts[^1];
            return string.CompareOrdinal(key[..Math.Min(lo.Length, key.Length)], lo) >= 0
                && string.CompareOrdinal(key[..Math.Min(hi.Length, key.Length)], hi) <= 0;
        }
        char c = key[0];
        return c >= parts[0][0] && c <= parts[^1][0];
    }
}

/// <summary>
/// The rule for one bin: which cards it takes. Bins are tried in order from the feeder (bin 1 first), priority bins
/// (<see cref="Trump"/>) before all the others; the first bin whose rule fits gets the card. Anything no bin takes,
/// and every flagged card, goes to the end bin.
/// A rule fits when its own condition AND every <see cref="Also"/> condition fit, or when every condition of any one
/// of its <see cref="OrGroups"/> fits.
/// </summary>
public sealed class BinRule : BinCondition
{
    /// <summary>Your own name for the bin; blank = described from the rule.</summary>
    public string Name { get; set; } = "";
    /// <summary>Deck bin: false = any printing of a listed card counts; true = only the printing the list names
    /// (set + collector number). Lines with no printing named still take any printing.</summary>
    public bool ExactPrinting { get; set; }
    /// <summary>Priority bin: tried before every other bin, whatever its number.</summary>
    public bool Trump { get; set; }
    /// <summary>Lot size: the bin takes this many cards, then it is full (until it's emptied) and the card goes to
    /// the next bin that fits, then an Overflow bin, then the end bin. Null = no limit.</summary>
    public int? Limit { get; set; }
    /// <summary>AND: every one of these must fit as well.</summary>
    public List<BinCondition> Also { get; set; } = [];
    /// <summary>OR: or any one of these groups (each group is an AND of its conditions).</summary>
    public List<List<BinCondition>> OrGroups { get; set; } = [];

    public BinRule Clone()
    {
        var r = CopyTo(new BinRule());
        r.Name = Name; r.ExactPrinting = ExactPrinting; r.Trump = Trump; r.Limit = Limit;
        r.Also = [.. Also.Select(x => x.CloneCondition())];
        r.OrGroups = [.. OrGroups.Select(g => g.Select(x => x.CloneCondition()).ToList())];
        return r;
    }

    [JsonIgnore] public string Label =>
        (Name.Trim() is { Length: > 0 } n ? n : Describe()) + (Limit is > 0 ? $" · lot of {Limit}" : "");

    /// <summary>Words for the whole rule: NOT, its condition, its AND conditions and OR groups (no name or lot size).</summary>
    public string Describe()
    {
        static string One(BinCondition x) => (x.Not ? "not " : "") + x.DescribeCondition();
        var text = (Not && Kind != RuleKind.Anything ? "Not " : "") + DescribeCondition();
        foreach (var x in Also) text += " and " + One(x);
        foreach (var g in OrGroups.Where(g => g.Count > 0)) text += " or " + string.Join(" and ", g.Select(One));
        return text;
    }

    /// <summary>Does this bin's rule fit the card? Its own condition AND every Also; or any one of its OrGroups.</summary>
    public bool Matches(CardFacts c, SortContext? ctx = null) =>
        (ConditionMatches(c, ctx) && Also.All(x => x.ConditionMatches(c, ctx)))
        || OrGroups.Any(g => g.Count > 0 && g.All(x => x.ConditionMatches(c, ctx)));
}

/// <summary>The binder or box a bin's cards go to in the collection. Kind: binder, box, trade, list or deckbox.</summary>
public sealed record BinTarget(string Name, string Kind = "box");

/// <summary>
/// The machine's bins. Bins are numbered from the feeder: 1 is the first door, the last bin in use is the end of
/// the line and always takes the Flagged cards (not identified, not sure, no price) and anything no other bin
/// takes. Turning bins off (the 3-bin prototype uses 3 of the 10) sends anything meant for a bin that's off to the
/// end bin as well.
/// </summary>
public sealed class BinSetup
{
    public const int MaxBins = 10;

    /// <summary>How many bins the machine has switched on, counted from the feeder (2..10).</summary>
    public int BinsInUse { get; set; } = 3;

    /// <summary>One rule per bin 1..9 (index 0 = bin 1); null = the bin takes nothing. Bin 10 is only ever the end bin.
    /// Empty on settings saved by older versions: filled from the preset below.</summary>
    public List<BinRule?> Rules { get; set; } = [];

    // The preset the rules were made from (and what older versions saved).
    public SortBy By { get; set; } = SortBy.Price;
    public List<decimal> PriceBreaks { get; set; } = [1m, 5m, 10m, 25m, 50m];
    public List<string> AlphaRanges { get; set; } = ["A-F", "G-K", "L-R", "S-Z"];
    public List<string> SetGroups { get; set; } = [];
    /// <summary>"Sift, then sort": cards worth at least this much go to bin 1 first.</summary>
    public decimal SiftMin { get; set; } = 10m;
    /// <summary>"Sift, then sort": what the rest are sorted by (anything but Price or Sift).</summary>
    public SortBy ThenBy { get; set; } = SortBy.Color;

    // ---- run options: the same keys as the machine app's setup (rules.py SETUP_DEFAULTS)
    /// <summary>Identify and record every card, but sort nothing: they all go to the end bin.</summary>
    public bool ScanOnly { get; set; }
    /// <summary>Price to use for a card that has none (null = no stand-in: a price-sorted setup flags it).</summary>
    public decimal? MissingPrice { get; set; }
    /// <summary>Multiply prices by the factor for the card's condition.</summary>
    public bool ConditionPricing { get; set; }
    public Dictionary<string, decimal> ConditionMultipliers { get; set; } = RunOptions.DefaultMultipliers();
    /// <summary>Alert for cards worth at least this much (null = off).</summary>
    public decimal? AlertAbove { get; set; }
    /// <summary>Alert when one of these cards is scanned (a card list, one per line).</summary>
    public string Watch { get; set; } = "";
    /// <summary>The watch list is this deck from the Decks page (see <see cref="BinCondition.DeckId"/>); blank = typed.</summary>
    public string WatchDeckId { get; set; } = "";
    public string WatchDeckName { get; set; } = "";
    public bool WatchDeckMissing { get; set; }
    /// <summary>The condition scanned cards start with.</summary>
    public string DefaultCondition { get; set; } = "Near Mint";
    /// <summary>Where each bin's cards go in the collection, by bin number. A bin without one goes where the session goes.</summary>
    public Dictionary<int, BinTarget> BinTargets { get; set; } = [];

    /// <summary>The binder or box for a card that dropped into this bin; null = none picked.</summary>
    public BinTarget? TargetOf(int bin) => BinTargets?.GetValueOrDefault(bin) is { Name.Length: > 0 } t ? t : null;

    public BinSetup Clone() => new()
    {
        ScanOnly = ScanOnly, MissingPrice = MissingPrice, ConditionPricing = ConditionPricing, AlertAbove = AlertAbove,
        ConditionMultipliers = new(ConditionMultipliers ?? []), Watch = Watch, DefaultCondition = DefaultCondition,
        WatchDeckId = WatchDeckId, WatchDeckName = WatchDeckName, WatchDeckMissing = WatchDeckMissing,
        BinTargets = new(BinTargets ?? []),
        BinsInUse = BinsInUse, By = By, PriceBreaks = [.. PriceBreaks], AlphaRanges = [.. AlphaRanges], SetGroups = [.. SetGroups],
        SiftMin = SiftMin, ThenBy = ThenBy, Rules = [.. Rules.Select(r => r?.Clone())],
    };

    /// <summary>Fills every list that comes from a deck with the deck as it is now. A deck that can't be found (deleted, or
    /// signed out) keeps the list it had.</summary>
    /// <param name="deck">deck id, only the missing cards → its name and list, or null</param>
    public void UseDecks(Func<string, bool, (string Name, string List)?> deck)
    {
        foreach (var c in DeckConditions())
            if (deck(c.DeckId, c.DeckMissing) is { } d) (c.DeckName, c.DeckList) = d;
        if (WatchDeckId.Length > 0 && deck(WatchDeckId, WatchDeckMissing) is { } w) (WatchDeckName, Watch) = w;
    }

    /// <summary>A bin or the watch list uses one of the decks.</summary>
    public bool UsesDecks() => WatchDeckId.Length > 0 || DeckConditions().Any();

    private IEnumerable<BinCondition> DeckConditions() =>
        Rules.OfType<BinRule>().SelectMany(r => new BinCondition[] { r }.Concat(r.Also).Concat(r.OrGroups.SelectMany(g => g)))
             .Where(c => c is { DeckId.Length: > 0, Kind: RuleKind.Deck or RuleKind.List });

    public int FlaggedBin => Math.Clamp(BinsInUse, 1, MaxBins);

    /// <summary>The rules, made from the preset if none were saved. Always MaxBins - 1 long.</summary>
    public List<BinRule?> EffectiveRules()
    {
        var rules = Rules.Count > 0 ? Rules : BinSorter.PresetRules(this);
        var list = rules.Take(MaxBins - 1).ToList();
        while (list.Count < MaxBins - 1) list.Add(null);
        return list;
    }

    /// <summary>Replaces the rules with the ones the preset makes, spread over every bin but the end one.</summary>
    public void ApplyPreset(SortBy by)
    {
        By = by;
        Rules = BinSorter.PresetRules(this, scaled: true);
    }

    /// <summary>Are the bins still exactly what Fill made for this many bins (nothing edited by hand)?</summary>
    public bool IsPreset()
    {
        if (By == SortBy.Set || Rules.Count == 0) return false;
        var made = Clone();
        made.ApplyPreset(By);
        static string Json(List<BinRule?> r)
        {
            var list = r.Take(MaxBins - 1).ToList();
            while (list.Count > 0 && list[^1] is null) list.RemoveAt(list.Count - 1);
            return System.Text.Json.JsonSerializer.Serialize(list);
        }
        return Json(Rules) == Json(made.Rules);
    }

    /// <summary>A different number of bins: bins filled from a preset are filled again to use them all; bins set
    /// up by hand are left as they are (any past the end bin just aren't used). True when the bins were refilled.</summary>
    public bool Resize(int binsInUse)
    {
        int n = Math.Clamp(binsInUse, 2, MaxBins);
        bool refill = n != BinsInUse && IsPreset();
        BinsInUse = n;
        if (refill) ApplyPreset(By);
        return refill;
    }
}

/// <summary>What the rules look at for one card (the printing and finish as identified).</summary>
public sealed record CardFacts(
    string Name,
    decimal? Price,
    string Colors,
    string TypeLine,
    string Rarity,
    string SetCode,
    string CollectorNumber,
    bool Flagged,
    string? FlagReason = null)
{
    // The facts the newer rule kinds look at. Null = not known (an older card catalog): such a condition never fits.
    public decimal? ManaValue { get; init; }
    /// <summary>nonfoil, foil or etched (blank = nonfoil).</summary>
    public string? Finish { get; init; }
    public int? ReleasedYear { get; init; }
    public string? SetType { get; init; }
    /// <summary>Formats the card is legal in.</summary>
    public IReadOnlyCollection<string>? Legal { get; init; }
    public bool? Reserved { get; init; }
    public string Lang { get; init; } = "en";
    public bool? GameChanger { get; init; }
    /// <summary>Formats the card is banned in.</summary>
    public IReadOnlyCollection<string>? Banned { get; init; }
    /// <summary>Set only by newer catalogs (so a missing Game Changer / banned / frame fact means "no", not "unknown").</summary>
    public string? Layout { get; init; }
    public string? BorderColor { get; init; }
    public IReadOnlyCollection<string> FrameEffects { get; init; } = [];
    public IReadOnlyCollection<string> PromoTypes { get; init; } = [];
    public bool FullArt { get; init; }
    public string? Frame { get; init; }
    /// <summary>From one of the oldest Standard sets (rotates out next).</summary>
    public bool? RotatesNext { get; init; }
}

/// <summary>Where a card goes. <see cref="WantedBin"/> is the bin whose rule took it, with every bin on (0 = Flagged).</summary>
public sealed record BinChoice(int Bin, string Label, int WantedBin, string Reason, int DeckBin = 0, int DeckLine = -1)
{
    /// <summary>The card went to a deck bin and filled this line of its list (so the session can count it).</summary>
    public bool IsDeckHit => DeckLine >= 0;
    public bool Rerouted => WantedBin != 0 && WantedBin != Bin;
}

public static class BinSorter
{
    public static readonly string[] ColorCategories = BinRule.ColorNames;
    public static readonly string[] RarityCategories = ["Common", "Uncommon", "Rare", "Mythic", "Special / bonus"];

    /// <summary>The facts the rules look at, for one printing from the catalog (with the price and finish as
    /// identified).</summary>
    public static CardFacts Facts(Catalog.CardInfo card, decimal? price, string? finish, bool flagged = false, string? flagReason = null)
    {
        static List<string>? Split(string? v) => v is null ? null : [.. v.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)];
        return new CardFacts(card.Name, price, card.Colors, card.TypeLine, card.Rarity, card.SetCode, card.CollectorNumber, flagged, flagReason)
        {
            ManaValue = card.ManaValue, Finish = finish,
            ReleasedYear = card.ReleasedAt.Length >= 4 && int.TryParse(card.ReleasedAt[..4], out var y) ? y : null,
            SetType = card.SetType.Length > 0 ? card.SetType : null, Legal = Split(card.Legal), Reserved = card.Reserved, Lang = card.Lang,
            GameChanger = card.GameChanger, Banned = Split(card.Banned), Layout = card.Layout,
            BorderColor = card.BorderColor.Length > 0 ? card.BorderColor : null, FrameEffects = Split(card.FrameEffects) ?? [],
            PromoTypes = Split(card.PromoTypes) ?? [], FullArt = card.FullArt, Frame = card.Frame, RotatesNext = card.RotatesNext,
        };
    }

    /// <summary>The bins' rules as labels, bin 1 first, skipping empty bins.</summary>
    public static List<string> Categories(BinSetup s) => [.. s.EffectiveRules().Where(r => r is not null).Select(r => r!.Label)];

    /// <summary>Label for each bin 1..10 as the machine is set up now ("off" past the bins in use).</summary>
    public static List<string> BinLabels(BinSetup s)
    {
        var rules = s.EffectiveRules();
        var labels = new List<string>();
        for (int b = 1; b <= BinSetup.MaxBins; b++)
        {
            if (b > s.BinsInUse) labels.Add("off");
            else if (b == s.FlaggedBin) labels.Add(EndLabel(s));
            else labels.Add(rules[b - 1]?.Label ?? "(empty)");
        }
        return labels;
    }

    /// <summary>A bin before the end takes every card left over ("Everything else" with no lot size and no AND),
    /// so the end bin only gets the Flagged cards.</summary>
    public static bool CatchesAll(BinSetup s)
    {
        var rules = s.EffectiveRules();
        return rules.Take(Math.Max(0, s.FlaggedBin - 1)).Any(r => r is { Kind: RuleKind.Anything, Limit: null or <= 0 } && r.Also.Count == 0);
    }

    /// <summary>What the end bin takes: "Flagged", or "Flagged + everything else".</summary>
    public static string EndLabel(BinSetup s) => CatchesAll(s) ? "Flagged" : "Flagged + everything else";

    private static string SameRuleKey(BinRule r)
    {
        var c = r.Clone();
        c.Name = "";
        return System.Text.Json.JsonSerializer.Serialize(c);
    }

    /// <summary>Bins (before the end bin) that share bin i+1's rule: several bins with the same rule (names aside)
    /// and no lot size fill in order, the first until it is full, then the next ("Everything else" over bins 4 to 8).
    /// A bin is full when its level sensor says so (<see cref="SortContext.Full"/>). Same as rules.shared_bins.</summary>
    public static List<int> SharedBins(IReadOnlyList<BinRule?> rules, int i, int end)
    {
        var r = rules[i];
        if (r is null || r.Limit is > 0 || r.Kind is RuleKind.Deck or RuleKind.Overflow) return [i + 1];
        var key = SameRuleKey(r);
        var group = new List<int>();
        for (int j = 0; j < Math.Min(rules.Count, end - 1); j++)
            if (rules[j] is { } o && o.Limit is null or <= 0 && SameRuleKey(o) == key) group.Add(j + 1);
        return group.Count > 0 ? group : [i + 1];
    }

    /// <summary>Where the card goes. <paramref name="deck"/> = copies the deck bins already hold; <paramref name="ctx"/>
    /// = what the session already holds, for lot sizes (a full bin passes the card on) and the Copies condition.
    /// The same steps as the machine app's rules.choose.</summary>
    public static BinChoice Choose(BinSetup s, CardFacts c, DeckProgress? deck = null, SortContext? ctx = null)
    {
        int end = s.FlaggedBin;
        if (c.Flagged) return new BinChoice(end, "Flagged", 0, c.FlagReason ?? "flagged");
        if (s.ScanOnly) return new BinChoice(end, "Scan only", end, "scan only: nothing is sorted");
        var rules = s.EffectiveRules();
        // Deck bins go first, whatever their number: a card the deck still needs wins over any other bin.
        for (int i = 0; i < rules.Count; i++)
        {
            var rule = rules[i];
            if (rule is not { Kind: RuleKind.Deck }) continue;
            int wanted = i + 1;
            var lines = DeckList.Parse(rule.DeckList);
            for (int l = 0; l < lines.Count; l++)
            {
                if (!lines[l].Matches(c, rule.ExactPrinting)) continue;
                int have = deck?.Found(wanted, l) ?? 0;
                if (have >= lines[l].Qty) continue;          // this line is full; maybe another printing's line isn't
                string why = $"{lines[l].Name} ({have + 1} of {lines[l].Qty})";
                if (wanted < end) return new BinChoice(wanted, rule.Label, wanted, why, wanted, l);
                string note = wanted == end ? "shares the end bin with Flagged" : $"bin {wanted} is off";
                return new BinChoice(end, rule.Label, wanted, $"{why} · {note}", wanted, l);
            }
        }
        var counts = ctx?.Counts ?? new Dictionary<int, int>();
        // priority bins first, then the rest, each in bin order
        var live = Enumerable.Range(0, rules.Count).Where(i => rules[i] is { Kind: not (RuleKind.Deck or RuleKind.Overflow) }).ToList();
        var order = live.Where(i => rules[i]!.Trump).Concat(live.Where(i => !rules[i]!.Trump));
        (int Bin, BinRule Rule)? fullFirst = null;           // the first bin that fitted but was full
        foreach (int i in order)
        {
            var rule = rules[i]!;
            if (!rule.Matches(c, ctx)) continue;
            int wanted = i + 1;
            if (rule.Limit is > 0 && wanted < end && counts.GetValueOrDefault(wanted) >= rule.Limit)
            {
                fullFirst ??= (wanted, rule);
                continue;
            }
            string why = Why(rule, c, ctx);
            if (wanted < end)
            {
                var group = SharedBins(rules, i, end);
                if (group.Count > 1)                     // same rule in several bins: the first one that isn't full
                {
                    var sensorFull = ctx?.Full ?? new HashSet<int>();
                    wanted = group.FirstOrDefault(b => !sensorFull.Contains(b), group[0]);
                    why += $" · bins {string.Join(", ", group)} fill in order";
                }
                return new BinChoice(wanted, rule.Label, wanted, why);
            }
            // its bin is switched off, or it's the end bin itself: it rides to the end
            string note = wanted == end ? "shares the end bin with Flagged" : $"bin {wanted} is off";
            return new BinChoice(end, rule.Label, wanted, $"{why} · {note}");
        }
        if (fullFirst is { } full)
        {
            string why = $"bin {full.Bin} is full (lot of {full.Rule.Limit})";
            for (int j = 0; j < rules.Count; j++)
                if (rules[j] is { Kind: RuleKind.Overflow } o && j + 1 < end && !(o.Limit is > 0 && counts.GetValueOrDefault(j + 1) >= o.Limit))
                    return new BinChoice(j + 1, o.Label, j + 1, $"{why} · overflow");
            return new BinChoice(end, "Everything else", end, $"{why} · no overflow bin");
        }
        // No bin takes it. A price-sorted setup with no price for the card: that's a Flagged card.
        if (c.Price is null && rules.Any(r => r?.Kind == RuleKind.Price))
            return new BinChoice(end, "Flagged", 0, "no price");
        return new BinChoice(end, "Everything else", end, "no bin's rule fits");
    }

    private static string Why(BinRule rule, CardFacts c, SortContext? ctx) => rule.Kind switch
    {
        RuleKind.Price when c.Price is { } p => $"${p.ToString("0.00", CultureInfo.InvariantCulture)}",
        RuleKind.Color => ColorCategories[ColorIndex(c.Colors, c.TypeLine)],
        RuleKind.Letters => FirstLetter(c.Name) is var f && f != '\0' ? $"starts with {f}" : "starts with a number / symbol",
        RuleKind.Rarity => c.Rarity,
        RuleKind.Set => c.SetCode.ToUpperInvariant(),
        RuleKind.Type => c.TypeLine.Split(" // ")[0],
        RuleKind.ManaValue when c.ManaValue is { } mv => $"mana value {(long)mv}",
        RuleKind.Foil => c.Finish is { Length: > 0 } f ? f : "nonfoil",
        RuleKind.Released => $"released {c.ReleasedYear}",
        RuleKind.Copies => $"copy {(rule.DupeBy == "name" ? ctx?.CopiesName ?? 0 : ctx?.CopiesExact ?? 0) + 1} of {c.Name}",
        _ when rule.Also.Count > 0 || rule.OrGroups.Count > 0 => rule.Label,
        RuleKind.Price or RuleKind.ManaValue => rule.Label,
        _ => rule.DescribeCondition(),
    };

    // Fill uses every bin but the end one ("sorting bins" = bins in use - 1). The same tables as the machine app
    // (machine/sorter/rules.py). Price brackets for each number of sorting bins:
    private static readonly decimal[][] PriceLadder =
    [
        [], [], [1], [1, 10], [1, 5, 25], [1, 5, 10, 50], [1, 5, 10, 25, 50], [0.5m, 1, 5, 10, 25, 50], [0.5m, 1, 5, 10, 25, 50, 100],
        [0.5m, 1, 2, 5, 10, 25, 50, 100],
    ];
    // Rough share of a typical bulk pile per category, per mille (estimates). With fewer bins than categories,
    // neighbors are merged so no bin gets swamped; with more, the biggest (commons, uncommons, non-foils) get extra
    // bins, split A-Z.
    private static readonly double[] ColorShare = [140, 140, 140, 140, 140, 130, 70, 100];
    private static readonly double[] RarityShare = [550, 280, 130, 30, 10];
    // planeswalkers and battles are few, so they share a bin (Battle moved up next to them)
    private static readonly string[][] TypeGroups = [["Creature"], ["Instant"], ["Sorcery"], ["Artifact"], ["Enchantment"], ["Planeswalker", "Battle"], ["Land"]];
    private static readonly double[] TypeShare = [460, 120, 100, 90, 100, 20, 110];
    private static readonly double[] ManaShare = [90, 120, 210, 200, 150, 100, 60, 70];   // mana value 0, 1, ..., 6, 7+
    private static readonly double[] FinishShare = [800, 180, 20];

    // Share of all paper Magic printings by first letter of the name (Scryfall, Nov 2026), in %: rules.py LETTER_SHARE.
    private static readonly double[] LetterShare = [5.56, 5.49, 6.92, 5.61, 3.49, 5.07, 5.03, 3.16, 3.2, 1.15, 2.47, 3.11, 6.37,
                                                     2.11, 2.01, 5.09, 0.35, 5.0, 13.18, 7.29, 1.46, 2.39, 3.39, 0.09, 0.46, 0.54];

    /// <summary>Cuts w into runs (start, end exclusive) in order, keeping the biggest run's total as small as possible.</summary>
    public static List<(int Start, int End)> BalancedCuts(IReadOnlyList<double> w, int groups)
    {
        int n = w.Count;
        groups = Math.Max(1, Math.Min(groups, n));
        var pre = new double[n + 1];
        for (int i = 0; i < n; i++) pre[i + 1] = pre[i] + w[i];
        var best = new double[groups + 1, n + 1];
        var cut = new int[groups + 1, n + 1];
        for (int k = 0; k <= groups; k++) for (int i = 0; i <= n; i++) best[k, i] = double.PositiveInfinity;
        best[0, 0] = 0;
        for (int k = 1; k <= groups; k++)
            for (int i = k; i <= n; i++)
                for (int j = k - 1; j < i; j++)
                {
                    var v = Math.Max(best[k - 1, j], pre[i] - pre[j]);
                    if (v < best[k, i] - 1e-9) { best[k, i] = v; cut[k, i] = j; }
                }
        var outList = new List<(int, int)>();
        for (int k = groups, i = n; k > 0; k--)
        {
            int j = cut[k, i];
            outList.Add((j, i));
            i = j;
        }
        outList.Reverse();
        return outList;
    }

    /// <summary>A-Z cut into runs of letters with about the same number of cards in each ("A-F", "G-K", "S"...).</summary>
    public static List<string> AlphaSplit(int groups)
    {
        const string L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        return [.. BalancedCuts(LetterShare, Math.Min(groups, 26)).Select(c => c.End - c.Start == 1 ? L[c.Start].ToString() : $"{L[c.Start]}-{L[c.End - 1]}")];
    }

    /// <summary>(first category, last category, bins it gets) for each run: categories merged when bins are short,
    /// the biggest ones split over several bins when there are bins to spare.</summary>
    public static List<(int First, int Last, int Bins)> SharePlan(IReadOnlyList<double> share, int bins)
    {
        int n = share.Count;
        bins = Math.Max(1, bins);
        if (bins < n) return [.. BalancedCuts(share, bins).Select(c => (c.Start, c.End - 1, 1))];
        var got = Enumerable.Repeat(1, n).ToArray();
        for (int e = 0; e < bins - n; e++)
        {
            int k = 0;
            for (int x = 1; x < n; x++) if (share[x] / got[x] > share[k] / got[k]) k = x;
            got[k]++;
        }
        return [.. Enumerable.Range(0, n).Select(i => (i, i, got[i]))];
    }

    private static IEnumerable<BinRule> Scaled(IReadOnlyList<double> share, int bins, Func<int, int, BinRule> make)
    {
        foreach (var (a, b, parts) in SharePlan(share, bins))
        {
            if (parts == 1) { yield return make(a, b); continue; }
            foreach (var r in AlphaSplit(parts))
            {
                var rule = make(a, b);
                rule.Also = [new BinCondition { Kind = RuleKind.Letters, Letters = r }];
                yield return rule;
            }
        }
    }

    /// <summary>Rules for bins 1..9 from a preset. scaled (what Fill does): spread over every sorting bin (bins in
    /// use - 1). Not scaled: the old fixed layout, for settings saved before bins had their own rules.</summary>
    public static List<BinRule?> PresetRules(BinSetup s, bool scaled = false)
    {
        var list = new List<BinRule?>();
        int k = Math.Clamp(s.BinsInUse, 2, BinSetup.MaxBins) - 1;
        switch (s.By)
        {
            case SortBy.Price:
            {
                if (scaled) s.PriceBreaks = [.. PriceLadder[k]];
                var b = s.PriceBreaks.Where(x => x > 0).Distinct().OrderBy(x => x).ToList();
                if (b.Count == 0) { list.Add(new BinRule { Kind = RuleKind.Price }); break; }
                list.Add(new BinRule { Kind = RuleKind.Price, Max = b[0] });
                for (int i = 1; i < b.Count; i++) list.Add(new BinRule { Kind = RuleKind.Price, Min = b[i - 1], Max = b[i] });
                list.Add(new BinRule { Kind = RuleKind.Price, Min = b[^1] });
                break;
            }
            case SortBy.Alphabet:
                if (scaled)
                {
                    // every bin but the end one gets a run of A-Z; names starting with a number go to the end bin
                    s.AlphaRanges = AlphaSplit(k);
                    foreach (var r in s.AlphaRanges) list.Add(new BinRule { Kind = RuleKind.Letters, Letters = r });
                    break;
                }
                foreach (var r in s.AlphaRanges.Where(r => r.Trim().Length > 0)) list.Add(new BinRule { Kind = RuleKind.Letters, Letters = r.Trim() });
                list.Add(new BinRule { Kind = RuleKind.Letters, Letters = "#" });
                break;
            case SortBy.Color:
                if (scaled) { list.AddRange(Scaled(ColorShare, k, (a, b) => new BinRule { Kind = RuleKind.Color, Colors = [.. BinRule.ColorCodes[a..(b + 1)]] })); break; }
                foreach (var code in BinRule.ColorCodes) list.Add(new BinRule { Kind = RuleKind.Color, Colors = [code] });
                break;
            case SortBy.Rarity:
                if (scaled) { list.AddRange(Scaled(RarityShare, k, (a, b) => new BinRule { Kind = RuleKind.Rarity, Rarities = [.. BinRule.RarityCodes[a..(b + 1)]] })); break; }
                foreach (var r in BinRule.RarityCodes) list.Add(new BinRule { Kind = RuleKind.Rarity, Rarities = [r] });
                break;
            case SortBy.Type:
                // one bin per type, first match wins (an Artifact Creature goes to Creature)
                if (scaled) { list.AddRange(Scaled(TypeShare, k, (a, b) => new BinRule { Kind = RuleKind.Type, Types = [.. TypeGroups[a..(b + 1)].SelectMany(g => g)] })); break; }
                foreach (var t in BinRule.TypeNames) list.Add(new BinRule { Kind = RuleKind.Type, Types = [t] });
                break;
            case SortBy.ManaValue:
                if (scaled)
                {
                    list.AddRange(Scaled(ManaShare, k, (a, b) => new BinRule { Kind = RuleKind.ManaValue, Min = a, Max = b < ManaShare.Length - 1 ? b : null }));
                    break;
                }
                list.Add(new BinRule { Kind = RuleKind.ManaValue, Max = 1 });
                foreach (var n in new decimal[] { 2, 3, 4, 5 }) list.Add(new BinRule { Kind = RuleKind.ManaValue, Min = n, Max = n });
                list.Add(new BinRule { Kind = RuleKind.ManaValue, Min = 6 });
                break;
            case SortBy.Finish:
                if (scaled) { list.AddRange(Scaled(FinishShare, k, (a, b) => new BinRule { Kind = RuleKind.Foil, Finishes = [.. BinRule.FinishCodes[a..(b + 1)]] })); break; }
                foreach (var f in BinRule.FinishCodes) list.Add(new BinRule { Kind = RuleKind.Foil, Finishes = [f] });
                break;
            case SortBy.Sift:
            {
                // the valuable cards come out first (bin 1, whatever else would take them), the rest are sorted by ThenBy
                var lo = s.SiftMin > 0 ? s.SiftMin : 10m;
                list.Add(new BinRule { Kind = RuleKind.Price, Min = lo, Trump = true, Name = $"Sift: {BinCondition.Money(lo)} and up" });
                var then = s.ThenBy is SortBy.Price or SortBy.Sift ? SortBy.Color : s.ThenBy;
                var sub = s.Clone();
                sub.By = then;
                sub.BinsInUse = Math.Max(2, s.BinsInUse - 1);
                list.AddRange(PresetRules(sub, scaled).Take(BinSetup.MaxBins - 2));
                if (then == SortBy.Alphabet) s.AlphaRanges = sub.AlphaRanges;
                break;
            }
            case SortBy.Set:
                foreach (var g in s.SetGroups)
                {
                    var codes = g.Split([',', ' ', ';', '/'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                                 .Select(x => x.ToUpperInvariant()).Distinct().ToList();
                    if (codes.Count > 0) list.Add(new BinRule { Kind = RuleKind.Set, Sets = codes });
                }
                list.Add(new BinRule { Kind = RuleKind.Anything, Name = "Other sets" });
                break;
        }
        return list.Take(BinSetup.MaxBins - 1).ToList();
    }

    /// <summary>Kept for older callers: price bracket labels.</summary>
    public static List<string> PriceCategories(IEnumerable<decimal> breaks) =>
        [.. PresetRules(new BinSetup { By = SortBy.Price, PriceBreaks = [.. breaks] }).Select(r => r!.Label)];

    /// <summary>0 White … 4 Green, 5 Multicolor, 6 Colorless, 7 Lands (the front face is a land). Double-faced
    /// cards go by their front face: a blue creature with a land on the back is Blue.</summary>
    public static int ColorIndex(string colors, string typeLine)
    {
        var front = typeLine.Split(" // ")[0];
        if (front.Contains("Land", StringComparison.OrdinalIgnoreCase)) return 7;
        var cs = "WUBRG".Where(ch => colors.Contains(ch)).ToList();
        return cs.Count switch { 0 => 6, 1 => "WUBRG".IndexOf(cs[0]), _ => 5 };
    }

    /// <summary>Letters only, upper case, accents dropped, front face only: "Æther Vial" → "AETHERVIAL".</summary>
    internal static string NameKey(string name)
    {
        name = name.Split(" // ")[0].Replace("Æ", "AE").Replace("æ", "ae").Replace("Œ", "OE").Replace("œ", "oe");
        return string.Concat(name.Normalize(System.Text.NormalizationForm.FormD)
                                 .Where(ch => char.IsLetter(ch) && char.IsAscii(ch)).Select(char.ToUpperInvariant));
    }

    internal static char FirstLetter(string name)
    {
        name = name.Replace("Æ", "AE").Replace("æ", "ae").Replace("Œ", "OE").Replace("œ", "oe");
        foreach (var ch in name.Normalize(System.Text.NormalizationForm.FormD))
            if (char.IsLetter(ch)) return char.ToUpperInvariant(ch);
            else if (char.IsDigit(ch)) return '\0';
        return '\0';
    }
}
