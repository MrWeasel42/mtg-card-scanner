using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Recognition;
using CardScanner.Core.Sorting;
using CardScanner.Core.Vision;
using OpenCvSharp;
using Xunit;

namespace CardScanner.Core.Tests;

public class FingerprintIndexTests
{
    [Fact]
    public void Finds_nearest_vector()
    {
        var rng = new Random(1);
        int n = 500, dim = 64;
        var ids = Enumerable.Range(0, n).Select(i => $"card{i}").ToArray();
        var vecs = new float[n * dim];
        for (int i = 0; i < n; i++) Normalize(vecs.AsSpan(i * dim, dim), rng);
        var index = new FingerprintIndex(ids, [.. vecs.Select(v => (Half)v)], dim);

        var query = vecs.AsSpan(37 * dim, dim).ToArray();
        for (int d = 0; d < dim; d++) query[d] += (float)(rng.NextDouble() - 0.5) * 0.05f;

        var top = index.Search(query, 5);
        Assert.Equal("card37", top[0].Id);
        Assert.Equal(5, top.Count);
        Assert.True(top[0].Score >= top[1].Score && top[1].Score >= top[4].Score);
    }

    [Fact]
    public void Loads_float16_file()
    {
        var dir = Directory.CreateTempSubdirectory().FullName;
        var values = new Half[] { (Half)0.5f, (Half)(-0.25f), (Half)1f, (Half)0f };
        File.WriteAllBytes(Path.Combine(dir, "f.bin"), values.SelectMany(h => BitConverter.GetBytes(h)).ToArray());
        File.WriteAllLines(Path.Combine(dir, "ids.txt"), ["a", "b"]);
        var index = FingerprintIndex.Load(Path.Combine(dir, "f.bin"), Path.Combine(dir, "ids.txt"), 2);
        Assert.Equal(2, index.Count);
        Assert.Equal("b", index.Search([1f, 0f], 1)[0].Id);
    }

    private static void Normalize(Span<float> v, Random rng)
    {
        float s = 0;
        for (int i = 0; i < v.Length; i++) { v[i] = (float)(rng.NextDouble() * 2 - 1); s += v[i] * v[i]; }
        s = MathF.Sqrt(s);
        for (int i = 0; i < v.Length; i++) v[i] /= s;
    }
}

public class CardDetectorTests
{
    /// <summary>Pastes a card image into a "photo" at an angle, like a phone picture on a table.</summary>
    internal static Mat FakePhoto(Mat card, double angleDeg, int photoW = 1800, int photoH = 1400, bool sideways = false)
    {
        var photo = new Mat(photoH, photoW, MatType.CV_8UC3, new Scalar(120, 110, 100));
        using (var noise = new Mat(photoH, photoW, MatType.CV_8UC3))
        {
            Cv2.Randn(noise, new Scalar(0, 0, 0), new Scalar(8, 8, 8));
            Cv2.Add(photo, noise, photo);
        }
        float cw = 600, ch = cw * 88f / 63f;
        if (sideways) (cw, ch) = (ch, cw);
        var center = new Point2f(photoW / 2f, photoH / 2f);
        var rect = new RotatedRect(center, new Size2f(cw, ch), (float)angleDeg);
        var pts = CardDetector.OrderCorners(rect.Points());
        var src = new[] { new Point2f(0, 0), new Point2f(card.Width - 1, 0), new Point2f(card.Width - 1, card.Height - 1), new Point2f(0, card.Height - 1) };
        using var m = Cv2.GetPerspectiveTransform(src, pts);
        using var mask = new Mat(card.Size(), MatType.CV_8UC1, Scalar.All(255));
        using var warped = new Mat();
        using var warpedMask = new Mat();
        Cv2.WarpPerspective(card, warped, m, photo.Size(), InterpolationFlags.Cubic);
        Cv2.WarpPerspective(mask, warpedMask, m, photo.Size());
        warped.CopyTo(photo, warpedMask);
        return photo;
    }

    internal static Mat LoadFixtureCard(int i)
    {
        var path = Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "Fixtures", "cards"), "*.png").OrderBy(p => p).ElementAt(i);
        return Cv2.ImRead(path, ImreadModes.Color);
    }

    internal static double Similarity(Mat a, Mat b)
    {
        using var r = new Mat();
        Cv2.MatchTemplate(a, b, r, TemplateMatchModes.CCoeffNormed);
        return r.Get<float>(0, 0);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(12)]
    [InlineData(-25)]
    public void Finds_and_straightens_a_tilted_card(double angle)
    {
        using var card = LoadFixtureCard(0);
        using var photo = FakePhoto(card, angle);
        using var found = CardDetector.Detect(photo);
        Assert.True(found.Found, "card outline not found");
        Assert.Equal(CardDetector.Width, found.Card.Width);
        Assert.Equal(CardDetector.Height, found.Card.Height);
        Assert.True(Similarity(found.Card, card) > 0.8, $"straightened card doesn't match ({Similarity(found.Card, card):0.00})");
    }

    [Fact]
    public void Sideways_card_comes_out_portrait()
    {
        using var card = LoadFixtureCard(1);
        using var photo = FakePhoto(card, 0, sideways: true);
        using var found = CardDetector.Detect(photo);
        Assert.True(found.Found);
        Assert.Equal(CardDetector.Height, found.Card.Height);
    }

    // Real phone photos (Nov 15) where the card sits in the white scanner stand and fills about 40% of the photo.
    [Theory]
    [InlineData("shivan_fdn_206.jpg")]
    [InlineData("hydroelectric_mh3_240_foil.jpg")]
    [InlineData("blacksmiths_talent_blb_125_foil.jpg")]
    public void Finds_a_card_inside_the_white_stand(string file)
    {
        using var photo = Cv2.ImRead(Path.Combine(AppContext.BaseDirectory, "Fixtures", "stand", file));
        using var found = CardDetector.Detect(photo);
        Assert.True(found.Found, $"no outline ({found.Method})");
        double w = Math.Abs(found.Corners[1].X - found.Corners[0].X), h = Math.Abs(found.Corners[3].Y - found.Corners[0].Y);
        double frac = w * h / (photo.Width * photo.Height);
        Assert.InRange(frac, 0.25, 0.65);
    }

    [Fact]
    public void Already_cropped_photo_is_used_as_is()
    {
        using var card = LoadFixtureCard(2);
        using var found = CardDetector.Detect(card);
        Assert.Equal(CardDetector.Width, found.Card.Width);
        Assert.True(Similarity(found.Card, card) > 0.9);
    }
}

