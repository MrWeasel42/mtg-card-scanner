using System.Text.Json;
using System.Text.Json.Nodes;
using CardScanner.Core.Collection;

namespace CardScanner.App.ViewModels;

/// <summary>A session kept on this PC (Sessions\&lt;date name&gt;), as the Home and History pages show it.</summary>
public sealed partial class PastSession(SessionRecord record, string folder) : CommunityToolkit.Mvvm.ComponentModel.ObservableObject
{
    public SessionRecord Record { get; } = record;
    public string Folder { get; } = folder;
    /// <summary>Ticked in Session history, to combine it with others.</summary>
    [CommunityToolkit.Mvvm.ComponentModel.ObservableProperty] private bool _isPicked;
    public bool IsCombined => Record.CombinedFrom.Count > 0;
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true };

    public string Name => Record.Name;
    public string Mode => Record.Catalog ? "Catalog" : "Sort";
    public bool Finished => Record.Ended is not null;
    public string StateText => Finished ? "" : "not finished";
    public string When => Record.Started == default ? "" : Record.Started.ToString("ddd MMM d, yyyy, h:mm tt");
    public string Summary => $"{Record.Cards} cards · {Record.Flagged} flagged · {Mode}";

    /// <summary>Every session on this PC, newest first. A folder that can't be read is skipped (and logged).</summary>
    public static IEnumerable<PastSession> All(string root)
    {
        if (!Directory.Exists(root)) yield break;
        var all = Directory.GetDirectories(root).OrderByDescending(d => d).Select(Read).OfType<PastSession>().ToList();
        var inside = all.SelectMany(s => s.Record.CombinedFrom).ToHashSet();
        foreach (var s in all.Where(s => !inside.Contains(Path.GetFileName(s.Folder)))) yield return s;
    }

    internal void Save() => File.WriteAllText(Path.Combine(Folder, "session.json"), JsonSerializer.Serialize(Record, Indented));

    internal static PastSession? Read(string dir)
    {
        var json = Path.Combine(dir, "session.json");
        if (!File.Exists(json)) return null;
        try { return JsonSerializer.Deserialize<SessionRecord>(File.ReadAllText(json)) is { } r ? new PastSession(r, dir) : null; }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { Log.Error($"Read session {dir}", ex); return null; }
    }

    /// <summary>Was a card from any of these sets scanned? (False for sessions from before cards were kept.)</summary>
    public bool HasSet(IReadOnlyCollection<string> codes)
    {
        try { return SessionCards.Load(Folder)?.Any(c => c.Card is { } k && codes.Contains(k.SetCode, StringComparer.OrdinalIgnoreCase)) == true; }
        catch (Exception ex) when (ex is IOException or JsonException) { Log.Error($"Read session cards {Folder}", ex); return false; }
    }

    /// <summary>Renames it. Returns what to tell the user.</summary>
    public string Rename(string to, IdentifyViewModel scan)
    {
        var name = to.Trim();
        if (name.Length == 0 || name == Name) return "";
        try
        {
            if (scan.IsOpenSession(Folder)) scan.RenameOpenSession(name);
            else
            {
                var json = Path.Combine(Folder, "session.json");
                var node = JsonNode.Parse(File.ReadAllText(json))!.AsObject();
                node["Name"] = name;
                File.WriteAllText(json, node.ToJsonString(Indented));
            }
            return $"Renamed to “{name}”. (Its folder and CSV file names stay as they were.)";
        }
        catch (Exception ex) { Log.Error("Rename session", ex); return "Couldn't rename it: " + ex.Message; }
    }

    private static IEnumerable<string> Inside(string folder)
    {
        foreach (var name in Read(folder)?.Record.CombinedFrom ?? [])
        {
            var dir = Path.Combine(Path.GetDirectoryName(folder)!, name);
            if (!Directory.Exists(dir)) continue;
            foreach (var deeper in Inside(dir)) yield return deeper;
            yield return dir;
        }
    }

    /// <summary>Moves its folder to the Recycle Bin. Returns what to tell the user.</summary>
    public string Delete(IdentifyViewModel scan)
    {
        if (scan.IsOpenSession(Folder)) return "That session is open: finish it first.";
        try
        {
            // a combined one goes with the sessions inside it, last, so they never show up again on their own
            foreach (var dir in Inside(Folder).Append(Folder))
                if (OperatingSystem.IsWindows())
                    Microsoft.VisualBasic.FileIO.FileSystem.DeleteDirectory(dir, Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs,
                        Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                else Directory.Delete(dir, recursive: true);
            return $"“{Name}” moved to the Recycle Bin.";
        }
        catch (Exception ex) { Log.Error("Delete session", ex); return "Couldn't delete it: " + ex.Message; }
    }
}
