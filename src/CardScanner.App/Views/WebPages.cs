using System.Drawing;
using System.Text.Json;
using Avalonia.Controls;
using Avalonia.Platform;
using CardScanner.App.ViewModels;
using Microsoft.Web.WebView2.Core;

namespace CardScanner.App.Views;

/// <summary>
/// Shows the web app with WebView2 (the Edge engine that comes with Windows). Only the web app's own site opens in here;
/// every other link goes to the normal browser. The site gets no access to this PC, apart from
/// searching the card database (read only), so card searches don't need Scryfall.
/// </summary>
public sealed class WebPages(WebAppViewModel vm) : NativeControlHost
{
    private CoreWebView2Controller? _controller;
    private bool _gone;
    private const string CatalogAddress = WebAppViewModel.Site + "/pc-catalog";

    protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent)
    {
        var window = base.CreateNativeControlCore(parent);           // a plain child window for the pages to sit in
        if (OperatingSystem.IsWindows()) _ = StartAsync(window.Handle);
        return window;
    }

    protected override void DestroyNativeControlCore(IPlatformHandle control)
    {
        _gone = true;
        _controller?.Close();
        _controller = null;
        base.DestroyNativeControlCore(control);
    }

    private async Task StartAsync(IntPtr window)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Log.Paths.Root, "web"));
            var c = await env.CreateCoreWebView2ControllerAsync(window);
            if (_gone) { c.Close(); return; }
            _controller = c;
            c.DefaultBackgroundColor = Color.FromArgb(15, 21, 40);
            Fit();
            var web = c.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            // the web app checks this: no life counter, and signing in and out is this app's job
            await web.AddScriptToExecuteOnDocumentCreatedAsync("window.WINAPP = true;window.WINFRIENDS = true;" + CatalogScript);
            web.AddWebResourceRequestedFilter(CatalogAddress, CoreWebView2WebResourceContext.All);
            web.WebResourceRequested += (_, e) => _ = AnswerAsync(env, e);
            if (vm.SkipSignIn) web.NavigationCompleted += (_, _) => _ = CheckAsync();
            web.NavigationStarting += (_, e) =>
            {
                if (IsOurs(e.Uri) || e.Uri == "about:blank") return;
                e.Cancel = true;
                WebAppViewModel.OpenLink(e.Uri);
            };
            // the one thing the pages tell this app: a scan session's cards went into the collection (or were taken out again)
            web.WebMessageReceived += (_, e) => { if (IsOurs(e.Source)) vm.Said(e.WebMessageAsJson); };
            web.NewWindowRequested += (_, e) => { e.Handled = true; WebAppViewModel.OpenLink(e.Uri); };
            web.PermissionRequested += (_, e) =>
                e.State = IsOurs(e.Uri) && e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            web.NavigationCompleted += (_, e) =>
                vm.Problem = vm.AskSignIn || e.IsSuccess || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled ? "" : "These pages need the internet, and they didn't load. Check the connection and open them again.";
            web.ProcessFailed += (_, e) => { Log.Error($"Web pages: {e.ProcessFailedKind}", null); if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) web.Reload(); };
            await LoadAsync();
        }
        catch (WebView2RuntimeNotFoundException)
        {
            vm.NeedsRuntime = true;
            vm.Problem = "This PC is missing Microsoft's WebView2, which shows these pages. It's a small, free download; then start this app again.";
        }
        catch (Exception ex) { Log.Error("Web pages", ex); vm.Problem = "The pages couldn't be opened: " + ex.Message; }
    }

    /// <summary>What the pages call. It waits for the answer, like the phone app's does. The request never leaves this PC:
    /// AnswerAsync answers it.</summary>
    private const string CatalogScript = $$"""
        if (window === top && location.origin === '{{WebAppViewModel.Site}}') window.PcCatalog = { sql(q, args) {
            const x = new XMLHttpRequest(); x.open('POST', '{{CatalogAddress}}', false); x.send(JSON.stringify({ q, args }));
            if (x.status !== 200) throw new Error('card database: ' + x.status);
            return x.responseText;
        } };
        """;

    private async Task AnswerAsync(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        using var deferral = e.GetDeferral();
        byte[]? rows = null;
        try
        {
            if (OnSite && e.Request.Method == "POST" && e.Request.Content is { } body)
            {
                var asked = new MemoryStream();
                await body.CopyToAsync(asked);                       // WebView2's own stream: only on this thread
                asked.Position = 0;
                rows = await Task.Run(() => vm.Catalog.Answer(asked));
            }
        }
        catch (Exception ex) { Log.Error("Card database for the web pages", ex); }
        try
        {
            e.Response = rows is null ? env.CreateWebResourceResponse(null, 503, "No card database", "Cache-Control: no-store")
                : env.CreateWebResourceResponse(new MemoryStream(rows), 200, "OK", "Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store");
        }
        catch (Exception ex) { if (!_gone) Log.Error("Card database for the web pages", ex); }
    }

    /// <summary>For the build's own check (--show-web-pages): do the pages get answers from the card database?</summary>
    private async Task CheckAsync()
    {
        try
        {
            var said = await _controller!.CoreWebView2.ExecuteScriptAsync("""
                (() => { try { const t = performance.now(), n = JSON.parse(PcCatalog.sql("SELECT COUNT(*) AS n FROM cards WHERE name LIKE ?", '["%street w%"]'))[0].n, all = JSON.parse(PcCatalog.sql("SELECT * FROM cards LIMIT ?", "[2000]")).length;
                    return `found ${n}, read ${all} in ${Math.round(performance.now() - t)} ms, pages use it: ${typeof Cards !== "undefined" && Cards.offline()}`; } catch (e) { return "failed: " + e.message; } })()
                """);
            await File.WriteAllTextAsync(Path.Combine(Log.Paths.LogsDir, "web-check.txt"), said);
        }
        catch (Exception ex) { Log.Error("Web pages check", ex); }
    }

    private static bool IsOurs(string address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var u) && u.GetLeftPart(UriPartial.Authority) == WebAppViewModel.Site;

    private bool OnSite => _controller is { } c && IsOurs(c.CoreWebView2.Source);

    /// <summary>Opens the site, first handing over a new sign-in (once).</summary>
    public async Task LoadAsync()
    {
        if (_controller?.CoreWebView2 is not { } web) return;
        var (clear, session) = vm.Cloud.TakePagesSession();
        if (clear) await web.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.AllSite);
        if (session.Length > 0)
        {
            var put = $"if (window === top && location.origin === '{WebAppViewModel.Site}') localStorage.setItem('schmidt-auth', {JsonSerializer.Serialize(session)});";
            var once = await web.AddScriptToExecuteOnDocumentCreatedAsync(put);
            void Done(object? s, CoreWebView2DOMContentLoadedEventArgs e)
            {
                web.DOMContentLoaded -= Done;
                web.RemoveScriptToExecuteOnDocumentCreated(once);
            }
            web.DOMContentLoaded += Done;
        }
        // the ?win part makes it a real load even when only the page after the # differs
        web.Navigate($"{WebAppViewModel.Site}/?win={DateTime.Now.Ticks}#{vm.Route}");
    }

    /// <summary>Another page of the web app, without loading it all again.</summary>
    public async Task GoAsync()
    {
        if (_controller is null) return;                             // still starting: it opens the asked page itself
        var at = vm.Route.Split('/', 2);                            // "page" or "page/what it shows"
        var page = string.Join(", ", at.Select((p, i) => JsonSerializer.Serialize(i == 0 ? p : Uri.UnescapeDataString(p))));
        if (OnSite && vm.Problem.Length == 0) await RunAsync($"go({page}); Sync.run();");
        else await LoadAsync();
        _controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
    }

    public async Task RunAsync(string script)
    {
        if (!OnSite) return;
        try { await _controller!.CoreWebView2.ExecuteScriptAsync(script); }
        catch (Exception ex) { Log.Error("Web pages script", ex); }
    }

    /// <summary>Signed out: nothing of the library stays in the pages.</summary>
    public async Task ClearAsync()
    {
        if (_controller?.CoreWebView2 is not { } web) return;
        web.Navigate("about:blank");
        if (vm.Cloud.TakePagesSession().Clear) await web.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.AllSite);
    }

    public void SetShown(bool shown)
    {
        if (_controller is not { } c) return;
        c.IsVisible = shown;
        // Behind another page (while you scan, say) it gives back the memory it can; it goes on running, so nothing waits to be saved
        c.CoreWebView2.MemoryUsageTargetLevel = shown ? CoreWebView2MemoryUsageTargetLevel.Normal : CoreWebView2MemoryUsageTargetLevel.Low;
    }

    /// <summary>The pages fill this control; WebView2 counts in screen pixels.</summary>
    public void Fit()
    {
        if (_controller is not { } c) return;
        double k = TopLevel.GetTopLevel(this)?.RenderScaling ?? 1;
        c.Bounds = new Rectangle(0, 0, Math.Max(1, (int)Math.Round(Bounds.Width * k)), Math.Max(1, (int)Math.Round(Bounds.Height * k)));
    }
}