public class RecognizerTests
{
    private static AppPaths FixturePaths()
    {
        // Copy the fixture pack into a temp app folder laid out like the real one.
        var root = Directory.CreateTempSubdirectory().FullName;
        var paths = new AppPaths(root);
        foreach (var f in new[] { "manifest.json", "catalog.sqlite", "fingerprints.bin", "fingerprint_ids.txt", "model.onnx" })
            File.Copy(Path.Combine(AppContext.BaseDirectory, "Fixtures", f), paths.CatalogFile(f));
        return paths;
    }

    [Fact]
    public void Identifies_every_fixture_card_from_a_tilted_photo()
    {
        var paths = FixturePaths();
        using var rec = Recognizer.Load(paths);
        for (int i = 0; i < 8; i++)
        {
            using var card = CardDetectorTests.LoadFixtureCard(i);
            using var photo = CardDetectorTests.FakePhoto(card, 8 * (i % 3) - 8);
            var result = rec.Identify(photo, $"photo{i}");
            Assert.NotNull(result.Best);
            using var detected = CardDetector.Detect(photo);
            var why = $"card {i}: outline={result.CardOutlineFound} upsideDown={result.UpsideDown} " +
                      $"corners=[{string.Join(" ", detected.Corners.Select(c => $"({c.X:0},{c.Y:0})"))}] " +
                      $"sim={CardDetectorTests.Similarity(detected.Card, card):0.00} " +
                      string.Join(", ", result.Candidates.Select(c => $"{c.Card.Name}={c.Score:0.000}"));
            Assert.True($"Test Card {i}" == result.Best!.Card.Name && !result.UpsideDown, why);
        }
    }

    /// <summary>A card inside a clear sleeve: a slightly bigger, see-through rectangle with a visible edge.</summary>
    private static Mat Sleeve(Mat card, double grow)
    {
        int w = (int)(card.Width * grow), h = (int)(card.Height * (1 + (grow - 1) * 0.7));
        var sleeve = new Mat(h, w, MatType.CV_8UC3, new Scalar(150, 142, 135)); // table seen through clear plastic
        Cv2.Rectangle(sleeve, new Rect(0, 0, w, h), new Scalar(225, 225, 225), 3); // sleeve edge catching light
        card.CopyTo(sleeve[new Rect((w - card.Width) / 2, (h - card.Height) / 2, card.Width, card.Height)]);
        return sleeve;
    }

    [Theory]
    [InlineData(1.04)] // perfect fit / standard sleeve
    [InlineData(1.10)] // double sleeved
    public void Identifies_sleeved_cards(double grow)
    {
        var paths = FixturePaths();
        using var rec = Recognizer.Load(paths);
        int right = 0;
        for (int i = 0; i < 8; i++)
        {
            using var card = CardDetectorTests.LoadFixtureCard(i);
            using var sleeved = Sleeve(card, grow);
            using var photo = CardDetectorTests.FakePhoto(sleeved, 6);
            var result = rec.Identify(photo, $"sleeved{i}");
            if (result.Best?.Card.Name == $"Test Card {i}") right++;
        }
        Assert.True(right >= 6, $"only {right}/8 sleeved cards identified");
    }

    [Fact]
    public void Set_lock_keeps_its_sets_and_flags_others()
    {
        var paths = FixturePaths();
        using var rec = Recognizer.Load(paths);
        using var card = CardDetectorTests.LoadFixtureCard(2);
        using var photo = CardDetectorTests.FakePhoto(card, 4);
        rec.SetLock = new HashSet<string> { "tst" };
        var inLock = rec.Identify(photo, "locked");
        Assert.Equal("Test Card 2", inLock.Best!.Card.Name);
        Assert.False(inLock.FlagReason?.StartsWith("Not from the locked sets") == true);
        rec.SetLock = new HashSet<string> { "hob" };                    // a set this catalog doesn't have a card of
        var outside = rec.Identify(photo, "outside");
        Assert.False(outside.Pinned);
        Assert.StartsWith("Not from the locked sets", outside.FlagReason);
        rec.SetLock = null;
        Assert.Equal((["tst"], ["xyz"]), (rec.CheckSets(["TST", "xyz"]).Known, rec.CheckSets(["TST", "xyz"]).Unknown), new LockComparer());
    }

    private sealed class LockComparer : IEqualityComparer<(List<string>, List<string>)>
    {
        public bool Equals((List<string>, List<string>) a, (List<string>, List<string>) b) => a.Item1.SequenceEqual(b.Item1) && a.Item2.SequenceEqual(b.Item2);
        public int GetHashCode((List<string>, List<string>) o) => 0;
    }

