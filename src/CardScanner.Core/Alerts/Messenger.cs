using System.Net;
using System.Net.Http;
using System.Net.Mail;
using System.Text;

namespace CardScanner.Core.Alerts;

/// <summary>Where alert messages go: an ntfy topic (phone push), an email address, or both; and for which events.</summary>
public sealed record MessageSettings
{
    /// <summary>The events that send a message: valuable, watch, lot, done.</summary>
    public IReadOnlyCollection<string> Kinds { get; init; } = [];
    public string Ntfy { get; init; } = "";
    public string Email { get; init; } = "";
    public string SmtpHost { get; init; } = "";
    public int SmtpPort { get; init; } = 587;
    public bool SmtpStartTls { get; init; } = true;
    public string SmtpUser { get; init; } = "";
    public string SmtpPassword { get; init; } = "";
}

/// <summary>Phone push (ntfy) and email for alerts. The same steps as the machine app's ops.py.</summary>
public static class Messenger
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(15);
    private static readonly HttpClient SharedHttp = new() { Timeout = Limit };

    /// <summary>Null when sent, else why not.</summary>
    public static async Task<string?> SendNtfyAsync(MessageSettings s, string title, string body, HttpClient? http = null)
    {
        var topic = s.Ntfy.Trim().Trim('/');
        if (topic.Length == 0) return "No ntfy topic set.";
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"https://ntfy.sh/{Uri.EscapeDataString(topic)}")
            {
                Content = new StringContent(body, Encoding.UTF8),
            };
            var ascii = string.Concat(title.Where(c => c is >= ' ' and <= '~'));      // a header can only hold plain letters
            req.Headers.TryAddWithoutValidation("Title", ascii.Length > 0 ? ascii : "Card sorter");
            using var r = await (http ?? SharedHttp).SendAsync(req);
            r.EnsureSuccessStatusCode();
            return null;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidOperationException)
        {
            return $"Phone message failed: {ex.Message}";
        }
    }

    /// <summary>Null when sent, else why not.</summary>
    public static async Task<string?> SendEmailAsync(MessageSettings s, string subject, string body)
    {
        var to = s.Email.Trim();
        var host = s.SmtpHost.Trim();
        if (to.Length == 0 || host.Length == 0) return "Email isn't set up (needs an address and an SMTP server).";
        try
        {
            using var stop = new CancellationTokenSource(Limit);
            using var mail = new MailMessage(s.SmtpUser.Contains('@') ? s.SmtpUser.Trim() : to, to, subject, body);
            using var smtp = new SmtpClient(host, s.SmtpPort) { EnableSsl = s.SmtpStartTls };
            if (s.SmtpUser.Length > 0) smtp.Credentials = new NetworkCredential(s.SmtpUser.Trim(), s.SmtpPassword);
            await smtp.SendMailAsync(mail, stop.Token);
            return null;
        }
        catch (Exception ex) when (ex is SmtpException or FormatException or OperationCanceledException or InvalidOperationException
                                       or ArgumentException or IOException)
        {
            return $"Email failed: {(ex is OperationCanceledException ? "the server didn't answer" : ex.InnerException?.Message ?? ex.Message)}";
        }
    }

    /// <summary>Sends by every channel that is set up, if this kind of event is turned on. Returns the problems.</summary>
    public static async Task<List<string>> NotifyAsync(MessageSettings s, string kind, string title, string body, HttpClient? http = null)
    {
        var problems = new List<string>();
        if (!s.Kinds.Contains(kind)) return problems;
        if (s.Email.Trim().Length > 0 && s.SmtpHost.Trim().Length > 0 && await SendEmailAsync(s, title, body) is { } e) problems.Add(e);
        if (s.Ntfy.Trim().Length > 0 && await SendNtfyAsync(s, title, body, http) is { } n) problems.Add(n);
        return problems;
    }
}
