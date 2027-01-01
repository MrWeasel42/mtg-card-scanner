using System.Diagnostics;
using CardScanner.Core.Catalog;
using CardScanner.Core.Ocr;
using CardScanner.Core.Vision;
using OpenCvSharp;

namespace CardScanner.Core.Recognition;

public sealed record Candidate(CardInfo Card, float Score, float ImageSimilarity, bool NameMatched, bool NumberMatched, bool SetMatched);

public sealed class RecognitionResult
{
    public required string Source { get; init; }
    /// <summary>Name of the folder the photo came from (e.g. "raw", "single sleeve"), if any.</summary>
    public string Folder { get; set; } = "";
    /// <summary>Full path of the photo file, when it came from a file.</summary>
    public string? FilePath { get; set; }
    /// <summary>True if the orientation was chosen by the user rather than automatically.</summary>
    public bool OrientationForced { get; init; }
    public required List<Candidate> Candidates { get; init; }
    /// <summary>The straightened card (high resolution) as JPEG bytes, for showing in the app.</summary>
    public required byte[] CardImageJpeg { get; init; }
    public required bool CardOutlineFound { get; init; }
    /// <summary>How the card's outline was found, and its corners in the photo (diagnostics).</summary>
    public string OutlineMethod { get; init; } = "";
    public string OutlineCorners { get; init; } = "";
    public required bool UpsideDown { get; init; }
    public required TimeSpan Elapsed { get; init; }

    /// <summary>The card name as read from the card (OCR), if it could be read.</summary>
    public string? NameRead { get; init; }
    /// <summary>Border colour measured on the photo ("white", "black"), or null if unclear.</summary>
    public string? BorderColor { get; init; }
    /// <summary>The collector line as read from the card, if any.</summary>
    public CollectorLine Collector { get; init; } = CollectorLine.Empty;
    /// <summary>Foil according to the ★/• in the collector line (null = couldn't tell).</summary>
    public bool? FoilFromCollector => Collector.Foil;
    /// <summary>Name, set and collector number all agree: about as sure as it gets.</summary>
    public bool Pinned { get; init; }
    /// <summary>How much the bottom-left looks like the 1999–2003 foil shooting star (0..1).</summary>
    public double ShootingStarScore { get; init; }
    /// <summary>How much the bottom-left corner looks like The List's symbol (0..1).</summary>
    public double ListSymbolScore { get; init; }
    /// <summary>What pinned it, in words (e.g. "name + set + number agree"), or null if not pinned.</summary>
    public string? PinReason { get; init; }
    /// <summary>Needs a human look, and why.</summary>
    public bool Flagged => FlagReason is not null;
    public string? FlagReason { get; init; }
    /// <summary>The planeswalker stamp of a promo pack card: seen, not there, or null (can't tell, or the card has no such version).</summary>
    public bool? Stamp { get; init; }
    /// <summary>All that keeps it from being pinned is not knowing whether the stamp is there.</summary>
    public bool StampDoubt { get; init; }

    public Candidate? Best => Candidates.FirstOrDefault();

    /// <summary>No name, no small print, and nothing else settled it.</summary>
    public bool NothingRead => !Pinned && string.IsNullOrWhiteSpace(NameRead) && string.IsNullOrWhiteSpace(Collector.Raw);
    /// <summary>The photo still clearly looks like its best match, so there is a card in it: one to review, not an empty photo
    /// (Measured on real scans: photos without a card stay under 0.4, even the art alone gets 0.57 or more.)</summary>
    public bool LooksLikeACard => Best is { ImageSimilarity: >= 0.60f };

    /// <summary>How far ahead the best match is of the best match with a *different* name.</summary>
    public float NameMargin
    {
        get
        {
            if (Best is null) return 0;
            var other = Candidates.FirstOrDefault(c => c.Card.Name != Best.Card.Name);
            return other is null ? 1f : Best.Score - other.Score;
        }
    }
}

/// <summary>
/// Photo in, ranked catalog printings out.
///
///   1. Find the card in the photo and straighten it.
///   2. Read the card's name (OCR). That decides which card it is.
///   3. Read the collector line (set code + number + ★/•). That pins down the printing.
///   4. Compare the picture against every printing of that card to break remaining ties.
///
/// If the name can't be read, it falls back to the collector line, then to the picture alone,
/// and flags the card for review.
/// </summary>
public sealed partial class Recognizer : IDisposable
{
    // Scoring weights, tuned on real phone photos (see docs/recognition.md).
    private const double ImageWeight = 2.0;
    private const double NumberBonus = 0.30;
    private const double SetBonus = 0.20;
    private const double BothBonus = 0.50; // set AND number both read: near-decisive
    private const double UnlikelyPenalty = 0.20;    // collector-only reprints, Summer Magic, 90s boxed reprints
    private const int PictureCandidates = 5;        // nearest pictures always considered
    private const double ListBonus = 0.60;          // List symbol seen: the List printing
    private const double ListPenalty = 0.30;        // List symbol clearly absent (or seen, for non-List printings)
    internal const float MinPinSimilarity = 0.65f;   // picture match needed to pin without a readable name
    private const double StampBonus = 0.60, StampPenalty = 0.30;   // promo pack stamp seen: the stamped version
    private const double StampMissing = 0.60;                      // no stamp there: not the stamped version
    private const double BorderPenalty = 0.40;      // clearly white border vs a black-bordered printing, or vice versa
    private const double YearBonus = 0.25;
    private const double SizeBonus = 0.25;          // set size printed on the card ("124/280") = this printing's set size          // copyright year printed on the card = the printing's release year
    private const double MinNameScore = 0.85;
    private const double MinFallbackNameScore = 0.90;
    private const float MinImageSimilarity = 0.50f;
    private const float SureSimilarity = 0.70f;     // a name read in full and a picture this close: no need to try the card the other way up

    private const int HiW = CardDetector.Width * 2, HiH = CardDetector.Height * 2;

    private readonly CardCatalog _catalog;
    // The heavy parts (about 400 MB) are only loaded when a card is going to be read: see WarmUp
    private readonly Lazy<FingerprintIndex> _indexPart;
    private readonly Lazy<Fingerprinter> _fingerprinterPart;
    private readonly Lazy<CardIndex> _cardsPart;
    private readonly Lazy<CardTextReader> _ocrPart;
    private FingerprintIndex _index => _indexPart.Value;
    private Fingerprinter _fingerprinter => _fingerprinterPart.Value;
    private CardIndex _cards => _cardsPart.Value;
    private CardTextReader _ocr => _ocrPart.Value;
    private Task? _warm;
    private bool _disposed;
    private readonly CLAHE _clahe = Cv2.CreateCLAHE(2.5, new Size(8, 8));

    public CatalogManifest Manifest { get; }
    public CardCatalog Catalog => _catalog;