    [Fact]
    public void Identifies_an_upside_down_card()
    {
        var paths = FixturePaths();
        using var rec = Recognizer.Load(paths);
        using var card = CardDetectorTests.LoadFixtureCard(3);
        using var flipped = new Mat();
        Cv2.Rotate(card, flipped, RotateFlags.Rotate180);
        using var photo = CardDetectorTests.FakePhoto(flipped, 5);
        var result = rec.Identify(photo, "flipped");
        Assert.Equal("Test Card 3", result.Best!.Card.Name);
        Assert.True(result.UpsideDown);
    }

    [Fact]
    public void Catalog_lookup_returns_card_details()
    {
        var paths = FixturePaths();
        using var catalog = new CardCatalog(paths.Database);
        var ids = File.ReadAllLines(paths.FingerprintIds);
        var card = catalog.Get(ids[0]);
        Assert.NotNull(card);
        Assert.Equal("tst", card!.SetCode);
        Assert.Equal(0.10m, card.PriceUsd);
    }
}

public class ManifestTests
{
    [Fact]
    public void Parses_published_manifest()
    {
        var m = CatalogManifest.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "manifest.json")));
        Assert.Equal(1, m.Format);
        Assert.Equal(8, m.FingerprintCount);
        Assert.Equal(192, m.Model.Dim);
        Assert.Equal(224, m.Model.Width);
        Assert.Contains("catalog.sqlite", m.Files.Keys);
        Assert.Equal("model-v1", CatalogUpdater.ModelTag("dinov2s-224x308-v1"));
    }
}

public class CollectorLineTests
{
    // Real collector lines read off test photos.
    [Theory]
    [InlineData("R0381 VALERA LUTFULLINA DSK·EN", "381", "dsk", false)]
    [InlineData("M0357 LTC ★EN ANASTASIA BALAKCHINA TM", "357", "ltc", true)]
    [InlineData("Not many do. RO325 DSC·EN PIOTR DURA", "325", "dsc", false)]
    [InlineData("mountainsroots. 147/269R ELDEN GRZEGORZ", "147", "eld", null)]
    [InlineData("015 TM OLENA RICHARDS SLDEN", "15", "sld", null)]
    [InlineData("U0334 CM LTREN NINO IS TM", "334", "ltr", null)]
    [InlineData("R0149 ANNA PAYLEEYA TDM★EN", "149", "tdm", true)]
    [InlineData("MC360 NSEANYO LTC★EN", "360", "ltc", true)]
    [InlineData("LTCENCALDER MOORE M0358", "358", "ltc", null)]
    public void Parses_number_set_and_foil(string raw, string number, string set, bool? foil)
    {
        var c = CollectorLine.Parse(raw);
        Assert.Contains(number, c.Numbers);
        Assert.Contains(set, c.SetCodes);
        Assert.Equal(foil, c.Foil);
    }

    [Fact]
    public void Reads_foreign_language_and_set_size()
    {
        var k = CollectorLine.Parse("U0440 VIKTOR FETSCH TM TRK★KL | U0440 TM&C2026Wizardsof theCoast VIKTORFETSCH TRK★KL");
        Assert.Contains("440", k.Numbers);
        Assert.Contains("trk", k.SetCodes);
        Assert.Equal("KL", k.Language);
        Assert.True(k.ForeignLanguage);
        Assert.True(k.Foil);
        var e = CollectorLine.Parse("R0381 VALERA LUTFULLINA DSK·EN");
        Assert.Equal("EN", e.Language);
        Assert.False(e.ForeignLanguage);
        var t = CollectorLine.Parse("the heart's emotions are tu 124/280C");
        Assert.Contains(280, t.SetTotals);
        Assert.Contains("124", t.Numbers);
        Assert.Null(CollectorLine.Parse("Illus. Kev Walker").Language);
    }

    [Theory]
    [InlineData("Illus. Christopher Rush 1995wizardsofbe Coas", 1995)]
    [InlineData("Dermot Power TM&C1993-2005WizardsoftheCoast,", 2005)]
    [InlineData("Illus,  Rob Alexander", null)]
    [InlineData("Illus, Christopher Rush Agg5 Wizardsofthe oastIncAll rights reserve", 1995)]   // 4ED Bolt, run 3
    [InlineData("Illus, Christopher Rush lgg5 Wizards of theCoast IncAll nights reserved", 1995)]
    [InlineData("Illus. Christopher Rush 3gg5", null)]                                             // no copyright text: don't guess
    public void Reads_copyright_year(string raw, int? year) => Assert.Equal(year, CollectorLine.Parse(raw).CopyrightYear);

    [Theory]
    [InlineData("Illus, Christopher Rush lgg5 Wizards of theCoast IncAll nights reserved", true)]
    [InlineData("Illus. Christopher Rush", false)]
    public void Sees_copyright_text(string raw, bool expected) => Assert.Equal(expected, CollectorLine.Parse(raw).HasCopyrightText);

    [Theory]
    [InlineData("Illus. Anastasia Ovchinnikova TM &  2024 Wizards of the Coast 14", "14", 2024)]   // MH2 retro (H2R)
    [InlineData("C1993-1998WizardsoftheCoast,Inc.128/350", "128", 1998)]                          // Urza's Saga
    [InlineData("TM & C 2012 Wizards of the Coast 101/274", "101", 2012)]                         // Return to Ravnica
    [InlineData("Dermot Power TM&C1993-2005WizardsoftheC0ast,Inc.136/350", "136", 2005)]          // 9th Edition, OCR 0 for O
    public void Reads_number_after_copyright(string line, string number, int year)
    {
        var c = CollectorLine.Empty.WithCopyrightNumbers(line);
        Assert.Contains(number, c.Numbers);
        Assert.Empty(c.SetCodes);
        Assert.Equal(year, c.CopyrightYear);
    }

