using Avalonia.Controls;
using Avalonia.Controls.Primitives;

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

    private void Fit(double width)
    {
        if (width > 0 && Tiles.ItemsPanelRoot is UniformGrid grid) grid.Columns = Math.Max(2, (int)Math.Round(width / TileWidth));
    }
}
