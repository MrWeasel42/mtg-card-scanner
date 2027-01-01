using System.Text.Json;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;

namespace CardScanner.App.ViewModels;

/// <summary>Several saved sessions as one: checked in one list and added to the collection together. The combined session gets
/// its own folder; the ones it was made of stay in theirs, out of the lists, and can be taken apart again.</summary>
public partial class IdentifyViewModel
{
    /// <summary>Combines them. Returns the new session, or why it can't be done.</summary>
    internal (PastSession? Made, string Said) Combine(IReadOnlyList<PastSession> picked)
    {
        var from = picked.DistinctBy(s => Path.GetFullPath(s.Folder)).OrderBy(s => s.Record.Started).ToList();
        if (from.Count < 2) return (null, "Pick at least two sessions.");
        if (from.FirstOrDefault(s => s.Record.Friend is not null) is { } f) return (null, $"“{f.Name}” was scanned for a friend, so it stays on its own.");
        if (from.FirstOrDefault(s => !s.Record.Catalog) is { } sort) return (null, $"“{sort.Name}” is a Sort session. Only Catalog sessions go in the collection, so only those can be combined.");
        if (SessionActive && !_reopened) return (null, "A session is open: finish it on the Scan page first.");
        if (SessionActive) Finish(showFolder: false);
        FlushSessionCards();
        string? made = null;
        try
        {
            var bins = from.All(s => JsonSerializer.Serialize(s.Record.Bins) == JsonSerializer.Serialize(from[0].Record.Bins)) ? from[0].Record.Bins : null;
            var all = new List<SessionCard>();
            foreach (var s in from)
            {
                if (SessionCards.Load(s.Folder) is not { } cards) return (null, $"“{s.Name}” is from before the app kept each card, so it can't be combined.");
                var photos = PhotosOf(s.Folder, cards);
                foreach (var (c, (crop, photo)) in cards.Zip(photos))
                {
                    (c.FromSession, c.FromScan, c.Photo, c.File) = (Path.GetFileName(s.Folder), c.Scan, crop ?? "", photo ?? "");
                    if (bins is null) (c.Bin, c.DeckBin, c.DeckLine) = (0, 0, -1);
                    all.Add(c);
                }
            }
            if (all.Count == 0) return (null, "These sessions have no cards.");
            // each keeps its scan number, unless two cards have the same one
            if (all.DistinctBy(c => c.Scan).Count() < all.Count) for (int i = 0; i < all.Count; i++) all[i].Scan = i + 1;

            var days = from.Select(s => s.Record.Started.Date).Distinct().ToList();
            var name = $"{from.Count} sessions, {days[0]:MMM d}" + (days.Count > 1 ? $" to {days[^1]:MMM d}" : "");
            var locks = from.Select(s => string.Join(",", s.Record.SetLock.Order())).Distinct().Count() == 1 ? from[0].Record.SetLock : [];
            var record = new SessionRecord
            {
                Id = DateTime.Now.ToString("yyyyMMdd_HHmmss_fff"), Name = name, Catalog = true, Started = from[0].Record.Started, Ended = DateTime.Now,
                Bins = bins ?? new BinSetup { ScanOnly = true }, Phone = bins is null || from.All(s => s.Record.Phone), SetLock = [.. locks],
                Cards = all.Count, Flagged = all.Count(c => c.Flagged), NoCardPhotos = from.Sum(s => s.Record.NoCardPhotos),
                LeftOut = [.. from.SelectMany(s => s.Record.LeftOut)],
                CombinedFrom = [.. from.Select(s => Path.GetFileName(s.Folder))],
            };
            var folder = Path.Combine(ExportRoot, $"{DateTime.Now:yyyy-MM-dd HHmm} {name}");
            for (int n = 2; Directory.Exists(folder); n++) folder = Path.Combine(ExportRoot, $"{DateTime.Now:yyyy-MM-dd HHmm} {name} ({n})");
            Directory.CreateDirectory(made = folder);
            SessionCards.Save(folder, all);
            var whole = new PastSession(record, folder);
            whole.Save();                                              // from here on the others are out of the lists
            return (whole, "");
        }
        catch (Exception ex)
        {
            Log.Error("Combine sessions", ex);
            try { if (made is not null) Directory.Delete(made, recursive: true); } catch { }
            return (null, "Couldn't combine them: " + ex.Message);
        }
    }

    /// <summary>Takes a combined session apart: each card goes back to its own session with what was changed since (answers,
    /// removed, in the collection). Cards scanned later stay behind in this one. Returns what to tell the user.</summary>
    internal string Separate(PastSession s)
    {
        if (IsOpenSession(s.Folder)) return "That session is open: finish it first.";
        try
        {
            FlushSessionCards();
            var now = SessionCards.Load(s.Folder) ?? [];
            var parts = s.Record.CombinedFrom.Select(n => Path.Combine(ExportRoot, n)).Where(Directory.Exists).ToList();
            var theirs = new HashSet<string>();
            foreach (var folder in parts)
            {
                if (PastSession.Read(folder) is not { } part || SessionCards.Load(folder) is not { } was) return $"Couldn't read “{Path.GetFileName(folder)}”, so nothing was changed.";
                var old = was.ToDictionary(c => c.Scan);
                var cards = new List<SessionCard>();
                foreach (var c in SessionCards.Load(s.Folder)!.Where(c => c.FromSession == Path.GetFileName(folder)))
                {
                    if (!old.TryGetValue(c.FromScan, out var o)) continue;
                    (c.Scan, c.Bin, c.DeckBin, c.DeckLine, c.FromSession, c.FromScan) = (o.Scan, o.Bin, o.DeckBin, o.DeckLine, o.FromSession, o.FromScan);
                    // a picture made since then (looked at again, straightened) moves along
                    if (c.Photo.Length > 0 && !Path.IsPathRooted(c.Photo) && Path.Combine(s.Folder, c.Photo) is var from && File.Exists(from))
                    {
                        var to = Path.Combine(folder, c.Photo);
                        Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                        File.Copy(from, to, overwrite: true);
                    }
                    cards.Add(c);
                }
                SessionCards.Save(folder, cards);
                part.Record.Cards = cards.Count;
                part.Record.Flagged = cards.Count(c => c.Flagged);
                theirs.UnionWith(part.Record.LeftOut.Select(c => c.File));
                part.Record.LeftOut.RemoveAll(c => s.Record.LeftOut.All(x => x.File != c.File));          // added or dismissed since
                part.Save();
            }
            var names = parts.Select(p => Path.GetFileName(p)!).ToHashSet();
            var later = now.Where(c => !names.Contains(c.FromSession)).ToList();
            if (later.Count == 0) Directory.Delete(s.Folder, recursive: true);
            else
            {
                SessionCards.Save(s.Folder, later);
                s.Record.CombinedFrom = [];
                s.Record.LeftOut.RemoveAll(c => theirs.Contains(c.File));
                s.Record.Cards = later.Count;
                s.Record.Flagged = later.Count(c => c.Flagged);
                s.Save();
            }
            if (IsLive(s.Folder)) { LeaveList(); _sessionItems.Clear(); ApplyFilter(); }
            return $"They are {parts.Count} sessions again." + (later.Count == 0 ? "" : $" The {later.Count} card{(later.Count == 1 ? "" : "s")} scanned after that stay in “{s.Name}”.");
        }
        catch (Exception ex) { Log.Error("Separate sessions", ex); return "Couldn't take it apart: " + ex.Message; }
    }
}