    [Theory]
    [InlineData("Callia, Hyrax Tower scou M296 R BRIAN VALEZA THBIEN", "296", "thb")]   // dot read as I
    [InlineData("rucie Jaazis R0340 LIGA SMILSHKALNE SOSTEN", "340", "sos")]            // dot read as T
    [InlineData("RO126 XABI GAZTELUA HOBIEN", "126", "hob")]
    [InlineData("L0275 ODEYEN RUE LTR-★EN T", "275", "ltr")]                            // stray dash
    [InlineData("M L.0278 DEYEN RUE .EN LTR", "278", null)]                             // stray dot in the number
    public void Tolerates_common_misreads(string raw, string number, string? set)
    {
        var c = CollectorLine.Parse(raw);
        Assert.Contains(number, c.Numbers);
        if (set is not null) Assert.Contains(set, c.SetCodes);
    }

    [Theory]
    [InlineData("Matt Cavotta &Pa1093 2010 Wizardg or tbe Coasr 16672145", "72", true)]     // Bazaar Trader 72/145
    [InlineData("your hbrary 11 Kieran Yanner C1993-2009wizardsofdiee 110184249", "184", false)] // no "coast" read
    [InlineData("Mike Bierek C199320uoWizardsoftheepastL1C190", "190", true)]                   // LLC read as L1C
    [InlineData("Yee Ryan 0932010WizardsofheCoasrL1C98/2", "98", true)]
    [InlineData("Noah Bradley Q2012Wizards0fde Coast101/274", "101", true)]
    [InlineData("Noah Bradley Q2012Wizards0fde Coast101/274", "1", false)]                    // too short to trust
    public void Finds_a_printing_number_inside_mashed_copyright_digits(string raw, string number, bool expected)
        => Assert.Equal(expected, CollectorLine.Parse(raw).CopyrightDigitsContain(number));

    [Fact]
    public void Old_number_with_lost_slash_still_offers_the_number()
        => Assert.Contains("179", CollectorLine.Empty.WithCopyrightNumbers("Wayne England M&a93-2007Wizardso1the Coast nc17930").Numbers);

    [Fact]
    public void Reads_japanese_showcase_collector_line()
    {
        var c = CollectorLine.Parse("M0165 TM 墨師「御歌頭/SUMIEOKAZU SOA*JP");
        Assert.Contains("165", c.Numbers);
        Assert.Contains("soa", c.SetCodes);
        Assert.True(c.Foil);
    }

    [Fact]
    public void Old_cards_have_no_collector_line()
    {
        var c = CollectorLine.Parse("Illus. Christopher Rush");
        Assert.Empty(c.SetCodes);
        Assert.False(c.HasAny && c.SetCodes.Count > 0);
    }
}

public class CardIndexTests
{
    [Theory]
    [InlineData("Æther Flash", "aether flash")]
    [InlineData("Nazgûl", "nazgul")]
    [InlineData("Niv-Mizzet, Visionary", "nivmizzet visionary")]
    [InlineData("Witch's  Clinic", "witchs clinic")]
    public void Normalizes_names(string input, string expected) => Assert.Equal(expected, CardIndex.Normalize(input));

    [Fact]
    public void Similarity_matches_rapidfuzz_ratio()
    {
        Assert.Equal(1.0, CardIndex.Similarity("abc", "abc"));
        // rapidfuzz: fuzz.ratio("theorists ssanctum", "theorists sanctum") = 97.14
        Assert.Equal(0.9714, CardIndex.Similarity("theorists ssanctum", "theorists sanctum"), 3);
    }

    [Fact]
    public void Matches_names_despite_ocr_typos()
    {
        var db = Path.Combine(AppContext.BaseDirectory, "Fixtures", "catalog.sqlite");
        var index = new CardIndex(db);
        Assert.Equal("test card 3", index.MatchName("Tesl Card 3")!.Value.Name);
        Assert.Null(index.MatchName("completely different words"));
        Assert.NotEmpty(index.PrintingsAt("tst", "0004"));
    }
}

public class CardShapeTests
{
    [Fact]
    public void Straight_card_outline_is_square()
        => Assert.True(CardDetector.IsSquare([new(100, 100), new(600, 110), new(590, 800), new(95, 790)]));

    [Fact]
    public void Crooked_outline_is_rejected()
        // The Bazaar Trader photo: one corner pulled in by a rounded corner + glare.
        => Assert.False(CardDetector.IsSquare([new(119, 365), new(610, 418), new(485, 1146), new(59, 1042)]));
}

public class WhiteBorderTests
{
    [Fact]
    public void Finds_white_border_edge_on_textured_light_background()
    {
        // Textured light-grey mat, a smooth white card (500x700) with a brown frame inset 25px.
        using var img = new Mat(1000, 900, MatType.CV_8UC3);
        Cv2.Randu(img, Scalar.All(120), Scalar.All(200));
        Cv2.Rectangle(img, new Rect(200, 150, 500, 700), new Scalar(225, 230, 232), -1);
        Cv2.Rectangle(img, new Rect(225, 175, 450, 650), new Scalar(40, 70, 120), -1);
        var outer = WhiteBorder.Extend(img, [new(225, 175), new(675, 175), new(675, 825), new(225, 825)]);
        Assert.NotNull(outer);
        var o = CardDetector.OrderCorners(outer!);
        Assert.InRange(o[0].X, 192, 210); Assert.InRange(o[0].Y, 142, 160);
        Assert.InRange(o[2].X, 690, 708); Assert.InRange(o[2].Y, 840, 858);
    }

