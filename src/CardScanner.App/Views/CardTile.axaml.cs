using Avalonia;
using Avalonia.Controls;

namespace CardScanner.App.Views;

/// <summary>A card's picture; as tall as a real card for whatever width it gets.</summary>
public partial class CardTile : UserControl
{
    private const double CardShape = 680.0 / 488;

    public CardTile() => InitializeComponent();

    protected override Size MeasureOverride(Size available)
    {
        double w = double.IsFinite(available.Width) ? available.Width : 150;
        base.MeasureOverride(new Size(w, w * CardShape));
        return new Size(w, w * CardShape);
    }
}