    private Recognizer(AppPaths paths, CatalogManifest manifest, CardCatalog catalog, string ocrModelDir)
    {
        Manifest = manifest;
        _catalog = catalog;
        Part(out _indexPart, () => FingerprintIndex.Load(paths.Fingerprints, paths.FingerprintIds, manifest.Model.Dim));
        Part(out _fingerprinterPart, () => new Fingerprinter(paths.Model, manifest.Model));
        Part(out _cardsPart, () => new CardIndex(paths.Database));
        Part(out _ocrPart, () => new CardTextReader(ocrModelDir));
    }

    private void Part<T>(out Lazy<T> part, Func<T> load) =>
        part = new Lazy<T>(() => _disposed ? throw new ObjectDisposedException(nameof(Recognizer)) : load());

    /// <summary>Opens the card database. What reads the cards comes later, with <see cref="WarmUp"/> or the first card:
    /// whoever only looks at their library or decks doesn't need it in memory.</summary>
    public static Recognizer Load(AppPaths paths, string? ocrModelDir = null)
    {
        var manifest = CatalogManifest.TryLoad(paths.Manifest)
            ?? throw new FileNotFoundException("The card catalog hasn't been downloaded yet.");
        foreach (var f in new[] { paths.Model, paths.Fingerprints, paths.FingerprintIds })
            if (new FileInfo(f) is not { Exists: true, Length: > 0 }) throw new FileNotFoundException("A part of the card database is missing.", f);
        return new Recognizer(paths, manifest, new CardCatalog(paths.Database), ocrModelDir ?? CardTextReader.DefaultModelDir);
    }

    /// <summary>Loads what reads the cards, in the background. Call it when a card is likely to come; once is enough.</summary>
    public Task WarmUp()
    {
        lock (_indexPart)
            // Side by side: they don't need each other, and one after the other took about twice as long
            return _disposed ? Task.CompletedTask : _warm ??= Task.WhenAll(Task.Run(() => _fingerprinterPart.Value), Task.Run(() => _ocrPart.Value),
                Task.Run(() => _indexPart.Value), Task.Run(() => _cardsPart.Value));
    }

    /// <summary>
    /// Re-straighten a result's photo by lining it up with the catalog image of a candidate (see
    /// <see cref="CropRefine"/>). Returns the new straightened card as JPEG, or null if it couldn't lock on.
    /// </summary>
    public static byte[]? RefineCrop(RecognitionResult result, string referenceImagePath) => RefineCrop(result, referenceImagePath, null)?.Jpeg;

    /// <summary>
    /// <see cref="RefineCrop(RecognitionResult, string)"/>, then the second look: when the first read didn't settle the
    /// printing by its set code and number, read the small print again now that it's known exactly where it is. (A crop
    /// that's a little off had the reader looking at rules text instead.)
    /// </summary>
    public (byte[] Jpeg, SecondLook? Look, bool? Stamp)? Straighten(RecognitionResult result, string referenceImagePath) => RefineCrop(result, referenceImagePath, this);

    private static (byte[] Jpeg, SecondLook? Look, bool? Stamp)? RefineCrop(RecognitionResult result, string referenceImagePath, Recognizer? reader)
    {
        if (result.FilePath is null) return null;
        var corners = result.OutlineCorners.Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Select(p => p.Split(',')).Select(xy => new Point2f(float.Parse(xy[0], System.Globalization.CultureInfo.InvariantCulture),
                float.Parse(xy[1], System.Globalization.CultureInfo.InvariantCulture))).ToArray();
        using var photo = Cv2.ImRead(result.FilePath, ImreadModes.Color);
        using var reference = Cv2.ImRead(referenceImagePath, ImreadModes.Color);
        if (photo.Empty() || reference.Empty()) return null;
        if (corners.Length == 0) corners = CropRefine.Whole(photo);
        var better = CropRefine.Refine(photo, corners, reference, result.UpsideDown);
        if (better is null) return null;
        using var card = CardDetector.Warp(photo, better, HiW, HiH);
        if (result.UpsideDown) Cv2.Rotate(card, card, RotateFlags.Rotate180);
        SecondLook? look = null;
        // The stamp is judged again too: on the lined-up card it's exactly where it belongs.
        bool? stamp = reader is not null && result.Best is { } b && PromoTwin.Matters(b.Card, [.. result.Candidates.Select(c => c.Card)])
            ? PromoTwin.IsStamped(b.Card) ? PromoStamp.Read(card, PromoStamp.IsOddLayout(b.Card.Layout))
                : PromoStamp.Read(card, reference, PromoStamp.IsOddLayout(b.Card.Layout)) : null;
        if (reader is not null) look = SecondLook.ByStamp(result, stamp);
        if (look is null && reader is not null && SecondLook.Wanted(result))
        {
            using var sharp = CardDetector.Warp(photo, better, HiW * 2, HiH * 2);
            if (result.UpsideDown) Cv2.Rotate(sharp, sharp, RotateFlags.Rotate180);
            look = SecondLook.Decide(result, reader.ReadCollector(sharp, upscale: 1), ListSymbol.Score(card), stamp ?? result.Stamp);
            // No set code to go by (older and retro frames): the number at the end of the copyright line, the year, the set's
            // size and the border settle it by the same rules as the first time.
            if (look is null && !result.Pinned) look = SecondLook.Again(result, reader.Identify(photo, result.Source, forceUpsideDown: result.UpsideDown, corners: better));
        }
        Cv2.ImEncode(".jpg", card, out var jpeg, new ImageEncodingParam(ImwriteFlags.JpegQuality, 92));
        return (jpeg, look, stamp);
    }

    /// <summary>A saved card whose crop couldn't be straightened when it was scanned: only its picture, tried again with the card it
    /// turned out to be. Null when the card isn't found in the photo.</summary>
    public static byte[]? StraightenPicture(string photoPath, string referenceImagePath)
    {
        using var photo = Cv2.ImRead(photoPath, ImreadModes.Color);
        using var reference = Cv2.ImRead(referenceImagePath, ImreadModes.Color);
        if (photo.Empty() || reference.Empty()) return null;
        var corners = PhoneCorners(photo, Path.GetFileName(photoPath)) ?? CropRefine.Whole(photo);
        foreach (bool upsideDown in new[] { false, true })
        {
            if (CropRefine.Refine(photo, corners, reference, upsideDown) is not { } better) continue;
            using var card = CardDetector.Warp(photo, better, HiW, HiH);
            if (upsideDown) Cv2.Rotate(card, card, RotateFlags.Rotate180);
            Cv2.ImEncode(".jpg", card, out var jpeg, new ImageEncodingParam(ImwriteFlags.JpegQuality, 92));
            return jpeg;
        }
        return null;
    }

    /// <summary>
    /// Set lock (e.g. HOB, HOC while opening Hobbit boxes): only printings from these sets are considered, which is
    /// faster and can't drift to a look-alike reprint. A card that clearly isn't from them (its name or its set code
    /// reads as something else) is flagged. Null or empty = the whole catalog.
    /// </summary>
    public IReadOnlySet<string>? SetLock { get; set; }

