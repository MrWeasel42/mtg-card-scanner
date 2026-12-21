using CardScanner.Core.Vision;
using OpenCvSharp;

namespace CardScanner.Core.Recognition;

/// <summary>Reading one side of a token (see <see cref="TokenPairs"/>).</summary>
public sealed partial class Recognizer
{
    private static readonly HashSet<string> TokenLayouts = ["token", "double_faced_token", "token_back", "emblem"];
    private const float TokenMin = 0.60f;          // below this the picture isn't a known token face
    private const float LibraryMin = 0.88f;        // this close to a named back, it is that kind of back...
    private const float LibraryMargin = 0.02f;     // ...unless a token matches better by more than this
    private const int TokenMatches = 8;

    private List<PrintingKey>? _tokens;
    private List<PrintingKey> Tokens => _tokens ??= [.. _cards.All.Where(p => TokenLayouts.Contains(p.Layout) && _index.Contains(p.Id))];

    /// <summary>What a photo of a token shows, with its straightened picture (JPEG).</summary>
    public (TokenRead Read, byte[] Crop) ReadTokenPhoto(string path, TokenLibrary library)
    {
        using var photo = Cv2.ImRead(path, ImreadModes.Color);
        if (photo.Empty()) throw new InvalidDataException($"Couldn't open {Path.GetFileName(path)}.");
        using var found = CardDetector.Detect(photo);
        using var card = found.Found ? CardDetector.Warp(photo, found.Corners, HiW, HiH) : Resize(photo, HiW, HiH);
        Cv2.ImEncode(".jpg", card, out var jpeg, new ImageEncodingParam(ImwriteFlags.JpegQuality, 90));
        return (ReadToken(card, library), jpeg);
    }

    /// <summary>The same for a straightened picture that was kept (after a new back was learned).</summary>
    public TokenRead ReadTokenCrop(string path, TokenLibrary library)
    {
        using var card = Cv2.ImRead(path, ImreadModes.Color);
        return card.Empty() ? TokenRead.Nothing : ReadToken(card, library);
    }

    /// <summary>Remembers what this kind of back looks like.</summary>
    public void LearnTokenBack(string cropPath, TokenKind kind, TokenLibrary library)
    {
        using var card = Cv2.ImRead(cropPath, ImreadModes.Color);
        if (card.Empty()) throw new InvalidDataException("The scan's picture is gone.");
        using var small = Resize(card, CardDetector.Width, CardDetector.Height);
        library.Add(kind, _fingerprinter.Embed(small));
    }

    private TokenRead ReadToken(Mat card, TokenLibrary library)
    {
        using var turned = new Mat();
        Cv2.Rotate(card, turned, RotateFlags.Rotate180);
        using var small = Resize(card, CardDetector.Width, CardDetector.Height);
        using var smallTurned = Resize(turned, CardDetector.Width, CardDetector.Height);
        var views = _fingerprinter.EmbedBatch([small, smallTurned]);

        var scored = Tokens.Select(p => (P: p, Up: _index.Similarity(views[0], p.Id), Down: _index.Similarity(views[1], p.Id)))
            .Select(t => (t.P, Sim: Math.Max(t.Up, t.Down), Turned: t.Down > t.Up)).ToList();
        var best = scored.Count > 0 ? scored.MaxBy(t => t.Sim) : default;
        var kind = KindOf(best.Sim, library.Nearest(views));

        // the printed set and number tell printings with the same art apart
        var line = ReadCollector(best.Turned ? turned : card);
        if (kind != TokenKind.Face && line is { Numbers.Count: 0, SetCodes.Count: 0 }) line = ReadCollector(best.Turned ? card : turned);
        List<string> sets = [.. line.SetCodes.Select(s => s.ToLowerInvariant()).Order()], numbers = [.. line.Numbers.Order()];
        var top = scored.Select(t => (t.P, Score: t.Sim + TokenPairs.PrintedBonus(t.P.SetCode, t.P.Number, sets, numbers)))
            .OrderByDescending(t => t.Score).Take(TokenMatches).ToList();
        var info = _catalog.GetMany([.. top.Select(t => t.P.Id)]);
        return new TokenRead(kind, [.. top.Where(t => info.ContainsKey(t.P.Id)).Select(t => new TokenMatch(info[t.P.Id], t.Score))], sets, numbers);
    }

    internal static TokenKind KindOf(float bestToken, (TokenKind Kind, float Similarity)? back) =>
        back is { } b && b.Similarity >= LibraryMin && b.Similarity >= bestToken - LibraryMargin ? b.Kind
        : bestToken >= TokenMin ? TokenKind.Face : TokenKind.Unknown;
}
