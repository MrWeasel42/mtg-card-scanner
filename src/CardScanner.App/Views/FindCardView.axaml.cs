using System.ComponentModel;
using Avalonia;
using Avalonia.Controls;
using CardScanner.App.ViewModels;

namespace CardScanner.App.Views;

public partial class FindCardView : UserControl
{
    public FindCardView()
    {
        InitializeComponent();
        DataContextChanged += (_, _) =>
        {
            if (_find is not null) _find.PropertyChanged -= Picked;
            if ((_find = DataContext as FindCardViewModel) is not null) _find.PropertyChanged += Picked;
        };
    }

    private FindCardViewModel? _find;
    /// <summary>A name was picked: the keys are for the printings again.</summary>
    private void Picked(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(FindCardViewModel.Choosing) && _find is { Choosing: false })
            Avalonia.Threading.Dispatcher.UIThread.Post(() => TopLevel.GetTopLevel(this)?.FocusManager?.ClearFocus());
    }

    protected override void OnAttachedToVisualTree(VisualTreeAttachmentEventArgs e)
    {
        base.OnAttachedToVisualTree(e);
        Avalonia.Threading.Dispatcher.UIThread.Post(() => { if (IsEffectivelyVisible) Box.Focus(); }, Avalonia.Threading.DispatcherPriority.Loaded);
    }
}