    /// <summary>The set codes in a lock that the catalog knows, and the ones it doesn't.</summary>
    public (List<string> Known, List<string> Unknown) CheckSets(IEnumerable<string> codes)
    {
        var known = new List<string>(); var unknown = new List<string>();
        foreach (var c in codes.Select(c => c.Trim().ToLowerInvariant()).Where(c => c.Length > 0).Distinct())
            (_cards.HasSet(c) ? known : unknown).Add(c);
        return (known, unknown);
    }

    public int PrintingsInSet(string setCode) => _cards.PrintingsInSet(setCode).Count;

    /// <param name="forceUpsideDown">null = decide automatically; true/false = the user says which way up it is.</param>
    public RecognitionResult IdentifyFile(string path, int topK = 8, bool? forceUpsideDown = null)
    {
        using var photo = Cv2.ImRead(path, ImreadModes.Color); // applies phone rotation (EXIF)
        if (photo.Empty())
            throw new InvalidDataException($"Couldn't open {Path.GetFileName(path)}. If it's an iPhone HEIC photo, save it as JPG.");
        var name = Path.GetFileName(path);
        RecognitionResult result;
        if (PhoneCorners(photo, name) is { } corners)
        {
            // The phone has already laid the card flat: looking for its edges again can only lose something (it often took
            // the card's own frame, cutting off the number). Only when that doesn't settle it, look for the card ourselves.
            result = Identify(photo, name, topK, forceUpsideDown, corners);
            if (!result.Pinned && Identify(photo, name, topK, forceUpsideDown) is { CardOutlineFound: true } own && Better(own, result)) result = own;
            // Nothing read at all: once more the other way up before giving up on it.
            if (result.NothingRead && forceUpsideDown is null && Identify(photo, name, topK, !result.UpsideDown, corners) is { NothingRead: false } turned) result = turned;
        }
        else result = Identify(photo, name, topK, forceUpsideDown);
        result.Folder = Path.GetFileName(Path.GetDirectoryName(Path.GetFullPath(path))) ?? "";
        result.FilePath = Path.GetFullPath(path);
        return result;
    }

    /// <summary>How much of the table the phone app leaves around a card it has laid flat, per side (see picture() in ScanActivity.kt).</summary>
    private const float PhoneMargin = 0.08f;

    /// <summary>Where the card is in a picture the phone app has laid flat, or null for any other photo.</summary>
    internal static Point2f[]? PhoneCorners(Mat photo, string name)
    {
        // Those have exactly a card's shape; a camera's own pictures are 4:3 or 16:9.
        if (!name.StartsWith("phone_", StringComparison.OrdinalIgnoreCase) || photo.Height != photo.Width * 88 / 63) return null;
        float x = photo.Width * PhoneMargin / (1 + 2 * PhoneMargin), y = photo.Height * PhoneMargin / (1 + 2 * PhoneMargin);
        return [new(x, y), new(photo.Width - 1 - x, y), new(photo.Width - 1 - x, photo.Height - 1 - y), new(x, photo.Height - 1 - y)];
    }

    /// <summary>Two readings of one photo: the settled one, else the one that looks most like its answer.</summary>
    private static bool Better(RecognitionResult a, RecognitionResult b)
    {
        if (a.Pinned != b.Pinned) return a.Pinned;
        return (a.Best?.Score ?? 0) > (b.Best?.Score ?? 0);
    }

    private sealed record NameHit(string Key, double Score, string Raw, int View);