    [Fact]
    public void One_odd_side_does_not_spoil_the_white_border()
    {
        // Like Library of Leng: the top border reads wider (a scuff) than the other three sides.
        using var img = new Mat(1000, 900, MatType.CV_8UC3);
        Cv2.Randu(img, Scalar.All(120), Scalar.All(200));
        Cv2.Rectangle(img, new Rect(200, 135, 500, 715), new Scalar(225, 230, 232), -1);   // card, extra 15px on top
        Cv2.Rectangle(img, new Rect(225, 175, 450, 650), new Scalar(40, 70, 120), -1);
        Assert.NotNull(WhiteBorder.Extend(img, [new(225, 175), new(675, 175), new(675, 825), new(225, 825)]));
    }

    [Fact]
    public void Leaves_black_bordered_cards_alone()
    {
        using var img = new Mat(1000, 900, MatType.CV_8UC3, new Scalar(230, 230, 230));
        Cv2.Rectangle(img, new Rect(200, 150, 500, 700), new Scalar(20, 20, 20), -1);
        Assert.Null(WhiteBorder.Extend(img, [new(200, 150), new(700, 150), new(700, 850), new(200, 850)]));
    }
}

public class DetailCompareTests
{
    // Two "editions" of the same card: identical art, but the artist line sits at a different height
    // (like Unlimited vs Revised).
    private static Mat Edition(int illusY)
    {
        var m = new Mat(1360, 976, MatType.CV_8UC3, new Scalar(220, 220, 220));
        Cv2.Rectangle(m, new Rect(60, 120, 856, 600), new Scalar(40, 90, 160), -1);          // art
        Cv2.Rectangle(m, new Rect(70, 860, 836, 300), new Scalar(200, 160, 120), -1);        // text box
        Cv2.PutText(m, "Counters target spell", new Point(120, 920), HersheyFonts.HersheySimplex, 1.4, Scalar.Black, 3);
        Cv2.PutText(m, "Illus. Mark Poole", new Point(80, illusY), HersheyFonts.HersheySimplex, 1.1, Scalar.Black, 2);
        Cv2.Rectangle(m, new Rect(860, 760, 50, 50), Scalar.Black, 4);                       // set symbol
        return m;
    }

    [Fact]
    public void Prefers_the_edition_whose_layout_matches()
    {
        var dir = Directory.CreateTempSubdirectory().FullName;
        using var unlimited = Edition(1245);
        using var revised = Edition(1280);
        Cv2.ImWrite(Path.Combine(dir, "u.png"), unlimited);
        Cv2.ImWrite(Path.Combine(dir, "r.png"), revised);
        using var photo = revised.Clone();
        using var noise = new Mat(photo.Size(), photo.Type());
        Cv2.Randn(noise, Scalar.All(0), Scalar.All(8));
        Cv2.Add(photo, noise, photo);
        Cv2.ImEncode(".jpg", photo, out var jpeg);
        var s = DetailCompare.Score(jpeg, [("u", Path.Combine(dir, "u.png")), ("r", Path.Combine(dir, "r.png"))]);
        Assert.Equal("r", s.OrderByDescending(x => x.Score).First().Id);
    }
}

public class FinishTests
{
    private static CardInfo Card(string finishes, string special = "") =>
        new("id", "Island", "ltr", "The Lord of the Rings", "715", "2023-06-23", "2015", finishes, "", special, null, null, null, "");

    [Fact] public void Foil_only_printing_is_foil() => Assert.Equal("foil", Finish.Detect(Card("foil", "surge foil"), null).Key);
    [Fact] public void Star_means_foil() => Assert.Equal("foil", Finish.Detect(Card("nonfoil,foil"), true).Key);
    [Fact] public void Dot_means_nonfoil() => Assert.Equal("nonfoil", Finish.Detect(Card("nonfoil,foil"), false).Key);

    private static CardInfo OldCard() =>
        new("id", "Seedtime", "jud", "Judgment", "130", "2002-05-27", "1997", "nonfoil,foil", "", "", null, null, null, "");

    [Fact] public void Shooting_star_means_foil() => Assert.Equal("foil", Finish.Detect(OldCard(), null, 0.85).Key);
    [Fact] public void No_shooting_star_means_nonfoil() => Assert.Equal(("nonfoil", true), (Finish.Detect(OldCard(), null, 0.30).Key, Finish.Detect(OldCard(), null, 0.30).Sure));
    [Fact] public void Star_check_ignored_outside_1999_2003() => Assert.False(Finish.Detect(Card("nonfoil,foil"), null, 0.95).Sure);

    [Fact]
    public void No_list_symbol_on_a_plain_card()
    {
        using var plain = new Mat(1360, 976, OpenCvSharp.MatType.CV_8UC3);
        Cv2.Randu(plain, new Scalar(10, 10, 10), new Scalar(40, 40, 40));
        Assert.True(ListSymbol.Score(plain) < ListSymbol.SeenAt);
    }

    [Fact]
    public void No_star_on_a_card_without_one()
    {
        // A green card with some texture but no star.
        using var plain = new Mat(1360, 976, OpenCvSharp.MatType.CV_8UC3);
        Cv2.Randu(plain, new Scalar(30, 100, 30), new Scalar(60, 140, 60));
        Assert.True(ShootingStar.Score(plain) < ShootingStar.NonFoilBelow);
    }

    [Fact]
    public void Unknown_defaults_to_nonfoil_and_says_so()
    {
        var (key, _, sure) = Finish.Detect(Card("nonfoil,foil"), null);
        Assert.Equal("nonfoil", key);
        Assert.False(sure);
    }

