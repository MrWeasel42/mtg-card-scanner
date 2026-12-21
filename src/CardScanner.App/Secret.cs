using System.Security.Cryptography;
using System.Text;

namespace CardScanner.App;

/// <summary>Keeps a password in settings.json locked to this Windows user (DPAPI), so the file alone doesn't give it away.</summary>
public static class Secret
{
    public static string Protect(string text)
    {
        if (text.Length == 0) return "";
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("Passwords can only be saved on Windows.");
        return Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(text), null, DataProtectionScope.CurrentUser));
    }

    /// <summary>Blank when there is none, or when it was saved by another Windows user or PC.</summary>
    public static string Reveal(string saved)
    {
        if (saved.Length == 0 || !OperatingSystem.IsWindows()) return "";
        try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(saved), null, DataProtectionScope.CurrentUser)); }
        catch (Exception ex) when (ex is CryptographicException or FormatException) { Log.Error("Unlock a saved password or sign-in", ex); return ""; }
    }
}
