using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;

namespace CardScanner.Core.Cloud;

public sealed record FriendSent(int Cards, int Lines, int Skipped, IReadOnlyList<string> NewBinders);

/// <summary>Scan for a friend: uploads one session's cards to the friend's own library (the C# side of
/// machine/sorter/guest.py). Sending the same session twice updates the same lines instead of adding copies.</summary>
public static class FriendSend
{
    /// <summary>The friend's binders and boxes, for "where each bin's cards go".</summary>
    public static async Task<List<CloudFolder>> FoldersAsync(CloudAccount friend, CancellationToken ct = default) =>
        [.. (await AllAsync(friend, "folders?select=id,name,kind&deleted=is.false&order=id.asc", ct))
            .Select(f => new CloudFolder((string)f["id"]!, (string?)f["name"] ?? "", (string?)f["kind"] ?? "box", false))
            .Where(f => f.HoldsCards).OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase)];

    private static async Task<List<JsonObject>> AllAsync(CloudAccount friend, string path, CancellationToken ct)
    {
        const int page = 1000;
        var all = new List<JsonObject>();
        while (true)
        {
            var rows = (await friend.CallAsync(HttpMethod.Get, $"{path}&offset={all.Count}&limit={page}", ct: ct) as JsonArray ?? []).OfType<JsonObject>().ToList();
            all.AddRange(rows);
            if (rows.Count < page) return all;
        }
    }

    public static async Task<FriendSent> SendAsync(CloudAccount friend, string sessionId, IReadOnlyList<SessionCard> cards, BinSetup bins, CancellationToken ct = default)
    {
        var user = friend.Login?.UserId ?? throw new CloudException(401, "Your friend has to sign in again to send more.");
        var usable = cards.Where(c => c.Card is not null && !c.LeftOut && !c.Proxy).ToList();
        var rows = usable.Where(c => !c.WaitsForReview)
            .GroupBy(c => (c.Card!.Id, c.Finish, c.Condition, c.Altered, c.Misprint, Binder: bins.TargetOf(c.Bin)?.Name ?? "",
                           Signed: c.Signed ? "signed " + c.SignedBy.Trim() : ""))
            .OrderBy(g => g.First().Card!.Name, StringComparer.Ordinal).ThenBy(g => g.Key.ToString(), StringComparer.Ordinal).ToList();
        var folders = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in await FoldersAsync(friend, ct)) folders.TryAdd(f.Name.Trim(), f.Id);
        var made = new List<string>();
        var newFolders = new JsonArray();
        foreach (var name in rows.Select(r => r.Key.Binder).Where(n => n.Length > 0 && !folders.ContainsKey(n)).Distinct(StringComparer.OrdinalIgnoreCase).ToList())
        {
            var id = CloudSync.BoxId(user, name);
            folders[name] = id;
            made.Add(name);
            newFolders.Add(new JsonObject { ["id"] = id, ["user_id"] = user, ["name"] = name, ["kind"] = bins.BinTargets.Values.First(t => t.Name.Equals(name, StringComparison.OrdinalIgnoreCase)).Kind, ["deleted"] = false });
        }
        if (newFolders.Count > 0) await friend.CallAsync(HttpMethod.Post, "folders?on_conflict=id", newFolders, "resolution=merge-duplicates,return=minimal", ct);
        foreach (var part in rows.Chunk(500))
            await friend.CallAsync(HttpMethod.Post, "items?on_conflict=id", new JsonArray([.. part.Select(g =>
            {
                var c = g.First().Card!;
                return (JsonNode)new JsonObject
                {
                    ["id"] = LineId($"{user}:friend:{sessionId}:{g.Key}"), ["user_id"] = user, ["card_id"] = c.Id, ["name"] = c.Name,
                    ["set_code"] = c.SetCode.ToUpperInvariant(), ["set_name"] = c.SetName, ["number"] = c.CollectorNumber, ["rarity"] = c.Rarity,
                    ["type_line"] = c.TypeLine, ["mana_value"] = c.ManaValue, ["colors"] = c.Colors, ["finish"] = g.Key.Finish, ["condition"] = g.Key.Condition,
                    ["lang"] = c.Lang, ["qty"] = g.Count(), ["price"] = g.First().Price, ["tags"] = new JsonArray(), ["note"] = "", ["location"] = g.Key.Binder,
                    ["folder_id"] = g.Key.Binder.Length > 0 ? folders[g.Key.Binder] : null, ["altered"] = g.Key.Altered, ["misprint"] = g.Key.Misprint,
                    ["signed"] = g.First().Signed, ["signed_by"] = g.First().Signed ? g.First().SignedBy.Trim() : "",
                    ["source"] = "windows", ["source_ref"] = "friend:" + sessionId, ["deleted"] = false,
                };
            })]), "resolution=merge-duplicates,return=minimal", ct);
        // sent before, and an answer changed since: the line it used to be goes
        var now = rows.Select(g => LineId($"{user}:friend:{sessionId}:{g.Key}")).ToHashSet();
        var stale = (await AllAsync(friend, $"items?select=id&source_ref=eq.friend:{Uri.EscapeDataString(sessionId)}&deleted=is.false&order=id.asc", ct))
            .Select(r => (string)r["id"]!).Where(id => !now.Contains(id)).ToList();
        foreach (var part in stale.Chunk(200))
            await friend.CallAsync(HttpMethod.Patch, $"items?id=in.({string.Join(",", part)})", new JsonObject { ["deleted"] = true }, "return=minimal", ct);
        return new FriendSent(rows.Sum(g => g.Count()), rows.Count, usable.Count(c => c.WaitsForReview), made);
    }

    private static string LineId(string text) => new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(text))[..16]).ToString();
}