    [Fact]
    public void Options_only_list_what_was_printed()
    {
        var o = Finish.OptionsFor(Card("foil,etched", "surge foil"));
        Assert.Equal(["Foil (surge foil)", "Etched foil"], o.Select(x => x.Label));
    }
}

public class CardBorderTests
{
    private static Mat CardWithBorder(Scalar border, Scalar inside)
    {
        var card = new Mat(1360, 976, MatType.CV_8UC3, border);
        card[new Rect(60, 60, 976 - 120, 1360 - 120)].SetTo(inside);
        return card;
    }

    [Fact]
    public void Tells_white_from_black_borders()
    {
        using var white = CardWithBorder(new Scalar(235, 238, 240), new Scalar(40, 60, 200));
        using var black = CardWithBorder(new Scalar(20, 18, 16), new Scalar(40, 60, 200));
        using var red = CardWithBorder(new Scalar(40, 50, 210), new Scalar(40, 60, 200));
        Assert.Equal("white", CardBorder.Classify(white));
        Assert.Equal("black", CardBorder.Classify(black));
        Assert.Null(CardBorder.Classify(red));
    }

    /// <summary>Scan 0512 (Shivan Dragon, 4th Edition): warm light, and the crop cut the left border off.</summary>
    [Fact]
    public void One_side_cut_off_still_shows_a_white_border()
    {
        using var card = CardWithBorder(new Scalar(170, 215, 231), new Scalar(40, 60, 200));     // saturation 67
        card[new Rect(0, 0, 60, 1360)].SetTo(new Scalar(40, 60, 200));
        Assert.Null(CardBorder.Classify(card));
        Assert.Equal("white", CardBorder.ClassifySides(card));
        using var red = CardWithBorder(new Scalar(40, 50, 210), new Scalar(40, 60, 200));
        Assert.Null(CardBorder.ClassifySides(red));
        Assert.True(CardBorder.RulesOut("white", "black") && CardBorder.RulesOut("black", "white"));
        Assert.False(CardBorder.RulesOut(null, "black") || CardBorder.RulesOut("white", "white") || CardBorder.RulesOut("black", "borderless"));
    }

    [Fact]
    public void Sees_white_border_inside_a_dark_sleeve_edge()
    {
        // Cropped at the sleeve: a dark 2% rim, then the card's white border, then a red frame.
        using var card = new Mat(1360, 976, MatType.CV_8UC3, new Scalar(30, 30, 30));
        card[new Rect(20, 20, 976 - 40, 1360 - 40)].SetTo(new Scalar(225, 228, 230));
        card[new Rect(70, 70, 976 - 140, 1360 - 140)].SetTo(new Scalar(40, 60, 200));
        Assert.Equal("white", CardBorder.Classify(card));
    }

    [Fact]
    public void Sleeved_black_border_stays_black()
    {
        using var card = new Mat(1360, 976, MatType.CV_8UC3, new Scalar(20, 20, 20));
        card[new Rect(80, 80, 976 - 160, 1360 - 160)].SetTo(new Scalar(230, 230, 230));
        Assert.Equal("black", CardBorder.Classify(card));
    }
}

public class WeakPcTests
{
    /// <summary>Basic laptops have 2 to 4 plain cores: all of them read cards. Bigger PCs count each core twice.</summary>
    [Theory]
    [InlineData(1, 1)] [InlineData(2, 2)] [InlineData(4, 4)] [InlineData(6, 4)] [InlineData(8, 4)] [InlineData(16, 8)]
    public void Uses_the_cores_a_small_laptop_has(int processors, int threads) => Assert.Equal(threads, CardScanner.Core.Ocr.Engine.Threads(processors));
}

public class TextReaderTests(Xunit.Abstractions.ITestOutputHelper output)
{
    /// <summary>
    /// Parity check: these images were rendered and read by the Python reference implementation
    /// (the one measured on real card photos). The C# reader must read exactly the same text.
    /// </summary>
    [Theory]
    [InlineData("name1")]
    [InlineData("name2")]
    [InlineData("name3")]
    [InlineData("name4")]
    [InlineData("collector")]
    public void Reads_the_same_text_as_the_reference(string key)
    {
        var dir = Path.Combine(AppContext.BaseDirectory, "Fixtures", "ocr");
        var expected = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, string[]>>(
            File.ReadAllText(Path.Combine(dir, "expected.json")))![key];
        using var img = Cv2.ImRead(Path.Combine(dir, key + ".png"), ImreadModes.Color);
        using var reader = new CardScanner.Core.Ocr.CardTextReader(CardScanner.Core.Ocr.CardTextReader.DefaultModelDir);
        var lines = reader.Read(img, limit: 736);      // the reference's size; the app's own is smaller (see Detect)
        foreach (var l in lines) output.WriteLine($"'{l.Text}' {l.Confidence:0.000} at ({l.Left:0},{l.Top:0})");
        Assert.Equal(expected, lines.Select(l => l.Text).ToArray());
    }
}


public class BinSorterTests
{
    private static CardFacts Card(string name = "Lightning Bolt", decimal? price = 2.5m, string colors = "R", string type = "Instant",
                                  string rarity = "common", string set = "lea", bool flagged = false) =>
        new(name, price, colors, type, rarity, set, "1", flagged, flagged ? "not sure" : null);

