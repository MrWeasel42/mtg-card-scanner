using System.Text.Json.Nodes;

namespace CardScanner.Core.Cloud;

/// <summary>
/// Saves where this PC is on the home network to the account (table devices, only visible to its owner), so the phone app
/// signed in to the same account finds it by itself, also after the router gave the PC another address.
/// </summary>
public sealed class DeviceShare(CloudAccount account, string name)
{
    private static readonly TimeSpan Again = TimeSpan.FromHours(12);
    private readonly SemaphoreSlim _one = new(1, 1);
    private (string User, string Address, DateTime At) _saved;

    /// <summary>The address(es), best first, separated by commas; "" when the phone link is off. Only asks the cloud when something changed.</summary>
    public async Task SaveAsync(string address, CancellationToken ct = default)
    {
        await _one.WaitAsync(ct);
        try
        {
            if (account.Login?.UserId is not { } user) return;
            if (_saved.User == user && _saved.Address == address && DateTime.UtcNow - _saved.At < Again) return;
            await account.CallAsync(HttpMethod.Post, "devices?on_conflict=id", new JsonArray(new JsonObject
            {
                ["id"] = CloudSync.StableId($"{user}:pc:{name.ToLowerInvariant()}"), ["user_id"] = user, ["kind"] = "pc", ["name"] = name,
                ["address"] = address, ["last_sync"] = DateTime.UtcNow.ToString("O"), ["deleted"] = false,
            }), "resolution=merge-duplicates,return=minimal", ct);
            _saved = (user, address, DateTime.UtcNow);
        }
        finally { _one.Release(); }
    }
}
