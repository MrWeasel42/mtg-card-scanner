using System.Text.Json;
using Avalonia.Threading;
using CardScanner.Core;
using CardScanner.Core.Catalog;
using CardScanner.Core.Cloud;
using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App;

/// <summary>
/// The Schmidt TCG account in this app: one sign-in for the collection sync and for the web app's pages. Kept in
/// account.json in the data folder, locked to this Windows user; the password itself is never kept. While signed in the
/// collection syncs shortly after every change and once a minute.
/// </summary>
public sealed partial class CloudLink : ObservableObject
{
    private sealed class Saved
    {
        public string Email { get; set; } = "";
        public string UserId { get; set; } = "";
        public string TokenLocked { get; set; } = "";
        /// <summary>The pages' own session, until they are opened and take it over.</summary>
        public string PagesLocked { get; set; } = "";
        /// <summary>Signed out: the pages still have to clear their copy of the library.</summary>
        public bool ClearPages { get; set; }
    }

    private readonly AppPaths _paths;
    private readonly string _file;
    private readonly CloudSync _sync;
    private readonly DeviceShare _share;
    private readonly DispatcherTimer _soon = new() { Interval = TimeSpan.FromSeconds(3) };
    private readonly DispatcherTimer _every = new() { Interval = TimeSpan.FromMinutes(1) };
    private Saved _saved;
    private bool _again;

    public CloudAccount Account { get; }
    public bool SignedIn => Account.SignedIn;
    public bool SignedOut => !SignedIn;
    public string SignedInText => $"Signed in as {Account.Login?.Email}";

