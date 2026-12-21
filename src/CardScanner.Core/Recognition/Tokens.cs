using System.Text.Json;
using System.Text.Json.Serialization;
using CardScanner.Core.Catalog;

namespace CardScanner.Core.Recognition;

/// <summary>What one photo of a token shows: a token face, a normal Magic back, an ad or helper back, or none of those.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<TokenKind>))]
public enum TokenKind { Unknown, Face, MagicBack, AdBack }

/// <summary>What a token is: one-sided, two tokens back to back, or a token with an ad on its back.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<TokenMode>))]
public enum TokenMode { Single, Double, Ad }

/// <summary>A token face the photo looks like. The back of a double-sided token has the front's id plus ":b".</summary>
public sealed record TokenMatch(CardInfo Card, float Score)
{
    [JsonIgnore] public string Id => Card.Id;
}

/// <summary>What was read from one photo.</summary>
public sealed record TokenRead(TokenKind Kind, IReadOnlyList<TokenMatch> Matches, IReadOnlyList<string> Sets, IReadOnlyList<string> Numbers)
{
    public static readonly TokenRead Nothing = new(TokenKind.Unknown, [], [], []);
}

/// <summary>Your answer for a pair, good for as long as the same two scans are paired.</summary>
public sealed record TokenAnswer(int Partner, TokenMode? Mode, string? CardId);

/// <summary>One photo of a token session. Every one counts as a position, readable or not, so the order never slips.</summary>
public sealed class TokenScan
{
    public int Number { get; set; }
    public int Pass { get; set; } = 1;
    /// <summary>File name of the straightened picture in the session's Crops folder.</summary>
    public string Crop { get; set; } = "";
    public TokenRead Read { get; set; } = TokenRead.Nothing;
    /// <summary>Kept on the pass 1 side (or the only side).</summary>
    public TokenAnswer? Answer { get; set; }
}

/// <summary>Sure: ready to save. Pick: several printings share the art. Check: something doesn't fit.</summary>
public enum TokenStatus { Sure, Pick, Check }

public sealed record TokenPair(int Position, TokenScan? First, TokenScan? Second, TokenMode? Mode, TokenStatus Status, string Reason,
                               string? CardId, IReadOnlyList<TokenMatch> Others);

/// <summary>
/// Token mode: a stack of tokens is scanned, flipped, and scanned again in the same order (or the reverse, when the
/// whole stack was turned over). Scan N of each pass are the two sides of one token. The C# side of
/// machine/sorter/tokens.py: change them together.
/// </summary>
public static class TokenPairs
{
    /// <summary>Other printings this close to the best one have the same art.</summary>
    private const float SameArt = 0.03f;

    public static string FrontId(string id) => IsBack(id) ? id[..^2] : id;
    public static bool IsBack(string id) => id.EndsWith(":b", StringComparison.Ordinal);

    public static List<TokenPair> PairUp(IReadOnlyList<TokenScan> scans, bool reversed)
    {
        var one = scans.Where(s => s.Pass == 1).ToList();
        var two = scans.Where(s => s.Pass == 2).ToList();
        if (reversed) two.Reverse();
        var pairs = new List<TokenPair>();
        for (int i = 0; i < Math.Max(one.Count, two.Count); i++)
        {
            TokenScan? a = i < one.Count ? one[i] : null, b = i < two.Count ? two[i] : null;
            pairs.Add(a is null || b is null
                ? new TokenPair(i + 1, a, b, null, TokenStatus.Check, "no scan of the other side (the passes have different counts)", null, [])
                : Resolve(a.Read, b.Read, a.Answer is { } x && x.Partner == b.Number ? x : null) with { Position = i + 1, First = a, Second = b });
        }
        return pairs;
    }

    private static IReadOnlyList<TokenMatch> Faces(TokenRead r) => r.Kind == TokenKind.Face ? r.Matches : [];

    /// <summary>A double-sided token whose front is on one side and whose back is on the other; the best-looking one.</summary>
    private static string? BestDouble(TokenRead a, TokenRead b) =>
        (from x in Faces(a).Take(6)
         from y in Faces(b).Take(6)
         where y.Id == x.Id + ":b" || x.Id == y.Id + ":b"
         orderby x.Score + y.Score descending
         select FrontId(x.Id)).FirstOrDefault();

    private static List<TokenMatch> Others(TokenRead r, string chosen) =>
        [.. Faces(r).Where(m => m.Id != chosen && m.Score >= r.Matches[0].Score - SameArt).Take(6)];

