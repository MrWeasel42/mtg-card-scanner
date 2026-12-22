using System.Drawing;
using Avalonia.Controls;
using Avalonia.Platform;
using CardScanner.App.ViewModels;
using Microsoft.Web.WebView2.Core;

namespace CardScanner.App.Views;

/// <summary>
/// The card sorter's own screens (review, token pairs, a session) inside the Card sorter page. Only that machine's address
/// opens in here; every other link goes to the normal browser. Made when a screen opens and gone when it closes.
/// </summary>
public sealed class MachinePages(MachineViewModel vm) : NativeControlHost
{
    private readonly string _address = vm.PageAddress, _site = new Uri(vm.WebAddress).GetLeftPart(UriPartial.Authority);
    private CoreWebView2Controller? _controller;
    private bool _gone;

    protected override IPlatformHandle CreateNativeControlCore(IPlatformHandle parent)
    {
        var window = base.CreateNativeControlCore(parent);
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
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Log.Paths.Root, "web"));   // the same as WebPages
            var c = await env.CreateCoreWebView2ControllerAsync(window);
            if (_gone) { c.Close(); return; }
            _controller = c;
            c.DefaultBackgroundColor = Color.FromArgb(15, 21, 40);
            Fit();
            var web = c.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.NavigationStarting += (_, e) =>
            {
                if (IsOurs(e.Uri)) return;
                e.Cancel = true;
                WebAppViewModel.OpenLink(e.Uri);
            };
            web.NewWindowRequested += (_, e) => { e.Handled = true; WebAppViewModel.OpenLink(e.Uri); };
            web.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            web.NavigationCompleted += (_, e) =>
            {
                if (!_gone && !e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    vm.PageProblem = "The sorter didn't answer. Check that it's on, then go back and open this again.";
            };
            web.Navigate(_address);
            c.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }
        catch (WebView2RuntimeNotFoundException) { vm.PageProblem = "This PC is missing Microsoft's WebView2, which shows this screen. Open it in your browser instead (button above)."; }
        catch (Exception ex) { Log.Error("Sorter pages", ex); vm.PageProblem = "This screen couldn't be opened: " + ex.Message; }
    }

    private bool IsOurs(string address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var u) && string.Equals(u.GetLeftPart(UriPartial.Authority), _site, StringComparison.OrdinalIgnoreCase);

    /// <summary>The page fills this control; WebView2 counts in screen pixels.</summary>
    public void Fit()
    {
        if (_controller is not { } c) return;
        double k = TopLevel.GetTopLevel(this)?.RenderScaling ?? 1;
        c.Bounds = new Rectangle(0, 0, Math.Max(1, (int)Math.Round(Bounds.Width * k)), Math.Max(1, (int)Math.Round(Bounds.Height * k)));
    }
}