    [ObservableProperty] private string _email = "";
    [ObservableProperty] private string _password = "";
    [ObservableProperty] private string _note = "";
    [ObservableProperty] private string _status = "";
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(NotBusy))] private bool _busy;
    public bool NotBusy => !Busy;

    /// <summary>After every sync that worked. On the UI thread.</summary>
    public event Action? Synced;
    /// <summary>Lines came in from the other apps. On the UI thread.</summary>
    public event Action? Received;
    /// <summary>Lines went out: the open pages should look. On the UI thread.</summary>
    public event Action? Sent;
    /// <summary>Cards a session added were on the wishlist: copies that came off, and cards to ask about. On the UI thread.</summary>
    public event Action<int, int>? WishChecked;
    /// <summary>Signed in or out. On the UI thread.</summary>
    public event Action? AccountChanged;

    public CloudLink(AppPaths paths, HttpClient? http = null)
    {
        _paths = paths;
        _file = Path.Combine(paths.Root, "account.json");
        _saved = Read();
        var token = Secret.Reveal(_saved.TokenLocked);
        var login = token.Length > 0 ? new CloudLogin(_saved.Email, _saved.UserId, token) : null;
        Account = new CloudAccount(http ?? new HttpClient(new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All }) { Timeout = TimeSpan.FromSeconds(60) }, login, Keep);
        _sync = new CloudSync(Account, paths.Inventory) { Lookup = Look };
        _share = new DeviceShare(Account, Environment.MachineName);
        _soon.Tick += (_, _) => { _soon.Stop(); _ = SyncAsync(); };
        _every.Tick += (_, _) => _ = SyncAsync();
        Email = _saved.Email;
    }

    /// <summary>Starts syncing in the background (page tests don't).</summary>
    public void Start()
    {
        Inventory.Changed += () => Dispatcher.UIThread.Post(Soon);
        PhoneLink.Instance.StatusChanged += text => _ = ShareAsync();
        _every.Tick += (_, _) => _ = ShareAsync();
        AccountChanged += () => _ = ShareAsync();
        _every.Start();
        _ = ShareAsync();
        _ = SyncAsync();
    }

    /// <summary>Tells the phone, through the account, where this PC is. Quiet: the phone can also find the PC by itself.</summary>
    private async Task ShareAsync(bool off = false)
    {
        if (!SignedIn) return;
        try { await Task.Run(() => _share.SaveAsync(off ? "" : PhoneLink.Instance.Shared())); }
        catch (Exception ex) when (ex is CloudException or HttpRequestException or TaskCanceledException) { /* tried again in a minute */ }
        catch (Exception ex) { Log.Error("Save this PC's address", ex); }
    }

    private void Soon() { _soon.Stop(); _soon.Start(); }

    private Saved Read()
    {
        try { return File.Exists(_file) ? JsonSerializer.Deserialize<Saved>(File.ReadAllText(_file)) ?? new() : new(); }
        catch (Exception ex) { Log.Error("Read account.json", ex); return new(); }
    }

    private void Write()
    {
        try
        {
            File.WriteAllText(_file + ".new", JsonSerializer.Serialize(_saved));
            File.Move(_file + ".new", _file, overwrite: true);      // the token changes often: never leave half a file
        }
        catch (Exception ex) { Log.Error("Save account.json", ex); }
    }

    private readonly Lock _writing = new();

    /// <summary>Called by the account each time its token changes, from any thread.</summary>
    private void Keep(CloudLogin? login)
    {
        lock (_writing)
        {
            if (login is null)
            {
                _saved.TokenLocked = _saved.PagesLocked = "";
                _saved.ClearPages = true;
            }
            else (_saved.Email, _saved.UserId, _saved.TokenLocked) = (login.Email, login.UserId, Secret.Protect(login.RefreshToken));
            Write();
        }
        Dispatcher.UIThread.Post(() =>
        {
            foreach (var p in new[] { nameof(SignedIn), nameof(SignedOut), nameof(SignedInText) }) OnPropertyChanged(p);
        });
    }

    /// <summary>What the pages have to do when they open: clear what they kept, and take over a new sign-in.</summary>
    internal (bool Clear, string Session) TakePagesSession()
    {
        lock (_writing)
        {
            var r = (_saved.ClearPages, Secret.Reveal(_saved.PagesLocked));
            if (r.ClearPages || r.Item2.Length > 0)
            {
                _saved.ClearPages = false;
                _saved.PagesLocked = "";
                Write();
            }
            return r;
        }
    }

    /// <summary>Card details for lines that come in. Opened just for this, so a database update can still replace the file.</summary>
    private IReadOnlyDictionary<string, CardInfo> Look(IReadOnlyCollection<string> ids)
    {
        try
        {
            if (!File.Exists(_paths.Database)) return new Dictionary<string, CardInfo>();
            using var catalog = new CardCatalog(_paths.Database);
            return catalog.GetMany(ids);
        }
        catch (Exception ex) { Log.Error("Card details for the sync", ex); return new Dictionary<string, CardInfo>(); }
    }

    private static string Explain(Exception ex) => ex switch
    {
        CloudException c => c.Message,
        HttpRequestException or TaskCanceledException => "No connection to the cloud right now. It tries again by itself.",
        _ => ex.Message,
    };

    // ---------------------------------------------------------------- commands
    [RelayCommand]
    private async Task SignIn()
    {
        if (Email.Trim().Length == 0 || Password.Length == 0) { Note = "Fill in your email and password."; return; }
        Busy = true;
        Note = "Signing in…";
        try
        {
            var pages = await Account.SignInAsync(Email, Password);
            lock (_writing)
            {
                _saved.PagesLocked = Secret.Protect(pages);
                _saved.ClearPages = true;                            // whatever they kept may be another account's
                Write();
            }
            Password = Note = "";
            AccountChanged?.Invoke();
        }
        catch (Exception ex)
        {
            if (ex is not (CloudException or HttpRequestException or TaskCanceledException)) Log.Error("Sign in", ex);
            Note = ex is CloudException ? "⚠ " + ex.Message : "⚠ Couldn't sign in: " + (ex is HttpRequestException or TaskCanceledException ? "no internet connection." : ex.Message);
            return;
        }
        finally { Busy = false; }
        await SyncAsync();
    }

    [RelayCommand]
    private async Task SignUp()
    {
        if (Email.Trim().Length == 0 || Password.Length < 6) { Note = "Fill in your email and a password of at least 6 characters, then press Create an account."; return; }
        Busy = true;
        try { Note = await Account.SignUpAsync(Email, Password) ?? "Account created. Press Sign in."; }
        catch (Exception ex) { Note = "⚠ " + Explain(ex); }
        finally { Busy = false; }
    }

    /// <summary>This PC only. The collection stays here; it just stops syncing.</summary>
    [RelayCommand]
    private async Task SignOut()
    {
        await ShareAsync(off: true);
        await Account.SignOutAsync();
        Status = Note = "";
        AccountChanged?.Invoke();
    }

    [RelayCommand] private Task SyncNow() => SyncAsync();

    public async Task SyncAsync()
    {
        if (!SignedIn) return;
        if (Busy) { _again = true; return; }
        Busy = true;
        Status = "Syncing…";
        try
        {
            var r = await Task.Run(() => _sync.RunAsync());
            var what = string.Join(", ", new[] { (r.Sent, "sent"), (r.Deleted, "deleted"), (r.Received, "received") }.Where(x => x.Item1 > 0).Select(x => $"{x.Item1:N0} {x.Item2}"));
            Status = $"✓ Synced {DateTime.Now:h:mm tt}" + (what.Length > 0 ? $" ({what})" : "");
            Synced?.Invoke();
            if (r.Received > 0) Received?.Invoke();
            if (r.Sent + r.Deleted + r.Wished + r.WishAsks + r.Proxies > 0) Sent?.Invoke();
            if (r.Wished + r.WishAsks > 0) WishChecked?.Invoke(r.Wished, r.WishAsks);
        }
        catch (Exception ex)
        {
            if (ex is not (HttpRequestException or TaskCanceledException)) Log.Error("Cloud sync", ex);
            Status = "⚠ " + Explain(ex);
            if (!SignedIn) { Note = Status; AccountChanged?.Invoke(); }
        }
        finally { Busy = false; }
        if (_again) { _again = false; Soon(); }
    }
}
