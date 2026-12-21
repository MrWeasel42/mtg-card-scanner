using System.Collections.Specialized;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using CardScanner.App.ViewModels;

namespace CardScanner.App.Views;

/// <summary>The web app's pages. This view is always in the window (hidden while another page is open), so the pages
/// keep their place and don't load again each time.</summary>
public partial class WebAppView : UserControl
{
    private WebAppViewModel? _vm;
    private WebPages? _pages;

    public WebAppView() => InitializeComponent();

    protected override void OnDataContextChanged(EventArgs e)
    {
        base.OnDataContextChanged(e);
        if (DataContext is not WebAppViewModel vm || ReferenceEquals(vm, _vm)) return;
        _vm = vm;
        vm.RouteAsked += Open;
        vm.PropertyChanged += (_, a) => { if (a.PropertyName is nameof(vm.ShowPages) or nameof(vm.Problem)) Show(); };
        vm.Cloud.AccountChanged += async () =>
        {
            if (_pages is null) { if (IsVisible) Open(); return; }
            if (vm.Cloud.SignedIn) await _pages.LoadAsync(); else await _pages.ClearAsync();
        };
        vm.Cloud.Sent += async () => { if (_pages is not null) await _pages.RunAsync("Sync.run();"); };
        // the pages lie over this app's own messages, so they show them too
        Notices.Shown.CollectionChanged += async (_, a) =>
        {
            if (a.Action == NotifyCollectionChangedAction.Add && IsVisible && _pages is not null && a.NewItems![0] is Notice n)
                await _pages.RunAsync($"toast({JsonSerializer.Serialize(n.Line)});");
        };
    }

    private async void Open()
    {
        if (_vm is not { ShowPages: true }) return;
        if (_pages is null)
        {
            if (!OperatingSystem.IsWindows()) return;
            _pages = new WebPages(_vm);
            _pages.SizeChanged += (_, _) => _pages.Fit();
            Pages.Child = _pages;
            Show();
        }
        else await _pages.GoAsync();
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == IsVisibleProperty) Show();
    }

    private void Show()
    {
        if (_pages is null || _vm is null) return;
        Pages.IsVisible = _vm.ShowPages && _vm.Problem.Length == 0;
        _pages.SetShown(IsVisible && Pages.IsVisible);
    }
}