    public RecognitionResult Identify(Mat photo, string source, int topK = 8, bool? forceUpsideDown = null, Point2f[]? corners = null)
    {
        var sw = Stopwatch.StartNew();
        using var detected = corners is null ? CardDetector.Detect(photo)
            : new DetectedCard { Card = new Mat(), Corners = corners, Method = "phone" };

        // High-resolution straightened card for reading text; normal size for the picture match.
        using var hiUp = detected.Found
            ? CardDetector.Warp(photo, detected.Corners, HiW, HiH)
            : Resize(photo, HiW, HiH);
        using var hiDown = new Mat();
        Cv2.Rotate(hiUp, hiDown, RotateFlags.Rotate180);
        var hi = new[] { hiUp, hiDown };
        using var smallUp = Resize(hiUp, CardDetector.Width, CardDetector.Height);
        using var smallDown = Resize(hiDown, CardDetector.Width, CardDetector.Height);
        var vecs = new float[2][];
        float[] Vec(int v) => vecs[v] ??= _fingerprinter.Embed(v == 0 ? smallUp : smallDown);
        var collectors = new CollectorLine?[2];
        CollectorLine Collector(int v) => collectors[v] ??= ReadCollectorTwice(hi[v], () => _cards.ById(_index.Search(Vec(v), 1)[0].Id) is { Frame: "2015" });

        int[] views = forceUpsideDown switch { true => [1], false => [0], null => [0, 1] };

        // 1. Read the name from the top of the card, both ways up.
        var hits = new List<NameHit>();
        foreach (var v in views)
        {
            hits.AddRange(ReadNames(hi[v], v, topOnly: true, minScore: MinNameScore));
            // A whole name, and the card looks like it: it's this way up. Most cards end here, for half the work.
            if (views.Length == 2 && hits.Any(h => h.View == v && h.Score >= 0.9 && h.Key.Length >= 4 && BestSimilarity(h.Key, Vec(v)) >= SureSimilarity)) { views = [v]; break; }
        }
        if (!hits.Any(h => h.Score >= 0.9))
            foreach (var v in views)
            {
                using var clearer = Enhance(hi[v]);
                hits.AddRange(ReadNames(clearer, v, topOnly: true, minScore: MinNameScore));
            }
        // Borderless / showcase cards can have the name somewhere else: read the whole card.
        if (hits.Count == 0)
            foreach (var v in views)
            {
                using var whole = Resize(hi[v], 732, 1020);
                hits.AddRange(ReadNames(whole, v, topOnly: false, minScore: MinFallbackNameScore)
                    .Where(h => h.Key.Length >= 5));
            }

        // 2. Which way up? Whichever view has the name reading the picture agrees with best.
        int view = views[0];
        if (views.Length == 2)
        {
            double Best(int v) => hits.Where(h => h.View == v)
                .Select(h => h.Score + ImageWeight * BestSimilarity(h.Key, Vec(v)))
                .DefaultIfEmpty(ImageWeight * _index.Search(Vec(v), 1)[0].Score)
                .Max();
            view = Best(1) > Best(0) ? 1 : 0;
            // The collector line ("R 2279 SLD • EN") only reads the right way up. If exactly one way gives a
            // real set + number, go with it, unless the other way has a clean, exact name read. This fixes
            // hand-lettered names (Skyshroud Claim), split/Room cards whose names run up the side (Spiked
            // Corridor), and stray rules-text words read as names ("library").
            bool Readable(int v)
            {
                var c = Collector(v);
                return c.SetCodes.Any(sc => c.Numbers.Any(n => _cards.PrintingsAt(sc, n).Count > 0));
            }
            bool up = Readable(0), down = Readable(1);
            if (up != down)
            {
                int readable = up ? 0 : 1;
                bool strongNameOtherWay = hits.Any(h => h.View != readable && h.Score >= 0.99 && h.Raw.Length >= 6);
                if (!strongNameOtherWay) view = readable;
            }
        }
        var vec = Vec(view);
        var viewHits = hits.Where(h => h.View == view).ToList();
        // "Dead" is a card name too (Dead // Gone), but if "Kjeldoran Dead" was read, it's part of that.
        viewHits = viewHits.Where(h => !viewHits.Any(o => o.Key != h.Key && o.Score >= 0.9
            && (" " + o.Key + " ").Contains(" " + h.Key + " "))).ToList();

        // 3. Collector line (bottom-left small print) and border colour.
        var collector = Collector(view);
        // Set code read but no printing has any of the numbers read ("HOB★EN" with the number row missed,
        // "L.0278"): read the small print again from a sharper, 2x-resolution straightening.
        // Same when the set code reads but the ★/• (foil / non-foil) between it and the language didn't.
        if (detected.Found && collector.SetCodes.Count > 0
            && (collector.Foil is null
                || !collector.SetCodes.Any(sc => collector.Numbers.Any(n => _cards.PrintingsAt(sc, n).Count > 0))))
        {
            using var sharp2 = CardDetector.Warp(photo, detected.Corners, HiW * 2, HiH * 2);
            using var turned2 = new Mat();
            if (view == 1) Cv2.Rotate(sharp2, turned2, RotateFlags.Rotate180);
            var again = ReadCollector(view == 1 ? turned2 : sharp2, upscale: 1);
            collector = collector with
            {
                Raw = collector.Raw + " | " + again.Raw,
                Numbers = [.. collector.Numbers, .. again.Numbers],
                SetCodes = [.. collector.SetCodes, .. again.SetCodes],
                Guesses = [.. collector.Guesses, .. again.Guesses],
                Foil = collector.Foil ?? again.Foil,
                MaybeDot = collector.MaybeDot || again.MaybeDot,
                MaybeStar = collector.MaybeStar || again.MaybeStar,
            };
        }
        // Older frames (1997, 2003-2014) and retro reprints have no set code: their number follows the
        // copyright line, further right. Read that from a sharper, 2x-resolution straightening of the photo.
        if (detected.Found && collector.SetCodes.Count == 0)
        {
            using var sharp = CardDetector.Warp(photo, detected.Corners, HiW * 2, HiH * 2);
            using var turned = new Mat();
            if (view == 1) Cv2.Rotate(sharp, turned, RotateFlags.Rotate180);
            collector = collector.WithCopyrightNumbers(ReadCopyrightLine(view == 1 ? turned : sharp));
        }
        var border = detected.Found ? CardBorder.Classify(hi[view]) : null;
        double listScore = ListSymbol.Score(hi[view]);
        bool listSeen = listScore >= ListSymbol.SeenAt, listAbsent = listScore < ListSymbol.AbsentBelow;

        // 4. Score every printing that the name or the collector line points at.
        var nameScore = new Dictionary<string, double>();
        foreach (var h in viewHits)
            nameScore[h.Key] = Math.Max(nameScore.GetValueOrDefault(h.Key), h.Score);
        var pool = new Dictionary<string, PrintingKey>();
        var setLock = SetLock is { Count: > 0 } sl0 ? sl0 : null;
        // (a promo pack card prints its regular version's set code, so it belongs to that set)
        bool Allowed(PrintingKey p) => setLock is null || setLock.Contains(p.SetCode.ToLowerInvariant())
            || (p.Stamped && setLock.Contains(PromoTwin.Printed(p.SetCode, p.Number).Set.ToLowerInvariant()));
        foreach (var key in nameScore.Keys)
            foreach (var p in _cards.PrintingsOfName(key)) if (Allowed(p)) pool[p.Id] = p;
        foreach (var set in collector.SetCodes)
            foreach (var num in collector.Numbers)
                foreach (var p in _cards.PrintingsAt(set, num)) if (Allowed(p)) pool[p.Id] = p;
        // The closest pictures always get a say, so a misread name ("Flying" → Fling) can't shut out
        // the card the photo obviously shows (a Secret Lair token whose set code didn't read).
        // With a set lock, every printing of the locked sets gets that say instead (a few hundred at most).
        var pictureIds = new HashSet<string>();
        if (setLock is null)
        {
            foreach (var (id, _) in _index.Search(vec, PictureCandidates))
                if (_cards.ById(id) is { } p && !pool.ContainsKey(id)) { pool[id] = p; pictureIds.Add(id); }
        }
        else
        {
            var close = setLock.SelectMany(s => _cards.PrintingsInSet(s)).Where(p => _index.Contains(p.Id) && !pool.ContainsKey(p.Id))
                .Select(p => (P: p, Sim: _index.Similarity(vec, p.Id))).OrderByDescending(t => t.Sim).Take(PictureCandidates);
            foreach (var (p, _) in close) { pool[p.Id] = p; pictureIds.Add(p.Id); }
        }
        // The versions that print the same set code and number are always in the running (and so in the list to pick from).
        foreach (var p in pool.Values.ToList())
            foreach (var v in _cards.Versions(p))
                if (!pool.ContainsKey(v.Id) && Allowed(v)) { pool[v.Id] = v; if (pictureIds.Contains(p.Id)) pictureIds.Add(v.Id); }
        bool? stamp = pool.Values.Any(p => p.Stamped)
            ? PromoStamp.Read(hi[view], pool.Values.Any(p => p.Stamped && PromoStamp.IsOddLayout(p.Layout) && !pictureIds.Contains(p.Id))) : null;
        // Clearly from somewhere else: a confident name read with no printing in the locked sets, or a set code
        // + number that point at a real printing outside them.
        string? outsideLock = null;
        if (setLock is not null)
        {
            var strongName = nameScore.Where(kv => kv.Value >= 0.95).Select(kv => kv.Key)
                .FirstOrDefault(k => _cards.PrintingsOfName(k).Count > 0 && !_cards.PrintingsOfName(k).Any(Allowed));
            var otherSet = SetOutsideLock(setLock, collector.SetCodes, collector.Numbers, (s, n) => _cards.PrintingsAt(s, n).Count > 0);
            if (strongName is not null) outsideLock = $"Not from the locked sets: the name reads as {_cards.PrintingsOfName(strongName)[0].Name}.";
            else if (otherSet is not null && !collector.SetCodes.Any(setLock.Contains))
                outsideLock = $"Not from the locked sets: the set code reads {otherSet.ToUpperInvariant()}.";
        }

        // "No set code" also covers a set code misread from the artist / copyright text that matches none of
        // the possible printings (Incendiary Command read "nc1" out of "Inc. 179/301").
        bool SetHit(PrintingKey p) => collector.SetCodes.Contains(p.SetCode.ToLowerInvariant())
            || (collector.SetCodes.Contains("prm") && p.SetType == "promo")
            || (p.Stamped && collector.SetCodes.Contains(PromoTwin.Printed(p.SetCode, p.Number).Set.ToLowerInvariant()))
            || (p.SetCode is "plst" or "ulst" && p.Number.Split('-') is [var os, _] && collector.SetCodes.Contains(os.ToLowerInvariant()));
        bool noSetCode = collector.SetCodes.Count == 0 || !pool.Values.Any(SetHit);
        // "124/280": the set size settles reprints that share a number (Act of Treason M10 #124 vs M20 #124).
        HashSet<int>? SizesOf(PrintingKey p)
        {
            var code = p.SetCode is "plst" or "ulst" && p.Number.Split('-') is [var os, _] ? os : p.Stamped ? PromoTwin.Printed(p.SetCode, p.Number).Set : p.SetCode;
            return _catalog.SetSizes.TryGetValue(code, out var n) ? n : null;
        }
        var scored = new List<(PrintingKey P, double Score, float Sim, bool Name, bool Num, bool Set, bool BorderMismatch, bool Year, bool Size)>();
        foreach (var p in pool.Values)
        {
            if (!_index.Contains(p.Id)) continue;
            float sim = _index.Similarity(vec, p.Id);
            double ns = p.Name.Split(" // ").Append(p.Name).Select(CardIndex.Normalize)
                .Select(k => nameScore.GetValueOrDefault(k)).Max();
            bool num = collector.Numbers.Contains(p.Number.ToLowerInvariant().TrimStart('0'))
                || (noSetCode && collector.CopyrightDigitsContain(p.Number));
            bool set = collector.SetCodes.Contains(p.SetCode.ToLowerInvariant())
                // Many promos print a generic "PRM" instead of their own set code (Reliquary Tower PF23).
                || (collector.SetCodes.Contains("prm") && p.SetType == "promo");
            // A List reprint prints its original set and number; the catalog numbers it "EMA-2".
            bool isList = p.SetCode is "plst" or "ulst";
            if (isList && p.Number.Split('-') is [var origSet, var origNum])
            {
                num |= collector.Numbers.Contains(origNum.ToLowerInvariant().TrimStart('0'))
                       || (noSetCode && collector.CopyrightDigitsContain(origNum));
                set |= collector.SetCodes.Contains(origSet.ToLowerInvariant());
            }
            // So does a promo pack card: the catalog calls it PTDM 118p, it prints TDM 118.
            if (p.Stamped)
            {
                var (regularSet, regularNum) = PromoTwin.Printed(p.SetCode, p.Number);
                num |= collector.Numbers.Contains(regularNum.ToLowerInvariant().TrimStart('0')) || (noSetCode && collector.CopyrightDigitsContain(regularNum));
                set |= collector.SetCodes.Contains(regularSet.ToLowerInvariant());
            }
            bool pinnedByCollector = num && set;
            bool borderMismatch = CardBorder.RulesOut(border, p.BorderColor) || (collector.OldFrameArtist && !p.OldFrame);       // "Illus." is only printed on the old frames
            bool yearMatch = collector.CopyrightYear is { } cy && p.ReleaseYear == cy;
            bool sizeMatch = num && collector.SetTotals.Count > 0 && SizesOf(p) is { } sizes && sizes.Overlaps(collector.SetTotals);
            double score = ImageWeight * sim + ns + (num ? NumberBonus : 0) + (set ? SetBonus : 0) + (pinnedByCollector ? BothBonus : 0)
                + (yearMatch && !pinnedByCollector ? YearBonus : 0)
                + (sizeMatch && !pinnedByCollector ? SizeBonus : 0)
                - (p.IsUnlikely && !pinnedByCollector ? UnlikelyPenalty : 0)
                - (borderMismatch && !pinnedByCollector ? BorderPenalty : 0)
                + (isList && listSeen ? ListBonus : 0)
                - (isList && listAbsent ? ListPenalty : 0)
                - (isList && !listSeen && !listAbsent ? 0.05 : 0)   // unsure: lean to the far more common original
                - (!isList && listSeen ? ListPenalty : 0)
                + (p.Stamped && stamp == true ? StampBonus : 0)
                - (p.Stamped && stamp == false ? StampMissing : 0)
                - (p.Stamped && stamp is null ? 0.05 : 0)          // unsure: lean to the far more common regular card
                - (!p.Stamped && stamp == true ? StampPenalty : 0)
                - (PromoTwin.Printed(p.SetCode, p.Number).Set != p.SetCode && !p.Stamped ? 0.05 : 0);   // prerelease: the date isn't looked for
            scored.Add((p, score, sim, ns > 0, num, set, borderMismatch && !pinnedByCollector, yearMatch, sizeMatch));
        }

        string? flag = null;
        if (scored.Count == 0)
        {
            // Nothing readable: picture only.
            foreach (var (id, s) in _index.Search(vec, topK))
                scored.Add((new PrintingKey(id, "", "", "", ""), ImageWeight * s, s, false, false, false, false, false, false));
            flag = "Couldn't read the card's name or collector number — matched by picture only.";
            if (setLock is not null) outsideLock ??= "Not from the locked sets: nothing in them looks like this card.";
        }
        scored.Sort((a, b) => b.Score.CompareTo(a.Score));
        // Printings whose border colour contradicts the photo go to the end of the list rather than
        // disappearing: the border reading can be wrong (a loose sleeve showing background), and the right
        // printing must still be pickable.
        // Picture-only extras are only shown when they're the best guess or the photo really looks like
        // them, so a Kjeldoran Dead doesn't come with random red cards attached.
        var shown = scored.Where((t, i) => i == 0 || !pictureIds.Contains(t.P.Id) || t.Num || t.Sim >= 0.85f).ToList();
        // Right after the best match: its versions that print the same.
        var versions = shown.Count > 0 ? _cards.Versions(shown[0].P).Select(v => v.Id).ToHashSet() : [];
        var top = shown.Take(1)
            .Concat(shown.Skip(1).Concat(scored.Skip(1)).DistinctBy(t => t.P.Id).Where(t => versions.Contains(t.P.Id)))
            .Concat(shown.Skip(1).Where(t => !t.BorderMismatch))
            .Concat(shown.Skip(1).Where(t => t.BorderMismatch))
            .DistinctBy(t => t.P.Id).Take(topK).ToList();

        var cards = _catalog.GetMany(top.Select(t => t.P.Id).ToList());
        var candidates = top.Where(t => cards.ContainsKey(t.P.Id))
            .Select(t => new Candidate(cards[t.P.Id], (float)t.Score, t.Sim, t.Name, t.Num, t.Set)).ToList();

        var best = candidates.FirstOrDefault();
        if (flag is null && best is not null)
        {
            if (!best.NameMatched && !(best.NumberMatched && best.SetMatched))
                flag = "Couldn't read the card's name — matched by collector line and picture.";
            else if (best.ImageSimilarity < MinImageSimilarity && !(best.NameMatched && best.NumberMatched && best.SetMatched))
                flag = "The picture doesn't look much like the catalog image.";
        }
        bool pinned = best is { NameMatched: true, NumberMatched: true, SetMatched: true };
        string? pinReason = pinned ? "name + set + number agree" : null;
        bool bestIsList = best?.Card.IsListReprint == true;
        if (pinned && stamp == true) pinReason = "name + set + number + planeswalker stamp";
        if (pinned && bestIsList) pinReason = "name + set + number + List symbol";
        // A List printing is only proven by actually seeing the symbol (Niv-Mizzet, Parun was pinned to The
        // List on a tie with its original printing).
        if (bestIsList && !listSeen) { pinned = false; pinReason = null; }
        // The original printing and its List reprint print the same set code and number: only the List
        // symbol tells them apart, so don't pin the original unless the symbol is clearly absent.
        bool listDoubtFor(string name) => !bestIsList && !listAbsent && candidates.Any(c => c.Card.IsListReprint && c.Card.Name == name);
        bool listDoubt = best is not null && listDoubtFor(best.Card.Name);
        // Retro-frame cards print a number but no set code. If the name and number together point at
        // exactly one printing, that's as good as a set + number match.
        // When the number alone fits two printings (8th and 9th Edition Scathe Zombies are both #160),
        // the printed copyright year (1993-2005) can settle it.
        // The List symbol settles original vs List reprint (same number): drop whichever it rules out.
        // The same goes for the promo pack stamp.
        bool ListFits(PrintingKey p) => ((p.SetCode is "plst" or "ulst") ? !listAbsent : !listSeen)
            && (p.Stamped ? stamp == true : stamp != true);
        if (!pinned && best is { NameMatched: true, NumberMatched: true } && noSetCode)
        {
            // 7th–9th Edition foils are listed as separate "★" printings with the same number ("139" and
            // "139★"): they're the same card, so count them once.
            static string Group(PrintingKey p) => p.SetCode + "|" + p.Number.TrimEnd('★');
            var same = scored.Where(t => t.Name && t.Num && t.P.Name == best.Card.Name && (ListFits(t.P) || t.P.Id == best.Card.Id))
                .GroupBy(t => Group(t.P)).Select(g => g.First()).ToList();
            var bestGroup = Group(scored.First(t => t.P.Id == best.Card.Id).P);
            if (same.Count == 1) { pinned = true; pinReason = "name + number (no set code printed)"; }
            else if (same.Count(t => t.Year) == 1 && same.First(t => Group(t.P) == bestGroup).Year)
            { pinned = true; pinReason = "name + number + copyright year"; }
        }
        // Name + number fit more than one printing, but the set size on the card ("124/280") fits only one.
        if (!pinned && best is { NameMatched: true, NumberMatched: true } && collector.SetTotals.Count > 0 && (!bestIsList || listSeen))
        {
            static string GroupS(PrintingKey p) => p.SetCode + "|" + p.Number.TrimEnd('★');
            var same = scored.Where(t => t.Name && t.Num && t.P.Name == best.Card.Name && (ListFits(t.P) || t.P.Id == best.Card.Id))
                .GroupBy(t => GroupS(t.P)).Select(g => g.First()).ToList();
            var sized = same.Where(t => t.Size).ToList();
            if (sized.Count == 1 && sized[0].P.Id == best.Card.Id && !listDoubtFor(best.Card.Name))
            { pinned = true; pinReason = $"name + number + set size (/{string.Join("/", collector.SetTotals)})"; }
        }
        // 2003-2014 frames print a copyright year and "179/301" but no set code. When the number didn't read,
        // the year alone can still single out one printing (Creeping Renaissance: ISD 2011 vs C18 2018).
        if (!pinned && best is { NameMatched: true } && noSetCode && collector.CopyrightYear is not null
            && (!bestIsList || listSeen))
        {
            static string Group2(PrintingKey p) => p.SetCode + "|" + p.Number.TrimEnd('★');
            var named = scored.Where(t => t.Name && t.P.Name == best.Card.Name && ListFits(t.P) && !t.BorderMismatch && !t.P.IsUnlikely)
                .GroupBy(t => Group2(t.P)).Select(g => g.First()).ToList();
            var yearOnes = named.Where(t => t.Year).ToList();
            if (yearOnes.Count == 1 && yearOnes[0].P.Id == best.Card.Id && !(listDoubtFor(best.Card.Name)))
            { pinned = true; pinReason = "name + copyright year (the only printing from that year)"; }
        }
        // A copyright line ("Wizards of the Coast ... All rights reserved") with no readable year still rules out
        // everything printed before 1995 (Alpha to Revised have none): a white-bordered Lightning Bolt with
        // one is 4th Edition, not Unlimited or Revised.
        if (!pinned && best is { NameMatched: true } && noSetCode && collector.HasCopyrightText && (!bestIsList || listSeen))
        {
            static string Group3(PrintingKey p) => p.SetCode + "|" + p.Number.TrimEnd('★');
            var possible = scored.Where(t => t.Name && t.P.Name == best.Card.Name && ListFits(t.P) && !t.BorderMismatch
                                             && !t.P.IsUnlikely && t.P.ReleaseYear >= 1995)
                .GroupBy(t => Group3(t.P)).Select(g => g.First()).ToList();
            if (possible.Count == 1 && possible[0].P.Id == best.Card.Id && !listDoubtFor(best.Card.Name))
            { pinned = true; pinReason = "name + copyright line (the only printing since 1995 with this border)"; }
        }
        // List reprints whose number didn't read: the symbol is clearly there and the card has only one
        // List printing (Thieves' Auction, Street Wraith).
        if (!pinned && bestIsList && listSeen && best is { NameMatched: true }
            && scored.Count(t => t.P.Name == best.Card.Name && t.P.SetCode is "plst" or "ulst") == 1)
        { pinned = true; pinReason = "name + List symbol (its only List printing)"; }
        // Old cards with no number: if the measured border rules out every printing of this card but one
        // (a white-bordered Nicol Bolas can only be Chronicles), that's the answer.
        if (!pinned && border is not null && best is { NameMatched: true })
        {
            var possible = scored.Where(t => t.Name && t.P.Name == best.Card.Name && !t.BorderMismatch && !t.P.IsUnlikely
                                             && t.P.BorderColor is "white" or "black").ToList();
            if (possible.Count == 1 && possible[0].P.Id == best.Card.Id)
            {
                pinned = true;
                pinReason = $"name + {border} border (the only {border}-bordered printing)";
            }
        }
        // The card only ever had one printing (Bazaar Trader), or everything seen on it rules out the others: the name is enough,
        // as long as it looks like it.
        if (!pinned && best is { NameMatched: true } && best.ImageSimilarity >= MinPinSimilarity && (!bestIsList || listSeen) && noSetCode)
        {
            var left = _cards.PrintingsOfName(CardIndex.Normalize(best.Card.Name)).Where(p => Allowed(p) && ListFits(p) && !p.IsUnlikely).ToList();
            var possible = left.Where(p => !scored.Any(t => t.P.Id == p.Id && t.BorderMismatch)).ToList();
            if (possible.Count == 1 && possible[0].Id == best.Card.Id)
            { pinned = true; pinReason = left.Count == 1 ? "name (its only printing)" : "name + frame (the only printing with this one)"; }
        }
        // Name unreadable (hand-lettered Secret Lair names, Room cards, tokens) but the printed set code and
        // number point at this exact printing and the photo clearly looks like it: two independent proofs.
        if (!pinned && best is { NumberMatched: true, SetMatched: true, NameMatched: false } && best.ImageSimilarity >= MinPinSimilarity)
        {
            pinned = true;
            pinReason = "set + number + picture (name not readable)";
            if (flag?.StartsWith("Couldn't read the card's name") == true) flag = null;
        }
        // Foreign-language printings found in English boosters (Japanese showcase, Klingon in Star Trek, Phyrexian
        // in ONE): the name can't be read, but set code + number + the language code pin it down.
        if (!pinned && best is { NumberMatched: true, SetMatched: true }
            && scored.FirstOrDefault(t => t.P.Id == best.Card.Id).P is { Lang: not "en" } fp
            && (fp.Lang == "ja" || collector.ForeignLanguage))
        {
            pinned = true;
            pinReason = $"set + number + {(collector.Language ?? fp.Lang.ToUpperInvariant())} marker ({best.Card.LanguageName} printing)";
            if (flag?.StartsWith("Couldn't read the card's name") == true) flag = null;
        }

        if (listDoubt) { pinned = false; pinReason = null; }
        // "R 032S": another printing of the same card fits that guess as well (#325 and #328).
        static string Printed(CardInfo c) => PromoTwin.Printed(c.SetCode, c.CollectorNumber).Number.ToLowerInvariant().TrimStart('0');
        if (pinned && best is not null && collector.Guesses.Contains(Printed(best.Card))
            && candidates.Any(c => c.Card.Name == best.Card.Name && c.NumberMatched && c.SetMatched && Printed(c.Card) != Printed(best.Card)))
        { pinned = false; pinReason = null; }
        // Name, set code and number are the same on the promo pack version: without knowing about the stamp, don't pin either.
        bool stampDoubt = false;
        if (best is not null && PromoTwin.Matters(best.Card, [.. candidates.Select(c => c.Card)]) && stamp != PromoTwin.IsStamped(best.Card))
        {
            stampDoubt = pinned;
            pinned = false; pinReason = null;
            flag ??= PromoTwin.Doubt;
        }
        if (setLock is not null && outsideLock is null && bestIsList && !listSeen)
        {
            // only its List reprint is in the locked sets, so the List symbol has to be there
            pinned = false; pinReason = null;
            if (listAbsent) outsideLock = "Not from the locked sets: only its List reprint is, and there's no List symbol on this card.";
            else flag ??= "Might be a List reprint — check the bottom-left corner for the List symbol.";
        }
        if (outsideLock is not null) { pinned = false; pinReason = null; flag = outsideLock; }
        if (flag is null && best is not null && !pinned && !listSeen && !listAbsent
            && candidates.Any(c => c.Card.IsListReprint && c.Card.Name == best.Card.Name))
            flag = "Might be a List reprint — check the bottom-left corner for the List symbol.";

        // Look-alike printings with very different prices (e.g. Alpha/Beta/Unlimited/Revised duals,
        // which have no collector line): the picture alone shouldn't decide. Ask a human.
        if (flag is null && best is not null && !pinned)
        {
            var rival = candidates.Skip(1).FirstOrDefault(c => c.Card.Name == best.Card.Name);
            decimal p1 = Price(best.Card), p2 = rival is null ? 0 : Price(rival.Card);
            decimal hiP = Math.Max(p1, p2), loP = Math.Max(Math.Min(p1, p2), 0.01m);
            if (rival is not null && hiP >= 20 && hiP / loP >= 2 && best.Score - rival.Score < 0.15f)
                flag = $"Look-alike printings with very different prices ({best.Card.SetCode.ToUpperInvariant()} ${p1:0.##} vs {rival.Card.SetCode.ToUpperInvariant()} ${p2:0.##}) — double-check the edition.";
        }

        Cv2.ImEncode(".jpg", hi[view], out var jpeg, new ImageEncodingParam(ImwriteFlags.JpegQuality, 92));
        return new RecognitionResult
        {
            Source = source,
            Candidates = candidates,
            CardImageJpeg = jpeg,
            CardOutlineFound = detected.Found,
            OutlineMethod = detected.Method,
            OutlineCorners = string.Join(" ", detected.Corners.Select(c => FormattableString.Invariant($"{c.X:0.0},{c.Y:0.0}"))),
            UpsideDown = view == 1,
            OrientationForced = forceUpsideDown is not null,
            NameRead = viewHits.OrderByDescending(h => h.Score).FirstOrDefault()?.Raw,
            Collector = collector,
            BorderColor = border,
            Pinned = pinned,
            ShootingStarScore = ShootingStar.Score(hi[view]),
            ListSymbolScore = listScore,
            PinReason = pinReason,
            Stamp = stamp,
            StampDoubt = stampDoubt && outsideLock is null,
            FlagReason = flag,
            Elapsed = sw.Elapsed,
        };
    }

