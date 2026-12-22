using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Interactivity;

namespace CardScanner.App.Views;

public partial class CollectionView : UserControl
{
    private const double TileWidth = 178;

    public CollectionView()
    {
        InitializeComponent();
        // as many cards across as fit, always filling the row
        Tiles.SizeChanged += (_, e) => Fit(e.NewSize.Width);
        Tiles.Loaded += (_, _) => Fit(Tiles.Bounds.Width);
    }

    /// <summary>One of the Export menu's formats was picked: close the menu.</summary>
    private void ExportPicked(object? sender, RoutedEventArgs e) => ExportButton.Flyout?.Hide();

    private void Fit(double width)
    {
        if (width > 0 && Tiles.ItemsPanelRoot is UniformGrid grid) grid.Columns = Math.Max(2, (int)Math.Round(width / TileWidth));
    }
}
