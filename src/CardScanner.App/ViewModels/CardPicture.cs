using Avalonia.Media.Imaging;
using CommunityToolkit.Mvvm.ComponentModel;

namespace CardScanner.App.ViewModels;

/// <summary>A card's picture in a grid: fetched the first time it's shown, and kept small in memory.</summary>
public sealed class CardPicture(ThumbnailCache? cache, string cardId, string imageUrl) : ObservableObject
{
    private const int Width = 300;
    private Bitmap? _image;
    private bool _asked;

    /// <summary>Null until it's there, and when there is no picture (offline).</summary>
    public Bitmap? Image
    {
        get
        {
            if (!_asked) { _asked = true; _ = LoadAsync(); }
            return _image;
        }
    }

    private async Task LoadAsync()
    {
        try
        {
            if (cache is null || await cache.GetSmallAsync(cardId, imageUrl) is not { } path) return;
            _image = await Task.Run(() => { using var file = File.OpenRead(path); return Bitmap.DecodeToWidth(file, Width); });
            OnPropertyChanged(nameof(Image));
        }
        catch (Exception ex) { Log.Error("Card picture", ex); }
    }
}