    /// <summary>A set code + number read off the card that points at a real printing outside the locked sets. A List
    /// reprint keeps its original set code and number, so with The List locked it doesn't count as from outside.</summary>
    public static string? SetOutsideLock(IReadOnlySet<string> setLock, IEnumerable<string> setCodes, IReadOnlyCollection<string> numbers,
                                         Func<string, string, bool> exists)
    {
        var lists = new[] { "plst", "ulst" }.Where(setLock.Contains).ToList();
        return setCodes.FirstOrDefault(sc => !setLock.Contains(sc) && numbers.Any(n => exists(sc, n))
                                             && !lists.Any(l => numbers.Any(n => exists(l, $"{sc}-{n}"))));
    }

    /// <summary>How much a straightened card looks like each of these printings (0..1), closest first.</summary>
    public const float OtherBorder = -1;      // white-bordered card, black-bordered printing (or the other way round): last, and only in the full list
    public List<(CardInfo Card, float Similarity)> ByLook(byte[] cardJpeg, IEnumerable<CardInfo> printings)
    {
        using var card = Cv2.ImDecode(cardJpeg, ImreadModes.Color);
        if (card.Empty()) return [.. printings.Select(p => (p, 0f))];
        using var small = Resize(card, CardDetector.Width, CardDetector.Height);
        var vec = _fingerprinter.EmbedBatch([small])[0];
        using var big = Resize(card, HiW, HiH);
        var border = CardBorder.ClassifySides(big);
        return [.. printings.Select(p => (p, CardBorder.RulesOut(border, p.BorderColor) ? OtherBorder : _index.Contains(p.Id) ? _index.Similarity(vec, p.Id) : 0f)).OrderByDescending(p => p.Item2)];
    }