    [Fact]
    public void PriceBrackets_AllNineBins()
    {
        var s = new BinSetup { BinsInUse = 9, By = SortBy.Price };
        Assert.Equal(["Up to $1", "$1–5", "$5–10", "$10–25", "$25–50", "Over $50"], BinSorter.Categories(s));
        Assert.Equal(1, BinSorter.Choose(s, Card(price: 0.25m)).Bin);
        Assert.Equal(1, BinSorter.Choose(s, Card(price: 1m)).Bin);      // on the edge: the lower bin ("equal or less")
        Assert.Equal(2, BinSorter.Choose(s, Card(price: 1.01m)).Bin);
        Assert.Equal(5, BinSorter.Choose(s, Card(price: 50m)).Bin);
        Assert.Equal(6, BinSorter.Choose(s, Card(price: 50.01m)).Bin);
        Assert.Equal(2, BinSorter.Choose(s, Card(price: 4.99m)).Bin);
        Assert.Equal(6, BinSorter.Choose(s, Card(price: 120m)).Bin);
        Assert.Equal(9, BinSorter.Choose(s, Card(price: null)).Bin);     // no price: Flagged
        Assert.Equal(9, BinSorter.Choose(s, Card(flagged: true)).Bin);
    }

    [Fact]
    public void TenBins_LastOneIsFlagged()
    {
        Assert.Equal(10, BinSetup.MaxBins);
        var s = new BinSetup { BinsInUse = 10, By = SortBy.Price };
        s.ApplyPreset(SortBy.Price);
        Assert.Equal(9, s.EffectiveRules().Count(r => r != null));
        Assert.Equal(9, BinSorter.Choose(s, Card(price: 250m)).Bin);
        Assert.Equal(10, BinSorter.Choose(s, Card(flagged: true)).Bin);
    }

    [Fact]
    public void ThreeBinsInUse_RestRidesToTheEnd()
    {
        var s = new BinSetup { BinsInUse = 3, By = SortBy.Price };
        Assert.Equal(1, BinSorter.Choose(s, Card(price: 0.5m)).Bin);
        Assert.Equal(2, BinSorter.Choose(s, Card(price: 2m)).Bin);
        var big = BinSorter.Choose(s, Card(price: 30m));
        Assert.Equal(3, big.Bin);
        Assert.Equal(5, big.WantedBin);
        Assert.True(big.Rerouted);
        Assert.Contains("bin 5 is off", big.Reason);
        Assert.Equal("off", BinSorter.BinLabels(s)[3]);
        Assert.StartsWith("Flagged", BinSorter.BinLabels(s)[2]);
    }

    [Fact]
    public void Colors_Lands_Multicolor()
    {
        Assert.Equal(1, BinSorter.ColorIndex("U", "Creature — Weird // Land"));          // MDFC: front face decides
        Assert.Equal(7, BinSorter.ColorIndex("", "Land // Land"));
        var s = new BinSetup { BinsInUse = 9, By = SortBy.Color };
        Assert.Equal(4, BinSorter.Choose(s, Card(colors: "R")).Bin);
        Assert.Equal(6, BinSorter.Choose(s, Card(colors: "U,R")).Bin);
        Assert.Equal(7, BinSorter.Choose(s, Card(colors: "", type: "Artifact")).Bin);
        Assert.Equal(8, BinSorter.Choose(s, Card(colors: "G", type: "Land Creature — Forest Dryad")).Bin);
        Assert.Equal(8, BinSorter.Choose(s, Card(colors: "", type: "Basic Land — Forest")).Bin);
    }

    [Fact]
    public void Custom_rules_per_bin()
    {
        var s = new BinSetup
        {
            BinsInUse = 4,
            Rules =
            [
                new BinRule { Kind = RuleKind.Type, Types = ["Creature"] },
                new BinRule { Kind = RuleKind.Color, Colors = ["U", "B"] },
                new BinRule { Kind = RuleKind.Price, Min = 5m, Name = "Bulk rares+" },
                new BinRule { Kind = RuleKind.Rarity, Rarities = ["mythic"] },
            ],
        };
        Assert.Equal(1, BinSorter.Choose(s, Card(type: "Creature — Goblin", colors: "U")).Bin);      // first bin that fits wins
        Assert.Equal(2, BinSorter.Choose(s, Card(colors: "B")).Bin);
        Assert.Equal(3, BinSorter.Choose(s, Card(price: 7m)).Bin);
        Assert.Equal("Bulk rares+", BinSorter.Choose(s, Card(price: 7m)).Label);
        var m = BinSorter.Choose(s, Card(rarity: "mythic", price: 1m));
        Assert.Equal(4, m.Bin);                          // bin 4 is the end bin: shares it with Flagged
        Assert.Equal(4, m.WantedBin);
        var none = BinSorter.Choose(s, Card(price: 1m));  // red common instant: no bin takes it
        Assert.Equal(4, none.Bin);
        Assert.Equal("Everything else", none.Label);
        Assert.Equal(["Creature", "Blue + Black", "Bulk rares+", "Flagged + everything else", "off"], BinSorter.BinLabels(s).Take(5));
    }

    [Fact]
    public void Old_settings_without_rules_still_sort()
    {
        var json = """{"BinsInUse":3,"By":"Price","PriceBreaks":[2,10]}""";
        var s = System.Text.Json.JsonSerializer.Deserialize<BinSetup>(json)!;
        Assert.Equal(["Up to $2", "$2–10", "Flagged + everything else"], BinSorter.BinLabels(s).Take(3));
        Assert.Equal(2, BinSorter.Choose(s, Card(price: 3m)).Bin);
        var round = System.Text.Json.JsonSerializer.Deserialize<BinSetup>(System.Text.Json.JsonSerializer.Serialize(new BinSetup { Rules = [new BinRule { Kind = RuleKind.Letters, Letters = "#" }, null] }))!;
        Assert.Equal(RuleKind.Letters, round.Rules[0]!.Kind);
        Assert.Null(round.Rules[1]);
        Assert.Equal(1, BinSorter.Choose(round, Card(name: "1996 World Champion")).Bin);
    }

