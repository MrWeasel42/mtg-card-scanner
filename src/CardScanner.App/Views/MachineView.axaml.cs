using System.ComponentModel;
using Avalonia.Controls;
using CardScanner.App.ViewModels;

namespace CardScanner.App.Views;

public partial class MachineView : UserControl
{
    private MachineViewModel? _vm;

    public MachineView()
    {
        InitializeComponent();
        DetachedFromVisualTree += (_, _) => { if (_vm is not null) _vm.PropertyChanged -= Asked; Pages.Child = null; };
        AttachedToVisualTree += (_, _) => Watch();
    }

    protected override void OnDataContextChanged(EventArgs e)
    {
        base.OnDataContextChanged(e);
        Watch();
    }

    private void Watch()
    {
        if (_vm is not null) _vm.PropertyChanged -= Asked;
        _vm = DataContext as MachineViewModel;
        if (_vm is not null) _vm.PropertyChanged += Asked;
        ShowPages();
    }

    private void Asked(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(MachineViewModel.PageRoute) or nameof(MachineViewModel.PageProblem)) ShowPages();
    }

    /// <summary>One of the machine's own screens is open: a web view for it, only as long as it's needed.</summary>
    private void ShowPages()
    {
        if (_vm is not { PageOpen: true } || _vm.PageProblem.Length > 0 || !OperatingSystem.IsWindows()) { Pages.Child = null; return; }
        if (Pages.Child is not null) return;
        var pages = new MachinePages(_vm);
        pages.SizeChanged += (_, _) => pages.Fit();
        Pages.Child = pages;
    }
}