    /// <summary>The other versions of a card that print the same set code and number (promo pack, prerelease, regular).</summary>
    public List<string> VersionsOf(CardInfo card) =>
        _cards.ById(card.Id) is { } p ? [.. _cards.Versions(p).Where(v => v.Id != p.Id).OrderBy(v => v.Number.EndsWith('s')).Select(v => v.Id)] : [];

    private static decimal Price(CardInfo c) => c.PriceUsd ?? c.PriceUsdFoil ?? c.PriceUsdEtched ?? 0m;

    private double BestSimilarity(string nameKey, float[] vec)
    {
        float best = 0;
        foreach (var p in _cards.PrintingsOfName(nameKey))
            best = Math.Max(best, _index.Similarity(vec, p.Id));
        return best;
    }

    /// <summary>Keywords printed in rules text that sit one letter away from a real card name
    /// ("Flying" → Fling). Only a fuzzy match is ignored; a card actually named this still matches.</summary>
    private static readonly HashSet<string> RulesWords =
    [
        "flying", "trample", "haste", "vigilance", "reach", "deathtouch", "lifelink", "first strike",
        "double strike", "flash", "defender", "menace", "hexproof", "indestructible", "ward", "prowess",
        "flanking", "banding", "shroud", "fear", "intimidate", "regenerate", "enchant creature", "equip",
    ];

