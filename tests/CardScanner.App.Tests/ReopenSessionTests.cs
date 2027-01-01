using System.Text.Json;
using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>Taking a card out of a scan, and opening a saved session again.</summary>
public class ReopenSessionTests
{
    private static IdentifyViewModel NewScan(string? root = null)
    {
        var scan = new IdentifyViewModel(null!, new AppPaths(root ?? Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N"))));
        scan.Settings.AlertSound = false;
        return scan;
    }

    private static CardInfo Card(string name, string number = "1", string type = "Instant", string finishes = "nonfoil,foil") =>
        new($"{name}-{number}", name, "m10", "Magic 2010", number, "2009-07-17", "2003", finishes, "", "", 2, 3, null, "", "common", "R", type);

    private static ResultItemViewModel Scanned(IdentifyViewModel owner, string name, bool pinned = true, string number = "1", string type = "Instant", string photo = "") => new(new RecognitionResult
    {
        Source = name + ".jpg", CardImageJpeg = System.Text.Encoding.UTF8.GetBytes(photo), CardOutlineFound = true, UpsideDown = false, Elapsed = TimeSpan.FromSeconds(1), Pinned = pinned,
        PinReason = pinned ? "name + set + number agree" : null, NameRead = name,
        Candidates = [new Candidate(Card(name, number, type), 1, 1, true, true, true)],
    }, owner);

    private static async Task<JsonElement> Send(IdentifyViewModel scan, ResultItemViewModel item, string query = "same=hold&finish=nonfoil") => JsonSerializer.SerializeToElement(
        (await scan.AddPhoneScanAsync(item, "none.jpg", new PhoneLink.Request("POST", "/api/scan", new Dictionary<string, string>(), [], "phone", query))).Item2);

    private static async Task<IdentifyViewModel> PhoneSession(params string[] cards)
    {
        var scan = NewScan();
        await scan.HandlePhoneRequestAsync(new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone"));
        // a card named twice in a row is an accident here: it gets in because the finish was changed, without asking for a copy
        string? last = null;
        foreach (var c in cards) { await Send(scan, Scanned(scan, c), "same=hold&finish=" + (c == last ? "foil" : "nonfoil")); last = c; }
        return scan;
    }

    private static void Finish(IdentifyViewModel scan) { scan.StopSessionCommand.Execute(null); scan.FinishSessionCommand.Execute(null); }
    private static PastSession Only(IdentifyViewModel scan) => Assert.Single(PastSession.All(scan.ExportFolder));
    private static string[] Saved(IdentifyViewModel scan) => [.. SessionCards.Load(Only(scan).Folder)!.Select(c => c.Card!.Name)];

    [AvaloniaFact]
    public async Task A_card_scanned_twice_is_removed_and_put_back()
    {
        var scan = await PhoneSession("Opt", "Shock", "Shock", "Duress");
        Assert.True(scan.HasTwice);
        Assert.Equal("👯 Twice in a row (2)", scan.TwiceLabel);
        var extra = scan.Results[1];
        Assert.Equal("Same card as Scan 0002, right before it", extra.TwinText);
        scan.OpenCompare(extra, extra.Top!);
        extra.RemoveCommand.Execute(null);
        Assert.NotEqual(extra, scan.Compare?.Item);
        Assert.False(scan.HasTwice);
        Assert.Equal(["Opt", "Shock", "Duress"], Saved(scan));
        Assert.Equal(3, Only(scan).Record.Cards);
        Assert.Equal("↶ Put back (Shock)", scan.UndoText);
        scan.UndoCommand.Execute(null);
        Assert.Equal(["Opt", "Shock", "Shock", "Duress"], Saved(scan));
        Assert.Equal(extra, scan.Results[1]);
        foreach (var r in scan.Results.ToList()) r.RemoveCommand.Execute(null);
        Assert.Empty(Saved(scan));                                      // also when none is left
    }

    [AvaloniaFact]
    public async Task Removed_after_Finish_it_is_gone_from_the_CSV_and_the_collection_too()
    {
        var scan = await PhoneSession("Opt", "Shock", "Shock");
        Finish(scan);
        scan.Results[0].RemoveCommand.Execute(null);
        var s = Only(scan);
        Assert.Equal(2, s.Record.Cards);
        Assert.Contains(s.Record.Exports, f => File.ReadAllText(f).Contains("Shock") && !File.ReadAllText(f).Contains(",2,,Shock"));
        Assert.Equal(2, scan.AddToCollection(s.Folder, s.Record, "", "", "")!.Added);
        Assert.True(scan.Results.All(r => r.Committed && !r.CanRemove));
        scan.Results[0].RemoveCommand.Execute(null);                    // it's in the collection: removed there, not here
        Assert.Equal(2, scan.Results.Count);
    }

    [AvaloniaFact]
    public async Task What_was_read_off_a_card_is_kept_with_the_session()
    {
        var scan = await PhoneSession("Opt", "Shock");
        Finish(scan);
        var s = Only(scan);
        Assert.Equal("Opt", SessionCards.Load(s.Folder)![0].Read!.Name);
        scan = NewScan(scan.AppPaths.Root);
        Assert.Null(await scan.ReopenAsync(s));
        Assert.Equal("Shock", scan.Results.Single(r => r.Top!.Name == "Shock").Top!.ReadBack!.Name.Text);
    }

    [AvaloniaFact]
    public void The_price_next_to_a_printing_is_the_one_of_the_finish_set()
    {
        var scan = NewScan();
        var item = new ResultItemViewModel(new RecognitionResult
        {
            Source = "x.jpg", CardImageJpeg = [], CardOutlineFound = true, UpsideDown = false, Elapsed = TimeSpan.Zero, Pinned = true, PinReason = "x", NameRead = "Necrogoyf",
            Candidates = [new Candidate(Card("Necrogoyf") with { SpecialFoil = "Ripple Foil" }, 1, 1, true, true, true)],
        }, scan);
        item.SelectedFinish = item.FinishOptions.Single(o => o.Key == "nonfoil");
        Assert.Equal("$2.00", item.Top!.Extra);
        int told = 0;
        item.Top.PropertyChanged += (_, e) => told += e.PropertyName == "Extra" ? 1 : 0;
        item.SelectedFinish = item.FinishOptions.Single(o => o.Key == "foil");
        Assert.Equal(("Ripple Foil · $3.00 foil", true), (item.Top.Extra, told > 0));
    }

    [AvaloniaFact]
    public async Task A_saved_session_opens_again_as_it_was_left()
    {
        var first = await PhoneSession("Opt");
        await Send(first, Scanned(first, "Shock", pinned: false));
        await Send(first, Scanned(first, "Duress"));
        await Send(first, Scanned(first, "Ponder"));
        first.Results.Single(r => r.ShownCard!.Name == "Duress").MarkTopCorrectCommand.Execute(null);
        first.Results.Single(r => r.ShownCard!.Name == "Ponder").MarkNotListedCommand.Execute(null);
        var opt = first.Results.Single(r => r.ShownCard!.Name == "Opt");
        opt.Condition = "Lightly Played"; opt.Signed = true; opt.SignedBy = "Tyler"; opt.SelectedFinish = opt.FinishOptions.Single(o => o.Key == "foil");
        Finish(first);
        var s = Only(first);
        var ended = s.Record.Ended;
        var before = File.ReadAllText(Path.Combine(s.Folder, "cards.json"));

        // the app was closed and started again
        var scan = NewScan(first.AppPaths.Root);
        Assert.Null(await scan.ReopenAsync(s));
        Assert.True(scan is { SessionActive: true, SessionReviewing: true, SessionHasBins: false });
        Assert.Equal(["Ponder", "Duress", "Shock", "Opt"], scan.Results.Select(r => r.ShownCard!.Name));
        Assert.Equal(ReviewFilter.Queue, scan.Filter);
        Assert.Equal("Shock", Assert.Single(scan.Shown).ShownCard!.Name);
        Assert.Equal("as it was saved", scan.Results.Single(r => r.ShownCard!.Name == "Opt").FinishNote);     // foil: not "set by you", it may have been the scanner
        scan.FinishSessionCommand.Execute(null);
        Assert.Equal(before, File.ReadAllText(Path.Combine(s.Folder, "cards.json")));                  // only looking changes nothing
        Assert.Equal(ended, Only(scan).Record.Ended);

        // add it, open it again, fix and remove: nothing is added twice
        Assert.Equal(2, scan.AddToCollection(s.Folder, s.Record, "", "", "")!.Added);
        var later = NewScan(first.AppPaths.Root);
        Assert.Null(await later.ReopenAsync(Only(later)));
        Assert.Equal(2, later.Results.Count(r => r.Committed));
        later.Results.Single(r => r.ShownCard!.Name == "Shock").MarkTopCorrectCommand.Execute(null);
        later.Results.Single(r => r.ShownCard!.Name == "Ponder").RemoveCommand.Execute(null);
        later.FinishSessionCommand.Execute(null);
        Assert.Equal(["Opt", "Shock", "Duress"], Saved(later));
        Assert.Equal(1, later.AddToCollection(s.Folder, s.Record, "", "", "")!.Added);
        Assert.Equal(0, later.AddToCollection(s.Folder, s.Record, "", "", "")!.Added);
    }

    [AvaloniaFact]
    public async Task Another_session_isnt_mixed_in_and_the_phone_can_go_on()
    {
        var scan = await PhoneSession("Opt");
        await Send(scan, Scanned(scan, "Shock", pinned: false));
        Finish(scan);
        var s = Only(scan);
        await scan.HandlePhoneRequestAsync(new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone"));
        Assert.Empty(scan.Results);
        Assert.Contains("1 card of", scan.ExportText);
        Assert.NotNull(await scan.ReopenAsync(s));                        // one is open
        await Send(scan, Scanned(scan, "Duress"));
        Finish(scan);
        Assert.Null(await scan.ReopenAsync(s));
        Assert.Equal(2, scan.Results.Count);
        await scan.HandlePhoneRequestAsync(new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone"));
        Assert.True(scan.SessionRunning);
        Assert.Equal(2, SessionCards.Load(s.Folder)!.Count);
    }

    [AvaloniaFact]
    public async Task Scanning_goes_on_in_an_old_session_after_the_app_was_closed()
    {
        var start = new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone");
        var first = await PhoneSession("Opt", "Shock");                    // closed without Finish
        first.FlushSessionCards();
        var scan = NewScan(first.AppPaths.Root);
        Assert.False(Only(scan).Finished);
        Assert.Null(await scan.GoOnAsync(Only(scan)));
        Assert.True(scan.SessionRunning);
        await scan.HandlePhoneRequestAsync(start);                         // the phone joins it
        Assert.True((await Send(scan, Scanned(scan, "Shock"))).GetProperty("held").GetBoolean());                      // the last card, held up again
        var next = await Send(scan, Scanned(scan, "Duress"));
        Assert.Equal((3, "Scan 0003"), (next.GetProperty("count").GetInt32(), next.GetProperty("scan").GetString()));
        Finish(scan);
        Assert.Equal(["Opt", "Shock", "Duress"], Saved(scan));
        Assert.Equal(3, scan.AddToCollection(Only(scan).Folder, Only(scan).Record, "", "", "")!.Added);

        var later = NewScan(first.AppPaths.Root);                          // finished and added: more cards can still join
        Assert.Null(await later.GoOnAsync(Only(later)));
        Assert.False(Only(later).Finished);
        await Send(later, Scanned(later, "Ponder"));
        later.StopSessionCommand.Execute(null);
        later.KeepScanningCommand.Execute(null);                           // stopped too early
        Assert.True((await Send(later, Scanned(later, "Brainstorm"))).GetProperty("ok").GetBoolean());
        Finish(later);
        Assert.Equal(["Opt", "Shock", "Duress", "Ponder", "Brainstorm"], Saved(later));
        Assert.True(Only(later).Finished);
        Assert.Equal(2, later.AddToCollection(Only(later).Folder, Only(later).Record, "", "", "")!.Added);
    }

    [AvaloniaFact]
    public async Task Sessions_are_combined_checked_together_and_taken_apart_again()
    {
        var a = await PhoneSession("Opt", "Shock");
        Finish(a);
        Assert.Equal(2, a.AddToCollection(Only(a).Folder, Only(a).Record, "", "", "")!.Added);          // this one is in the collection already
        var root = a.AppPaths.Root;
        var b = NewScan(root);
        foreach (var c in "Duress Ponder".Split(' ')) await Send(b, Scanned(b, c), "same=add&finish=nonfoil");
        await b.HandlePhoneRequestAsync(new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone"));
        foreach (var c in "Duress Ponder".Split(' ')) await Send(b, Scanned(b, c), "same=add&finish=nonfoil");
        Finish(b);

        var scan = NewScan(root);
        var both = PastSession.All(scan.ExportFolder).ToList();
        Assert.Equal(2, both.Count);
        Assert.Null(scan.Combine([both[0]]).Made);
        var made = scan.Combine(both).Made!;
        Assert.Equal(made.Folder, Only(scan).Folder);                                                    // the two are inside it now
        Assert.Null(await scan.ReopenAsync(Only(scan)));
        Assert.Equal(4, scan.Results.Count);
        Assert.Equal(4, scan.Results.Select(r => r.ScanNumber).Distinct().Count());
        scan.Results.Single(r => r.ShownCard!.Name == "Ponder").RemoveCommand.Execute(null);
        Finish(scan);
        Assert.Equal(1, scan.AddToCollection(made.Folder, Only(scan).Record, "", "", "")!.Added);        // Duress; the others are in already
        Assert.Equal(0, scan.AddToCollection(made.Folder, Only(scan).Record, "", "", "")!.Added);

        Assert.StartsWith("They are 2 sessions again.", scan.Separate(Only(scan)));
        var again = PastSession.All(scan.ExportFolder).ToList();
        Assert.Equal(2, again.Count);
        Assert.Equal([1, 2], again.Select(s => s.Record.Cards).Order());
        Assert.All(again, s => Assert.Equal(0, scan.AddToCollection(s.Folder, s.Record, "", "", "")!.Added));

        made = scan.Combine(again).Made!;
        Assert.Null(await scan.GoOnAsync(made));                           // more cards can join, and stay when it's taken apart
        await Send(scan, Scanned(scan, "Brainstorm"));
        Finish(scan);
        var changed = SessionCards.Load(made.Folder)!;                     // a card's picture was made again in here
        changed[0].Photo = Path.Combine("Crops", "new_straightened.jpg");
        Directory.CreateDirectory(Path.Combine(made.Folder, "Crops"));
        File.WriteAllText(Path.Combine(made.Folder, changed[0].Photo), "new");
        SessionCards.Save(made.Folder, changed);
        var home = Path.Combine(scan.ExportFolder, changed[0].FromSession);
        Assert.Contains("1 card scanned", scan.Separate(Only(scan)));
        Assert.Equal("new", File.ReadAllText(Path.Combine(home, SessionCards.Load(home)!.Single(c => c.Photo.EndsWith("new_straightened.jpg")).Photo)));
        Assert.Equal(3, PastSession.All(scan.ExportFolder).Count());
        made = scan.Combine([.. PastSession.All(scan.ExportFolder)]).Made!;
        made.Delete(scan);
        Assert.Empty(PastSession.All(scan.ExportFolder));
    }

    [AvaloniaFact]
    public async Task Pictures_of_an_older_session_are_found_by_their_order()
    {
        var scan = await PhoneSession("Opt", "Shock");
        Finish(scan);
        var s = Only(scan);
        var crops = Directory.CreateDirectory(Path.Combine(s.Folder, "Crops")).FullName;
        var photos = Directory.CreateDirectory(Path.Combine(scan.AppPaths.PhonePhotosDir, "2026-12-31")).FullName;
        File.WriteAllLines(Path.Combine(crops, "crops.csv"), ["time,photo,outline_method", "t,2026-12-31 / a.jpg,x", "t,2026-12-31 / desk.jpg,x", "t,\"2026-12-31 / b.jpg\",x"]);
        foreach (var n in "a b desk".Split(' ')) File.WriteAllText(Path.Combine(crops, $"2026-12-31_{n}.jpg"), n);
        foreach (var n in "a b".Split(' ')) File.WriteAllText(Path.Combine(photos, n + ".jpg"), n);
        var cards = SessionCards.Load(s.Folder)!;
        foreach (var c in cards) c.Photo = c.File = "";
        Assert.Equal(["2026-12-31_a.jpg", "2026-12-31_b.jpg"], scan.PhotosOf(s.Folder, cards).Select(p => Path.GetFileName(p.Crop)));
        Assert.All(scan.PhotosOf(s.Folder, [cards[0]]), p => Assert.Null(p.Crop));                      // doesn't add up: no guessing
    }

    [AvaloniaFact]
    public async Task Half_a_card_then_the_whole_card_is_one_card()
    {
        var scan = await PhoneSession("Opt");
        scan.SamePhoto = (_, _) => true;
        Assert.True((await Send(scan, Scanned(scan, "Shock", pinned: false, number: "9"))).GetProperty("ok").GetBoolean());
        var whole = await Send(scan, Scanned(scan, "Shock"));
        Assert.True(whole.GetProperty("held").GetBoolean());               // the phone offers "another copy"
        Assert.Equal(2, scan.Results.Count);
        Assert.Equal(("Shock-1", true), (scan.Results[0].ShownCard!.Id, scan.Results[0].IsPinned));       // the clear picture counts
        Assert.True((await Send(scan, Scanned(scan, "Shock", pinned: false, number: "7"))).GetProperty("held").GetBoolean());
        Assert.Equal("Shock-1", scan.Results[0].ShownCard!.Id);
        Assert.True((await Send(scan, Scanned(scan, "Shock", number: "3"))).GetProperty("ok").GetBoolean());                // another printing, read for sure
        Assert.True((await Send(scan, Scanned(scan, "Shock", pinned: false, number: "5"), "same=add&finish=nonfoil")).GetProperty("ok").GetBoolean());
        await Send(scan, Scanned(scan, "Forest", number: "1", type: "Basic Land — Forest"));
        Assert.True((await Send(scan, Scanned(scan, "Forest", pinned: false, number: "2", type: "Basic Land — Forest"))).GetProperty("ok").GetBoolean());
        Assert.Equal(6, scan.Results.Count);
        scan.FlushSessionCards();
        Assert.Equal(6, SessionCards.Load(Only(scan).Folder)!.Count);
    }

    [AvaloniaFact]
    public async Task Different_printings_are_different_cards()
    {
        var scan = await PhoneSession("Opt");
        scan.SamePhoto = (a, b) => a.SequenceEqual(b);
        async Task<bool> Taken(ResultItemViewModel i) => (await Send(scan, i)).GetProperty("ok").GetBoolean();
        async Task<string> Twins()
        {
            for (int i = 0; i < 20; i++) { scan.ApplyFilter(); Dispatcher.UIThread.RunJobs(); await Task.Delay(5); }
            return string.Join(" ", scan.Results.Reverse().Where(x => x.TwinText.Length > 0).Select(x => x.ShownCard!.Id));
        }
        // both read for sure: two cards, whatever the pictures say
        Assert.True(await Taken(Scanned(scan, "Shock", number: "1", photo: "a")));
        Assert.True(await Taken(Scanned(scan, "Shock", number: "2", photo: "a")));
        Assert.Equal("", await Twins());
        // one isn't sure, and the pictures differ: both stay, and neither takes the other's place
        Assert.True(await Taken(Scanned(scan, "Duress", pinned: false, number: "1", photo: "a")));
        Assert.True(await Taken(Scanned(scan, "Duress", number: "2", photo: "b")));
        Assert.Equal("", await Twins());
        Assert.Equal(5, scan.Results.Count);
        // the same picture, read as another printing: the phone asks, and "another copy" is no double
        var again = Scanned(scan, "Duress", pinned: false, number: "3", photo: "b");
        Assert.False(await Taken(again));
        await Send(scan, again, "same=add&finish=nonfoil");
        Assert.Equal("", await Twins());
        scan.Results[0].Copy = false;                                   // not asked for: a double, until both are picked by hand
        Assert.Equal("Duress-2 Duress-3", await Twins());
        foreach (var x in scan.Results.Take(2)) x.MarkTopCorrectCommand.Execute(null);
        Assert.Equal("", await Twins());
        // so are a regular card and its promo pack version with the same number: the stamp was looked for
        Assert.True(await Taken(Scanned(scan, "Ponder", number: "7", photo: "c")));
        Assert.True(await Taken(Scanned(scan, "Ponder", number: "7p", photo: "c")));
        Assert.Equal("", await Twins());
    }

    [AvaloniaFact]
    public async Task A_copy_asked_for_on_the_phone_is_no_double()
    {
        var first = await PhoneSession("Opt");
        Assert.True((await Send(first, Scanned(first, "Opt"))).GetProperty("held").GetBoolean());
        await Send(first, Scanned(first, "Opt"), "same=add&finish=nonfoil");
        await Send(first, Scanned(first, "Opt"), "same=add&finish=foil");
        Assert.False(first.HasTwice);
        Finish(first);
        var s = Only(first);
        Assert.Equal([false, true, true], SessionCards.Load(s.Folder)!.Select(c => c.Copy));

        var scan = NewScan(first.AppPaths.Root);                           // kept with the session
        Assert.Null(await scan.ReopenAsync(s));
        Assert.False(scan.HasTwice);
        scan.FinishSessionCommand.Execute(null);

        // from before it was kept: the same printing and finish can only be there because it was asked for
        var cards = SessionCards.Load(s.Folder)!;
        foreach (var c in cards) c.Copy = null;
        SessionCards.Save(s.Folder, cards);
        scan = NewScan(first.AppPaths.Root);
        Assert.Null(await scan.ReopenAsync(s));
        Assert.Equal("👯 Twice in a row (2)", scan.TwiceLabel);             // only the foil after the nonfoil isn't known
        scan.FinishSessionCommand.Execute(null);

        cards = SessionCards.Load(s.Folder)!;
        foreach (var c in cards) c.Copy = null;
        cards[1].Verdict = "picked";                                       // it was read as something else, so it was never held
        SessionCards.FindCopies(cards);
        Assert.All(cards, c => Assert.Null(c.Copy));
    }

    [AvaloniaFact]
    public async Task A_big_session_shows_100_cards_at_a_time_and_everything_else_covers_all()
    {
        var first = await PhoneSession("Opt");
        Finish(first);
        var s = Only(first);
        SessionCards.Save(s.Folder, [.. Enumerable.Range(1, 250).Select(i => new SessionCard { Scan = i, Card = Card($"Card {i}", i.ToString()), Finish = "nonfoil" })]);
        var scan = NewScan(first.AppPaths.Root);
        Assert.Null(await scan.ReopenAsync(s));
        scan.Filter = ReviewFilter.All;
        Assert.NotEmpty(scan.Shown);                                       // the first ones right away
        Dispatcher.UIThread.RunJobs();
        Assert.Equal((100, true, false, true), (scan.Shown.Count, scan.HasPages, scan.HasPreviousPage, scan.HasNextPage));
        Assert.Equal("Cards 1 to 100 of 250", scan.PageText);
        Assert.Equal("Card 250", scan.Shown[0].ShownCard!.Name);
        scan.NextPageCommand.Execute(null);
        scan.NextPageCommand.Execute(null);
        scan.NextPageCommand.Execute(null);                                // there's no fourth
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(("Cards 201 to 250 of 250", 50, false), (scan.PageText, scan.Shown.Count, scan.HasNextPage));
        Assert.Equal(scan.Shown.ToHashSet(), scan.Results.Where(r => r.OnPage).ToHashSet());
        scan.SearchText = "Card 249";                                      // on another page
        Assert.Equal("Card 249", Assert.Single(scan.Shown).ShownCard!.Name);
        Assert.False(scan.HasPages);
        scan.SearchText = "";
        Assert.Equal("Card 250", scan.Shown[0].ShownCard!.Name);
        scan.Filter = ReviewFilter.Good;
        scan.NextPageCommand.Execute(null);
        scan.AcceptGoodCommand.Execute(null);                              // all of them, not only the page
        Assert.Equal("✓ Done (250)", scan.DoneLabel);
        Assert.Empty(scan.Shown);
        Assert.Equal(250, scan.AddToCollection(s.Folder, s.Record, "", "", "")!.Added);
    }

    [AvaloniaFact]
    public async Task Scrolling_a_page_shows_every_card_and_builds_only_the_ones_in_sight()
    {
        var first = await PhoneSession("Opt");
        Finish(first);
        var s = Only(first);
        // cards of very different heights
        SessionCards.Save(s.Folder, [.. Enumerable.Range(1, 130).Select(i => new SessionCard { Scan = i, Card = Card(string.Join(" ", Enumerable.Repeat($"Card {i}", 1 + i % 4 * 60)), i.ToString()), Finish = "nonfoil" })]);
        var scan = NewScan(first.AppPaths.Root);
        Assert.Null(await scan.ReopenAsync(s));
        scan.Filter = ReviewFilter.All;
        var page = new IdentifyView { DataContext = scan };
        var w = new Window { Width = 1400, Height = 900, Content = page };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        var list = page.FindControl<ScrollViewer>("List")!; var cards = page.FindControl<ItemsControl>("Cards")!;
        var seen = new List<int>(); int most = 0;
        for (int step = 0; step < 2000 && list.Offset.Y < list.Extent.Height - list.Viewport.Height - 1; step++)
        {
            list.Offset = list.Offset.WithY(list.Offset.Y + 300);
            Dispatcher.UIThread.RunJobs();
            var at = cards.GetRealizedContainers().Select(cards.IndexFromContainer).Order().ToList();
            most = Math.Max(most, at.Count);
            foreach (var i in at) if (!seen.Contains(i)) seen.Add(i);
        }
        Assert.Equal(Enumerable.Range(0, 100), seen);                     // none skipped, none out of order
        Assert.InRange(most, 2, 12);
        Assert.InRange(scan.Results.Count(r => r.InView), 2, 18);
        scan.NextPageCommand.Execute(null);
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(0, list.Offset.Y);
        Assert.Contains(0, cards.GetRealizedContainers().Select(cards.IndexFromContainer));
        w.Close();
    }

    [AvaloniaFact]
    public async Task The_page_shows_it()
    {
        var scan = await PhoneSession("Opt", "Shock", "Shock");
        Finish(scan);
        Assert.Null(await scan.ReopenAsync(Only(scan)));
        scan.Filter = ReviewFilter.Twice;
        var page = new IdentifyView { DataContext = scan };
        var w = new Window { Width = 1400, Height = 900, Content = page };
        w.Show();
        Dispatcher.UIThread.RunJobs();
        var texts = Avalonia.VisualTree.VisualExtensions.GetVisualDescendants(page).OfType<Button>().Where(b => b.IsEffectivelyVisible).Select(b => b.Content as string).ToList();
        Assert.Equal(2, texts.Count(t => t == "🗑 Remove"));
        Assert.Contains("👯 Twice in a row (2)", texts);
        Assert.Contains("🕘 Past sessions", texts);
        w.Close();
    }

    [AvaloniaFact]
    public async Task Cards_without_an_answer_are_looked_at_again_when_a_saved_session_is_opened()
    {
        var first = NewScan();
        await first.HandlePhoneRequestAsync(new PhoneLink.Request("POST", "/api/session/start", new Dictionary<string, string>(), [], "phone"));
        foreach (var (name, pinned) in new[] { ("Opt", true), ("Shock", false), ("Duress", true), ("Ponder", false), ("Brainstorm", true) })
            await Send(first, Scanned(first, name, pinned), "same=add&finish=nonfoil");
        first.Results.Single(r => r.ShownCard!.Name == "Ponder").MarkTopCorrectCommand.Execute(null);
        Finish(first);
        var s = Only(first);
        var cards = SessionCards.Load(s.Folder)!;
        foreach (var c in cards)                                           // as saved by an older version
        {
            c.File = Path.Combine(s.Folder, c.Card!.Name + ".jpg");
            File.WriteAllText(c.File, "");
            (c.Looked, c.Others) = (0, []);
        }
        SessionCards.Save(s.Folder, cards);

        var scan = NewScan(first.AppPaths.Root);
        var looked = new List<string>();
        scan.LookAt = file =>
        {
            var name = Path.GetFileNameWithoutExtension(file);
            looked.Add(name);
            return Task.FromResult<ResultItemViewModel?>(Scanned(scan, name, true, name is "Shock" or "Duress" ? "7" : "1"));
        };
        Assert.Null(await scan.ReopenAsync(s));
        for (int i = 0; i < 100 && !scan.LookAgainText.StartsWith("Looked again"); i++) { Dispatcher.UIThread.RunJobs(); await Task.Delay(10); }
        Assert.Equal(["Shock", "Opt", "Duress", "Brainstorm"], looked.OrderBy(n => n != "Shock").ThenBy(n => Array.IndexOf(["Opt", "Duress", "Brainstorm"], n)));
        Assert.Equal("Shock", looked[0]);                                   // flagged ones first, answered ones not at all
        ResultItemViewModel Of(string name) => scan.Results.Single(r => r.ShownCard!.Name == name);
        Assert.Equal(("Shock-7", true), (Of("Shock").ShownCard!.Id, Of("Shock").IsPinned));
        Assert.Equal(("Duress-7", false), (Of("Duress").ShownCard!.Id, Of("Duress").IsPinned));             // it was pinned: you decide
        Assert.Equal("Duress-1", Of("Duress").Candidates[1].Card.Id);
        Assert.Contains("M10 #1", Of("Duress").FlagReason);
        Assert.True(Of("Opt").IsPinned && Of("Brainstorm").IsPinned);
        Assert.Equal(Verdict.TopCorrect, Of("Ponder").Verdict);
        scan.FinishSessionCommand.Execute(null);
        var saved = SessionCards.Load(s.Folder)!;
        Assert.Equal([1, 2, 3, 4, 5], saved.Select(c => c.Scan));
        Assert.Equal((true, true), (saved[2].Flagged, saved[2].Why.Contains("pinned as")));

        looked.Clear();                                                    // once is enough
        var later = NewScan(first.AppPaths.Root);
        later.LookAt = file => { looked.Add(file); return Task.FromResult<ResultItemViewModel?>(null); };
        Assert.Null(await later.ReopenAsync(Only(later)));
        await Task.Delay(50);
        Assert.Empty(looked);
        Assert.Contains("pinned as", later.Results.Single(r => r.ShownCard!.Name == "Duress").FlagReason);
    }

    // ---- the same card again, not asked for: shown with its photo, never dropped silently ----
    private static async Task<JsonElement> SendPhoto(IdentifyViewModel scan, ResultItemViewModel item, string file, string query)
    {
        File.WriteAllBytes(file, [1, 2, 3]);
        return JsonSerializer.SerializeToElement((await scan.AddPhoneScanAsync(item, file, new PhoneLink.Request("POST", "/api/scan", new Dictionary<string, string>(), [], "phone", query))).Item2);
    }

    [AvaloniaFact]
    public async Task A_land_left_out_is_shown_and_can_be_added()
    {
        var scan = await PhoneSession("Opt");
        string Photo(int n) => Path.Combine(scan.ExportFolder, $"p{n}.jpg");
        ResultItemViewModel Wastes() => Scanned(scan, "Wastes", type: "Basic Land");
        Assert.False(scan.HasLeftOut);
        await SendPhoto(scan, Wastes(), Photo(1), "same=hold");
        Assert.True((await SendPhoto(scan, Wastes(), Photo(2), "same=hold&finish=&condition=LP")).GetProperty("held").GetBoolean());
        var row = Assert.Single(scan.LeftOut);
        Assert.Equal(("Wastes", "M10 #1 · right after Scan 0002"), (row.Name, row.Where));
        Assert.True(File.Exists(Photo(2)));

        // another copy asked for: a new picture, so the one left out was that one
        Assert.True((await SendPhoto(scan, Wastes(), Photo(3), "same=add")).GetProperty("ok").GetBoolean());
        Assert.False(scan.HasLeftOut);
        Assert.False(File.Exists(Photo(2)));

        await SendPhoto(scan, Wastes(), Photo(4), "same=hold");
        await SendPhoto(scan, Wastes(), Photo(5), "same=hold");
        var status = JsonSerializer.SerializeToElement((await scan.HandlePhoneRequestAsync(new PhoneLink.Request("GET", "/api/status", new Dictionary<string, string>(), [], "phone"))).Item2);
        Assert.Equal((3, 2), (status.GetProperty("count").GetInt32(), status.GetProperty("leftOut").GetInt32()));
        scan.ReadLeftOut = _ => Task.FromResult(Wastes());
        scan.StopSessionCommand.Execute(null);                                 // also while reviewing
        await scan.AddLeftOutCommand.ExecuteAsync(scan.LeftOut[0]);
        Assert.Equal(4, scan.Results.Count);
        Assert.False(scan.HasTwice);
        scan.FinishSessionCommand.Execute(null);
        Assert.False(scan.HasLeftOut);

        // it's still there when the session is opened again
        Assert.Null(await scan.ReopenAsync(Only(scan)));
        Assert.Equal(4, scan.Results.Count);
        scan.DismissLeftOutCommand.Execute(Assert.Single(scan.LeftOut));
        Assert.Empty(Only(scan).Record.LeftOut);
        Assert.True(File.Exists(Photo(5)));
    }

    [AvaloniaFact]
    public async Task Different_art_of_a_land_is_another_card()
    {
        var scan = await PhoneSession();
        foreach (var n in new[] { "313", "315", "314" }) Assert.True((await Send(scan, Scanned(scan, "Plains", number: n, type: "Basic Land"), "same=hold")).GetProperty("ok").GetBoolean());
        Assert.False(scan.HasLeftOut);
    }
}