    [Fact]
    public void Alphabet_And_Rarity_And_Set()
    {
        var a = new BinSetup { BinsInUse = 9, By = SortBy.Alphabet };
        Assert.Equal(1, BinSorter.Choose(a, Card(name: "Ancestral Recall")).Bin);
        Assert.Equal(3, BinSorter.Choose(a, Card(name: "Lightning Bolt")).Bin);
        Assert.Equal(4, BinSorter.Choose(a, Card(name: "Sol Ring")).Bin);
        Assert.Equal(1, BinSorter.Choose(a, Card(name: "Æther Vial")).Bin);
        var r = new BinSetup { BinsInUse = 9, By = SortBy.Rarity };
        Assert.Equal(4, BinSorter.Choose(r, Card(rarity: "mythic")).Bin);
        Assert.Equal(5, BinSorter.Choose(r, Card(rarity: "bonus")).Bin);
        var st = new BinSetup { BinsInUse = 9, By = SortBy.Set, SetGroups = ["MH3, MH2", "trk"] };
        Assert.Equal(1, BinSorter.Choose(st, Card(set: "mh2")).Bin);
        Assert.Equal(2, BinSorter.Choose(st, Card(set: "TRK")).Bin);
        Assert.Equal(3, BinSorter.Choose(st, Card(set: "lea")).Bin);
    }

    [Fact]
    public void CardType_Preset_Fills_A_Bin_Per_Type()
    {
        var t = new BinSetup { BinsInUse = 9, By = SortBy.Type };
        t.ApplyPreset(SortBy.Type);
        Assert.Equal(8, t.EffectiveRules().Count(r => r?.Kind == RuleKind.Type));
        // 9 bins: creatures (the biggest pile) get two, A-L and M-Z; planeswalkers and battles share one
        Assert.Equal(2, BinSorter.Choose(t, Card(name: "Tarmogoyf", type: "Legendary Creature — Elf")).Bin);
        Assert.Equal(1, BinSorter.Choose(t, Card(name: "Bronze Golem", type: "Artifact Creature — Golem")).Bin);
        Assert.Equal(5, BinSorter.Choose(t, Card(type: "Artifact")).Bin);
        Assert.Equal(7, BinSorter.Choose(t, Card(type: "Battle — Siege")).Bin);
        Assert.Equal(8, BinSorter.Choose(t, Card(type: "Basic Land — Forest")).Bin);
    }

    private static BinSetup DeckSetup(string list, bool exact) => new()
    {
        BinsInUse = 4,
        Rules =
        [
            new BinRule { Kind = RuleKind.Deck, DeckList = list, ExactPrinting = exact },
            new BinRule { Kind = RuleKind.Price, Max = 1m },
            new BinRule { Kind = RuleKind.Anything },
        ],
    };

    [Fact]
    public void DeckList_Parses_Common_Text_Formats()
    {
        var d = DeckList.Parse("Deck\n4 Lightning Bolt\n1x Sol Ring (CMM) 400 *F*\nCounterspell\n// note\nSideboard\n2 Lightning Bolt\nMaybeboard\n1 Black Lotus");
        Assert.Equal(3, d.Count);
        Assert.Equal(new DeckEntry("Lightning Bolt", 6), d[0]);
        Assert.Equal(new DeckEntry("Sol Ring", 1, "CMM", "400"), d[1]);
        Assert.Equal(new DeckEntry("Counterspell", 1), d[2]);
        Assert.Equal("Fire // Ice", DeckList.Parse("1 Fire / Ice")[0].Name);
    }

    [Fact]
    public void DeckBin_Takes_Only_The_Copies_The_List_Needs_And_Goes_First()
    {
        var st = DeckSetup("2 Lightning Bolt\n1 Fire // Ice", exact: false);
        var progress = new DeckProgress();
        var bolt = Card(price: 50m);
        for (int n = 0; n < 2; n++)
        {
            var c = BinSorter.Choose(st, bolt, progress);
            Assert.Equal(1, c.Bin);                         // beats the price bins even though $50 would go elsewhere
            Assert.True(c.IsDeckHit);
            progress.Add(c.DeckBin, c.DeckLine);
        }
        var third = BinSorter.Choose(st, bolt, progress);
        Assert.Equal(3, third.Bin);                         // deck is full: on to "everything else"
        Assert.False(third.IsDeckHit);
        Assert.Equal(1, BinSorter.Choose(st, Card(name: "Fire", price: 0.2m), progress).Bin);   // front face of a split card
        Assert.Equal(2, BinSorter.Choose(st, Card(name: "Shock", price: 0.2m), progress).Bin);  // not in the deck
    }

    [Fact]
    public void DeckBin_Any_Printing_Or_Exact_Printing()
    {
        var sol = Card(name: "Sol Ring", price: 3m, type: "Artifact", set: "cmm") with { CollectorNumber = "400" };
        var other = sol with { SetCode = "c21", CollectorNumber = "263" };
        var exact = DeckSetup("1 Sol Ring (CMM) 400\n1 Counterspell", exact: true);
        Assert.Equal(1, BinSorter.Choose(exact, sol).Bin);
        Assert.NotEqual(1, BinSorter.Choose(exact, other).Bin);
        Assert.Equal(1, BinSorter.Choose(exact, Card(name: "Counterspell", set: "zzz")).Bin);   // list names no printing
        Assert.Equal(1, BinSorter.Choose(DeckSetup("1 Sol Ring (CMM) 400", exact: false), other).Bin);
    }
}