    private IEnumerable<NameHit> ReadNames(Mat card, int view, bool topOnly, double minScore)
    {
        Mat region = topOnly
            ? new Mat(card, new Rect(0, 0, (int)(card.Cols * 0.85), (int)(card.Rows * 0.20)))
            : card;
        try
        {
            var found = new List<NameHit>();
            foreach (var text in LineTexts(_ocr.Read(region)))
                if (_cards.MatchName(text, minScore) is { } m && !(m.Score < 1 && RulesWords.Contains(CardIndex.Normalize(text))))
                    found.Add(new NameHit(m.Name, m.Score, text, view));
            return found;
        }
        finally
        {
            if (topOnly) region.Dispose();
        }
    }

    /// <summary>Each OCR line on its own, plus words that sit on the same row joined together
    /// (the reader sometimes splits "Lightning Bolt" into "Lightning" and "Bolt").</summary>
    private static IEnumerable<string> LineTexts(List<TextLine> lines)
    {
        foreach (var l in lines) yield return l.Text;
        var rows = new List<List<TextLine>>();
        foreach (var l in lines.OrderBy(l => l.Top))
        {
            float h = l.Box.Max(p => p.Y) - l.Top;
            var row = rows.FirstOrDefault(r => Math.Abs(r[0].Top - l.Top) < h * 0.5);
            if (row is null) rows.Add([l]); else row.Add(l);
        }
        foreach (var row in rows.Where(r => r.Count > 1))
            yield return string.Join(" ", row.OrderBy(l => l.Left).Select(l => l.Text));
    }

