using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CardScanner.Core.Cloud;

/// <summary>Something the cloud answered with an error (the message is fit to show).</summary>
public sealed class CloudException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

/// <summary>What is kept of a sign-in: never the password, only a token that renews itself.</summary>
public sealed record CloudLogin(string Email, string UserId, string RefreshToken);

/// <summary>
/// The Schmidt TCG account (Supabase), the same one the phone app, the web app and the machine use. Signing in keeps a
/// refresh token; <paramref name="save"/> stores it (null = signed out).
/// </summary>
public sealed class CloudAccount(HttpClient http, CloudLogin? login, Action<CloudLogin?> save)
{
    public const string Url = "https://unfevuftxztcaaiwlimq.supabase.co";
    /// <summary>The public key the apps use; every row is locked to its owner.</summary>
    public const string PublicKey = "sb_publishable_WT9YAReH6kzkFFRUsQz4Gw_LZmgqo2e";

    private readonly SemaphoreSlim _gate = new(1, 1);
    private string? _access;
    private DateTime _expires;

    public CloudLogin? Login { get; private set; } = login;
    public bool SignedIn => Login is not null;

    /// <summary>Signs in. Returns a second, separate session for the web app's pages inside this app: two programs can't
    /// share one refresh token, because each use replaces it.</summary>
    public async Task<string> SignInAsync(string email, string password, CancellationToken ct = default)
    {
        var body = new JsonObject { ["email"] = email.Trim(), ["password"] = password };
        const string path = "/auth/v1/token?grant_type=password";
        var mine = await SendAsync(HttpMethod.Post, path, body, null, null, ct);
        var pages = await SendAsync(HttpMethod.Post, path, body, null, null, ct);
        await _gate.WaitAsync(ct);
        try { Take(mine!.AsObject(), email.Trim()); }
        finally { _gate.Release(); }
        return pages!.ToJsonString();
    }

    /// <summary>Signs in for this program alone (a friend's account: the pages stay on yours).</summary>
    public async Task SignInHereAsync(string email, string password, CancellationToken ct = default)
    {
        var r = await SendAsync(HttpMethod.Post, "/auth/v1/token?grant_type=password",
            new JsonObject { ["email"] = email.Trim(), ["password"] = password }, null, null, ct);
        await _gate.WaitAsync(ct);
        try { Take(r!.AsObject(), email.Trim()); }
        finally { _gate.Release(); }
    }

    /// <summary>A new account. Null when it can be used right away, else what to do first (confirm the email).</summary>
    public async Task<string?> SignUpAsync(string email, string password, CancellationToken ct = default)
    {
        var r = await SendAsync(HttpMethod.Post, "/auth/v1/signup?redirect_to=" + Uri.EscapeDataString("https://schmidt-tcg.vercel.app"),
            new JsonObject { ["email"] = email.Trim(), ["password"] = password }, null, null, ct);
        return r?["access_token"] is null ? "Check your email and click the link to finish signing up, then sign in here." : null;
    }

    /// <summary>Signs out of this PC only; the phone, the browser and the machine stay signed in.</summary>
    public async Task SignOutAsync()
    {
        try { await SendAsync(HttpMethod.Post, "/auth/v1/logout?scope=local", null, await TokenAsync(), null, default); }
        catch (Exception ex) when (ex is CloudException or HttpRequestException or TaskCanceledException) { /* the token just runs out */ }
        Forget();
    }

    private void Forget()
    {
        Login = null;
        _access = null;
        save(null);
    }

    private void Take(JsonObject r, string email)
    {
        _access = (string)r["access_token"]!;
        _expires = DateTime.UtcNow.AddSeconds((double?)r["expires_in"] ?? 3600).AddMinutes(-2);
        Login = new CloudLogin(email, (string)r["user"]!["id"]!, (string)r["refresh_token"]!);
        save(Login);
    }

    private async Task<string> TokenAsync(CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (Login is null) throw new CloudException(401, "Not signed in.");
            if (_access is not null && DateTime.UtcNow < _expires) return _access;
            try
            {
                var r = await SendAsync(HttpMethod.Post, "/auth/v1/token?grant_type=refresh_token",
                    new JsonObject { ["refresh_token"] = Login.RefreshToken }, null, null, ct);
                Take(r!.AsObject(), Login.Email);
            }
            catch (CloudException ex) when (ex.Status is 400 or 401 or 403)
            {
                Forget();
                throw new CloudException(401, "Your sign-in ran out. Sign in again in Settings → Account.");
            }
            return _access!;
        }
        finally { _gate.Release(); }
    }

    /// <summary>A call to the library's tables, signed in.</summary>
    public async Task<JsonNode?> CallAsync(HttpMethod method, string path, JsonNode? body = null, string? prefer = null, CancellationToken ct = default) =>
        await SendAsync(method, "/rest/v1/" + path, body, await TokenAsync(ct), prefer, ct);

    private async Task<JsonNode?> SendAsync(HttpMethod method, string path, JsonNode? body, string? token, string? prefer, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, Url + path);
        req.Headers.Add("apikey", PublicKey);
        if (token is not null) req.Headers.Add("Authorization", "Bearer " + token);
        if (prefer is not null) req.Headers.Add("Prefer", prefer);
        if (body is not null) req.Content = JsonContent.Create(body);
        using var resp = await http.SendAsync(req, ct);
        var text = await resp.Content.ReadAsStringAsync(ct);
        if (resp.IsSuccessStatusCode) return text.Length > 0 ? JsonNode.Parse(text) : null;
        string message = "";
        try
        {
            if (JsonNode.Parse(text) is JsonObject o)
                message = new[] { "msg", "message", "error_description", "error" }.Select(k => o[k]?.ToString()).FirstOrDefault(m => !string.IsNullOrEmpty(m)) ?? "";
        }
        catch (JsonException) { /* not JSON: the status has to do */ }
        throw new CloudException((int)resp.StatusCode, message.Length > 0 ? message : $"The cloud answered with error {(int)resp.StatusCode}.");
    }
}
