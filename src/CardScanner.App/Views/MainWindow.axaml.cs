using Avalonia.Controls;

namespace CardScanner.App.Views;

public partial class MainWindow : Window
{
    public MainWindow()
    {
        InitializeComponent();
        FitScreen();
    }

    /// <summary>Small laptop screens (1366 x 768, or 1920 x 1080 shown at 150%) are lower than the window: fill the screen there,
    /// so its top and bottom can be reached.</summary>
    private void FitScreen()
    {
        if ((Screens.Primary ?? Screens.All.FirstOrDefault()) is not { } screen) return;
        double w = screen.WorkingArea.Width / screen.Scaling, h = screen.WorkingArea.Height / screen.Scaling;
        if (!TooBig(Width, Height, w, h)) return;
        (MinWidth, MinHeight) = (Math.Min(MinWidth, w), Math.Min(MinHeight, h));
        (Width, Height) = (Math.Min(Width, w * 0.95), Math.Min(Height, h * 0.9));       // the size it gets when it's made smaller
        WindowState = WindowState.Maximized;
    }

    internal const double TitleBar = 32;
    internal static bool TooBig(double width, double height, double screenWidth, double screenHeight) =>
        width > screenWidth || height + TitleBar > screenHeight;
}