    internal static TokenPair Resolve(TokenRead a, TokenRead b, TokenAnswer? answer = null)
    {
        static TokenPair Is(TokenMode? mode, TokenStatus status, string reason, string? card = null, List<TokenMatch>? others = null) =>
            new(0, null, null, mode, status, reason, card, others ?? []);
        var want = answer?.Mode;
        var both = BestDouble(a, b);
        bool af = Faces(a).Count > 0, bf = Faces(b).Count > 0;
        if (answer?.CardId is { } picked)
            return Is(want ?? (both is not null ? TokenMode.Double : TokenMode.Single), TokenStatus.Sure, "you picked it", picked,
                      [.. Others(af ? a : b, picked)]);
        if (both is not null && (want is null or TokenMode.Double))
            return Is(TokenMode.Double, TokenStatus.Sure, "front and back both matched" + (a.Numbers.Intersect(b.Numbers).Any() ? " (same printed number)" : ""), both);
        if (want == TokenMode.Double)
        {
            if (!af && !bf) return Is(want, TokenStatus.Check, "you said double-sided, but neither side matched a token");
            var t = af ? a : b;
            return Is(want, TokenStatus.Check, "you said double-sided, but only one side matched", FrontId(t.Matches[0].Id), Others(t, t.Matches[0].Id));
        }
        if (af != bf || (af && want is not null))
        {
            var (face, other) = af ? (a, b) : (b, a);
            var id = face.Matches[0].Id;
            var others = Others(face, id);
            if (want is null && IsBack(id))
                return Is(TokenMode.Double, TokenStatus.Check, "matched the back of a double-sided token, but the other side didn't match", FrontId(id), others);
            var mode = want ?? (other.Kind == TokenKind.AdBack ? TokenMode.Ad : TokenMode.Single);
            if (want is null && other.Kind == TokenKind.Unknown)
                return Is(mode, TokenStatus.Check, "the other side isn't recognized yet: single, double-sided or an ad?", id, others);
            return others.Count > 0 ? Is(mode, TokenStatus.Pick, "other printings have the same art: pick one", id, others)
                                    : Is(mode, TokenStatus.Sure, mode == TokenMode.Ad ? "token + ad back" : "token + normal back", id);
        }
        if (af)
        {
            var best = a.Matches[0].Score >= b.Matches[0].Score ? a : b;
            return Is(null, TokenStatus.Check, "two token faces that don't belong together: one card, or two stuck together?", best.Matches[0].Id, Others(best, best.Matches[0].Id));
        }
        return Is(want, TokenStatus.Check, "neither side matched a token");
    }

    /// <summary>Scryfall files tokens under a token set ("tmh3"), but the card prints its parent set ("MH3").</summary>
    internal static float PrintedBonus(string setCode, string number, IReadOnlyList<string> sets, IReadOnlyList<string> numbers)
    {
        static string Bare(string n) => n.ToLowerInvariant().TrimStart('0');
        var code = setCode.ToLowerInvariant();
        var mine = Bare(number);
        if (!numbers.Any(n => Bare(n) is var x && x.Length > 0 && (x == mine || x == mine.Split('/')[0]))) return 0;
        bool set = sets.Any(s => s.Equals(code, StringComparison.OrdinalIgnoreCase) || (code.Length >= 4 && code[0] == 't' && s.Equals(code[1..], StringComparison.OrdinalIgnoreCase)));
        return set ? 0.20f : sets.Count == 0 ? 0.04f : 0;
    }
}

/// <summary>Pictures of token backs you've named (a normal Magic back, an ad): a new scan that looks like one is called
/// that right away.</summary>
public sealed class TokenLibrary
{
    private sealed record Item(TokenKind Kind, float[] Vector);
    private readonly string _file;
    private readonly List<Item> _items;

    public TokenLibrary(string file)
    {
        _file = file;
        _items = File.Exists(file) ? JsonSerializer.Deserialize<List<Item>>(File.ReadAllText(file)) ?? [] : [];
    }

    public int Count(TokenKind kind) => _items.Count(i => i.Kind == kind);

    public void Add(TokenKind kind, float[] vector)
    {
        if (kind is not (TokenKind.MagicBack or TokenKind.AdBack)) throw new ArgumentException("Only backs are learned.", nameof(kind));
        _items.Add(new Item(kind, vector));
        Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
        File.WriteAllText(_file + ".tmp", JsonSerializer.Serialize(_items));
        File.Move(_file + ".tmp", _file, overwrite: true);
    }

    /// <summary>The kind of the most similar known back, over both ways up.</summary>
    public (TokenKind Kind, float Similarity)? Nearest(IReadOnlyList<float[]> views)
    {
        (TokenKind, float)? best = null;
        foreach (var i in _items)
            foreach (var v in views)
            {
                if (v.Length != i.Vector.Length) continue;           // from an older picture model
                float sim = 0;
                for (int d = 0; d < v.Length; d++) sim += v[d] * i.Vector[d];
                if (best is null || sim > best.Value.Item2) best = (i.Kind, sim);
            }
        return best;
    }
}
