using System.Text.Json;
using CardScanner.App.ViewModels;
using CardScanner.Core;
using CardScanner.Core.Collection;

namespace CardScanner.App;

/// <summary>
/// Deletes pictures after 30 days, so the data folder doesn't grow forever (Eric, Jan 1 2027): photos the phone and the machine sent, the
/// pictures of the cards cut out of them, and card pictures from Scryfall nobody has looked at since (they are downloaded again when needed).
/// Only pictures. Sessions keep their cards, answers and lists; the collection has nothing to do with these files.
/// The pictures of a session stay until it has been finished for 30 days: an unfinished one still needs them, however old it is.
/// </summary>
public static class PictureCleanup
{
    public const int Days = 30;

    public static (int Files, long Bytes) Run(AppPaths paths, Func<string, bool> isOpen, DateTime now)
    {
        var cutoff = now.AddDays(-Days);
        var keep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);     // photos a session still needs
        var spans = new List<(DateTime From, DateTime To)>();                 // ... and when it can't say which: all from while it was scanned
        var sessions = Directory.Exists(paths.SessionsDir) ? Directory.GetDirectories(paths.SessionsDir) : [];
        var done = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        var inside = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var dir in sessions)
        {
            var record = ReadRecord(dir);
            inside[dir] = record?.CombinedFrom ?? [];
            done[dir] = record?.Ended is { } ended && ended < cutoff && !isOpen(dir);
            if (done[dir] || Path.GetFileName(dir) == "Machine") continue;
            keep.UnionWith((record?.LeftOut ?? []).Select(c => c.File));
            if (Photos(dir) is { } photos) keep.UnionWith(photos);
            else if (record is { Started: var since } && since != default)
                spans.Add((since.Date, Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Select(File.GetLastWriteTime).DefaultIfEmpty(since).Max().AddDays(1)));
        }
        // what a combined session is made of stays as long as it does
        void KeepInside(string dir, int deep)
        {
            foreach (var part in inside.GetValueOrDefault(dir, []).Select(n => Path.Combine(paths.SessionsDir, n)))
                if (done.ContainsKey(part) && deep < 20) { done[part] = false; if (Photos(part) is { } p) keep.UnionWith(p); KeepInside(part, deep + 1); }
        }
        foreach (var dir in sessions.Where(d => !done[d]).ToList()) KeepInside(dir, 0);

        int files = 0; long bytes = 0;
        void Sweep(string root, Func<FileInfo, bool> old)
        {
            if (!Directory.Exists(root)) return;
            var all = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint };
            foreach (var f in new DirectoryInfo(root).EnumerateFiles("*", all).ToList())
            {
                if (f.Extension.ToLowerInvariant() is not (".jpg" or ".jpeg" or ".png" or ".tmp")) continue;
                try
                {
                    if (!old(f)) continue;
                    long size = f.Length;
                    f.Delete();
                    files++; bytes += size;
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }      // in use: next time
            }
            foreach (var d in Directory.EnumerateDirectories(root, "*", all).OrderByDescending(d => d.Length).ToList())
                try { if (!Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d); }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
        bool Old(FileInfo f) => f.LastWriteTime < cutoff;

        Sweep(paths.ThumbnailDir, Old);                                       // ThumbnailCache renews the date when one is shown
        Sweep(paths.LooseCropsDir, Old);
        Sweep(paths.PhonePhotosDir, f => Old(f) && !keep.Contains(f.FullName) && !spans.Any(s => f.LastWriteTime >= s.From && f.LastWriteTime <= s.To));
        foreach (var dir in sessions)
            if (done[dir]) Sweep(Path.Combine(dir, "Crops"), Old);
        // The machine's own sessions are only copied here once they are finished
        var machine = Path.Combine(paths.SessionsDir, "Machine");
        if (Directory.Exists(machine))
            foreach (var dir in Directory.GetDirectories(machine))
                if (File.Exists(Path.Combine(dir, ".backed-up")) && File.GetLastWriteTime(Path.Combine(dir, ".backed-up")) < cutoff)
                    Sweep(dir, _ => true);
        return (files, bytes);
    }

    private static SessionRecord? ReadRecord(string dir)
    {
        try { return JsonSerializer.Deserialize<SessionRecord>(File.ReadAllText(Path.Combine(dir, "session.json"))); }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { return null; }      // can't tell: it isn't finished
    }

    /// <summary>The photos a session's cards came from; null when it doesn't say (sessions from before v0.15.3).</summary>
    private static List<string>? Photos(string dir)
    {
        try
        {
            var cards = SessionCards.Load(dir);
            if (cards is null || cards.Any(c => c.File is not { Length: > 0 })) return null;
            return [.. cards.Select(c => Path.GetFullPath(c.File))];
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return null; }
    }
}