    /// <summary>Once, and blown up further when no set code was found on a card that looks like one that has it: a soft picture needs that,
    /// but it's twice the work, and most cards don't.</summary>
    private CollectorLine ReadCollectorTwice(Mat card, Func<bool> hasSetCode)
    {
        var first = ReadCollector(card);
        if (first.SetCodes.Count > 0 || !hasSetCode()) return first;
        var again = ReadCollector(card, limit: 736);
        return again.SetCodes.Count > 0 ? again : first;
    }

    /// <summary>Modern collector line, bottom-left: "R 0381 DSK • EN", "147/269 R / ELD • EN".</summary>
    private CollectorLine ReadCollector(Mat card, double upscale = 2, int limit = CardTextReader.Blown)
    {
        int y0 = (int)(card.Rows * 0.88);
        using var bottom = new Mat(card, new Rect(0, y0, (int)(card.Cols * 0.62), card.Rows - y0));
        using var big = new Mat();
        if (upscale > 1) Cv2.Resize(bottom, big, new Size(0, 0), upscale, upscale, InterpolationFlags.Cubic);
        else bottom.CopyTo(big);
        var lines = _ocr.Read(big, limit: limit).OrderBy(l => l.Top).Select(l => l.Text);
        return CollectorLine.Parse(string.Join(" ", lines));
    }

    /// <summary>
    /// The copyright line of older/retro frames, e.g. "©1993-1998 Wizards of the Coast, Inc. 128/350" or
    /// "TM & © 2024 Wizards of the Coast 14". Where the number sits (measured on ~290 Scryfall images,
    /// tools/collector_survey): x ~ 0.43-0.75 of the card width, up to ~0.90 on Time Spiral timeshifted and
    /// Future Sight. Reads 95% of the width but keeps only lines that start in the left 70%: the copyright
    /// line always does, the power/toughness box never does.
    /// </summary>
    private string ReadCopyrightLine(Mat card)
    {
        int y0 = (int)(card.Rows * 0.88);
        using var bottom = new Mat(card, new Rect(0, y0, (int)(card.Cols * 0.95), card.Rows - y0));
        float maxLeft = card.Cols * 0.70f;
        return string.Join(" ", _ocr.Read(bottom).Where(l => l.Box.Min(pt => pt.X) < maxLeft).OrderBy(l => l.Top).Select(l => l.Text));
    }

    private Mat Enhance(Mat bgr)
    {
        using var gray = new Mat();
        Cv2.CvtColor(bgr, gray, ColorConversionCodes.BGR2GRAY);
        using var eq = new Mat();
        _clahe.Apply(gray, eq);
        var outBgr = new Mat();
        Cv2.CvtColor(eq, outBgr, ColorConversionCodes.GRAY2BGR);
        return outBgr;
    }

    private static Mat Resize(Mat src, int w, int h)
    {
        var dst = new Mat();
        Cv2.Resize(src, dst, new Size(w, h), 0, 0, src.Width > w ? InterpolationFlags.Area : InterpolationFlags.Cubic);
        return dst;
    }

    public void Dispose()
    {
        Task? warm;
        lock (_indexPart) { _disposed = true; warm = _warm; }
        try { warm?.Wait(); } catch { /* it failed to load, and whoever asked for it was told */ }
        if (_fingerprinterPart.IsValueCreated) _fingerprinter.Dispose();
        _catalog.Dispose();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (_ocrPart.IsValueCreated) _ocr.Dispose();
        _clahe.Dispose();
    }
}
