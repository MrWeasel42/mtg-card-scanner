using System.Text.Json;
using System.Text.Json.Nodes;
using CardScanner.Core.Cloud;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>Whose cards a session scans, when they aren't yours. The sign-in is a token locked to this Windows user
/// (see <see cref="Secret"/>), never the password, and it is gone once everything is sent.</summary>
public sealed class FriendRecord
{
    public string Email { get; set; } = "";
    public string UserId { get; set; } = "";
    public string TokenLocked { get; set; } = "";
    public DateTime? SentAt { get; set; }
    public int Sent { get; set; }
}

/// <summary>Scan for a friend: they sign in on the start panel, and History sends the session's cards to their account.</summary>
public partial class IdentifyViewModel
{
    [ObservableProperty] private string _friendEmail = "";
    [ObservableProperty] private string _friendPassword = "";
    [ObservableProperty] private string _friendNote = "";
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(FriendOff), nameof(FriendText))] private bool _friendOn;
    public bool FriendOff => !FriendOn;
    public string FriendText => $"This session's cards are for {_friend?.Login?.Email}";
    private CloudAccount? _friend;
    /// <summary>Tests put a pretend cloud here.</summary>
    internal HttpClient CloudHttp { get; set; } = Http;

    [RelayCommand]
    private async Task FriendSignIn()
    {
        if (FriendEmail.Trim().Length == 0 || FriendPassword.Length == 0) { FriendNote = "Your friend types their email and password here."; return; }
        FriendNote = "Signing in…";
        var account = new CloudAccount(CloudHttp, null, _ => { });
        try
        {
            await account.SignInHereAsync(FriendEmail, FriendPassword);
            var folders = await FriendSend.FoldersAsync(account);
            if (!SetupOpen) { await account.SignOutAsync(); return; }          // the panel was closed meanwhile
            _friend = account;
            BinEditor.SetBinders(folders.Select(f => (f.Name, f.Kind)));
            BinEditor.ClearTargets();                                          // yours aren't theirs
            FriendNote = "";
            FriendOn = true;
        }
        catch (Exception ex) when (ex is CloudException or HttpRequestException or TaskCanceledException or JsonException)
        {
            FriendNote = "⚠ " + (ex is CloudException ? ex.Message : "No connection to the cloud right now.");
        }
        finally { FriendPassword = ""; }
    }

    /// <summary>Not for a friend after all.</summary>
    [RelayCommand]
    private void FriendCancel()
    {
        var gone = ForgetFriend();
        if (gone is null) return;
        _ = gone.SignOutAsync();
        LoadBinders();
        BinEditor.ClearTargets();
    }

    private CloudAccount? ForgetFriend()
    {
        var was = _friend;
        _friend = null;
        FriendOn = false;
        FriendEmail = FriendPassword = FriendNote = "";
        return was;
    }

    private FriendRecord? TakeFriend() => ForgetFriend()?.Login is { } l
        ? new FriendRecord { Email = l.Email, UserId = l.UserId, TokenLocked = Secret.Protect(l.RefreshToken) } : null;

    /// <summary>Uploads a session's cards to the friend's library. They stay signed in (for this session only) while cards
    /// still wait for review. Returns what to tell the user.</summary>
    internal async Task<string> SendToFriendAsync(string folder, SessionRecord s)
    {
        if (s.Friend is not { } f) return "";
        if (IsOpenSession(folder)) return "Finish the session first.";
        if (CardsOf(folder) is not { } cards) return "This session has no cards.";
        if (f.TokenLocked.Length == 0) return $"Already sent to {f.Email}, and they are signed out here.";
        var account = Account(folder, f);
        try
        {
            var r = await FriendSend.SendAsync(account, s.Id, cards, s.Bins);
            (f.SentAt, f.Sent) = (DateTime.Now, r.Cards);
            SaveFriend(folder, f);
            if (r.Skipped == 0) await account.SignOutAsync();
            return $"Sent {r.Cards} card{(r.Cards == 1 ? "" : "s")} to {f.Email}" + (r.NewBinders.Count > 0 ? $" (new: {string.Join(", ", r.NewBinders)})" : "") + "."
                 + (r.Skipped > 0 ? $" {r.Skipped} still need review: answer those and send again." : " They're signed out here now.");
        }
        catch (Exception ex) when (ex is CloudException or HttpRequestException or TaskCanceledException)
        {
            Log.Error("Send to friend", ex);
            return "⚠ Couldn't send them: " + (ex is CloudException ? ex.Message : "no connection to the cloud right now.") + " Sending again is safe.";
        }
    }

    internal async Task SignOutFriendAsync(string folder, SessionRecord s)
    {
        if (s.Friend is { TokenLocked.Length: > 0 } f) await Account(folder, f).SignOutAsync();
    }

    private CloudAccount Account(string folder, FriendRecord f) =>
        new(CloudHttp, new CloudLogin(f.Email, f.UserId, Secret.Reveal(f.TokenLocked)), login =>
        {
            f.TokenLocked = login is null ? "" : Secret.Protect(login.RefreshToken);
            SaveFriend(folder, f);
        });

    private static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true };
    /// <summary>Only the friend part of session.json changes.</summary>
    private static void SaveFriend(string folder, FriendRecord f)
    {
        try
        {
            var json = Path.Combine(folder, "session.json");
            var node = JsonNode.Parse(File.ReadAllText(json))!.AsObject();
            node["Friend"] = JsonSerializer.SerializeToNode(f);
            File.WriteAllText(json, node.ToJsonString(Pretty));
        }
        catch (Exception ex) { Log.Error("Save friend", ex); }
    }
}
