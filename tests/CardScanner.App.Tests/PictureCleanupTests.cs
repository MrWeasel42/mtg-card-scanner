using System.Text.Json;
using CardScanner.App.ViewModels;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>Pictures go after 30 days; nothing else does, and a session that isn't finished keeps its pictures.</summary>
public class PictureCleanupTests
{
    private static readonly DateTime Now = new(2027, 3, 1, 12, 0, 0);
    private readonly AppPaths _paths = new(Path.Combine(Path.GetTempPath(), "mtgscan-ui-test-" + Guid.NewGuid().ToString("N")));

    private string Put(string path, int daysAgo)
    {
        var file = Path.Combine(_paths.Root, path);
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllText(file, "x");
        File.SetLastWriteTime(file, Now.AddDays(-daysAgo));
        return file;
    }

    /// <summary>A session of one card: its crop, its photo, and the files around them.</summary>
    private (string Dir, string Crop, string Photo) Session(string name, int scanned, int? ended, bool saysPhoto = true, params string[] combined)
    {
        var dir = Path.Combine(_paths.SessionsDir, name);
        var crop = Put($"Sessions/{name}/Crops/{name}.jpg", scanned);
        var photo = Put($"Phone photos/day/{name}.jpg", scanned);
        Put($"Sessions/{name}/Crops/crops.csv", scanned);
        Put($"Sessions/{name}/list.csv", scanned);
        SessionCards.Save(dir, [new SessionCard { Scan = 1, Photo = $"Crops/{name}.jpg", File = saysPhoto ? photo : "" }]);
        File.SetLastWriteTime(Path.Combine(dir, SessionCards.FileName), Now.AddDays(-scanned));
        Put($"Sessions/{name}/session.json", scanned);
        File.WriteAllText(Path.Combine(dir, "session.json"), JsonSerializer.Serialize(new SessionRecord
        {
            Name = name, Started = Now.AddDays(-scanned), Ended = ended is { } e ? Now.AddDays(-e) : null, CombinedFrom = [.. combined],
        }));
        File.SetLastWriteTime(Path.Combine(dir, "session.json"), Now.AddDays(-scanned));
        return (dir, crop, photo);
    }

    private (int Files, long Bytes) Clean(Func<string, bool>? open = null) => PictureCleanup.Run(_paths, open ?? (_ => false), Now);

    [Fact]
    public void Old_pictures_go_and_everything_else_stays()
    {
        string[] gone = [Put("cache/thumbs/a_large.jpg", 31), Put("Logs/Crops/2027-01-01/a.jpg", 40), Put("Phone photos/2027-01-01/No card found/p.jpg", 40), Put("Phone photos/Machine/2027-01-01/m.jpg", 40)];
        string[] stay = [Put("cache/thumbs/b_large.jpg", 29), Put("Logs/Crops/2027-02-20/b.jpg", 9), Put("Phone photos/2027-02-20/q.jpg", 9), Put("cache/setbadges.json", 400),
            Put("Logs/identify_results_v7.csv", 400), Put("Logs/Crops/2027-01-01/crops.csv", 40), Put("inventory.sqlite", 400), Put("settings.json", 400), Put("catalog/x.jpg", 400), Put("Exports/e.csv", 400)];
        Assert.Equal(4, Clean().Files);
        Assert.All(gone, f => Assert.False(File.Exists(f), f));
        Assert.All(stay, f => Assert.True(File.Exists(f), f));
        Assert.False(Directory.Exists(Path.Combine(_paths.PhonePhotosDir, "2027-01-01")));             // and no empty folders are left
        Assert.Equal((0, 0L), Clean());
    }

    [Fact]
    public void A_finished_session_loses_its_pictures_30_days_after_it_was_finished()
    {
        var old = Session("old", 50, 45);
        var late = Session("late", 50, 10);
        Clean();
        Assert.False(File.Exists(old.Crop));
        Assert.False(File.Exists(old.Photo));
        foreach (var f in new[] { "session.json", SessionCards.FileName, "list.csv", "Crops/crops.csv" }) Assert.True(File.Exists(Path.Combine(old.Dir, f)), f);
        Assert.Single(SessionCards.Load(old.Dir)!);
        Assert.True(File.Exists(late.Crop));
        Assert.True(File.Exists(late.Photo));
    }

    [Fact]
    public void A_session_that_is_not_finished_or_open_keeps_its_pictures()
    {
        var waiting = Session("waiting", 300, null);
        var open = Session("open", 300, 200);
        var older = Session("older", 300, null, saysPhoto: false);                                       // doesn't say which photo is whose
        var broken = Session("broken", 300, 200);
        File.WriteAllText(Path.Combine(broken.Dir, "session.json"), "{ not json");
        var other = Put("Phone photos/day/other.jpg", 200);
        Clean(d => d == open.Dir);
        foreach (var s in new[] { waiting, open, older, broken }) { Assert.True(File.Exists(s.Crop), s.Crop); Assert.True(File.Exists(s.Photo), s.Photo); }
        Assert.False(File.Exists(other));
    }

    [Fact]
    public void What_a_combined_session_is_made_of_stays_as_long_as_it_does()
    {
        var a = Session("a", 90, 80); var b = Session("b", 90, 80);
        Session("both", 90, null, true, "a", "b");
        Clean();
        Assert.True(File.Exists(a.Crop) && File.Exists(b.Photo));
        Session("both", 90, 60, true, "a", "b");
        Clean();
        Assert.False(File.Exists(a.Crop) || File.Exists(b.Photo));
    }

    [Fact]
    public void Copies_of_the_machines_sessions_keep_their_lists()
    {
        var photo = Put("Sessions/Machine/s1/photos/1.jpg", 2); var csv = Put("Sessions/Machine/s1/cards.csv", 90); var mark = Put("Sessions/Machine/s1/.backed-up", 31);
        var fresh = Put("Sessions/Machine/s2/photos/1.jpg", 90); Put("Sessions/Machine/s2/.backed-up", 3);
        Clean();
        Assert.False(File.Exists(photo));
        Assert.True(File.Exists(csv) && File.Exists(mark) && File.Exists(fresh));                       // the mark keeps it from being copied again
    }
}
