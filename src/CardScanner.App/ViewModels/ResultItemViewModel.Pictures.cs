namespace CardScanner.App.ViewModels;

/// <summary>The card's pictures for the list, unpacked only while the card is on the screen or close to it. Unpacked, the pictures of one card take about
/// 5 MB: a session of a thousand cards filled 8 GB.</summary>
public partial class ResultItemViewModel
{
    private static readonly SemaphoreSlim Unpacking = new(3);
    private bool _unpacking, _again;

    /// <summary>The card is in the part of the list that's shown.</summary>
    internal bool OnPage { get; private set; }
    /// <summary>It's on the screen, or a few cards from it.</summary>
    internal bool InView { get; private set; }

    internal void EnterPage()
    {
        if (OnPage) return;
        OnPage = true;
        if (_saved) _ = LoadThumbnailsAsync(_owner.Thumbs);           // its turn may not have come yet
    }

    internal void LeavePage() { OnPage = false; See(false); }

    internal void See(bool now)
    {
        if (InView == now) return;
        InView = now;
        if (now) { _ = UnpackAsync(); return; }
        long freed = Images.Size(CardImage) + Candidates.Sum(c => Images.Size(c.Thumbnail));
        CardImage = null;
        foreach (var c in Candidates) c.Thumbnail = null;
        Images.Dropped(freed);
    }

    /// <summary>Unpacks the pictures that are there but not shown yet, off the UI thread. Call it whenever a picture was added.</summary>
    internal async Task UnpackAsync()
    {
        if (!InView) return;
        if (_unpacking) { _again = true; return; }
        _unpacking = true;
        try
        {
            do
            {
                _again = false;
                await Unpacking.WaitAsync();
                try
                {
                    if (InView && CardImage is null && _cardJpeg is { Length: > 0 } jpeg)
                    {
                        var image = await Task.Run(() => Images.Small(jpeg, 420));
                        if (InView && ReferenceEquals(jpeg, _cardJpeg)) CardImage = image;
                        else { Images.Dropped(Images.Size(image)); _again = InView; }
                    }
                    foreach (var c in Candidates.ToList())
                    {
                        if (!InView) break;
                        if (c.Thumbnail is not null || c.ImagePath is not { } file) continue;
                        var image = await Task.Run(() => Images.SmallFromFile(file, 360));
                        if (InView && Candidates.Contains(c)) c.Thumbnail = image;
                        else { Images.Dropped(Images.Size(image)); _again = InView; }
                    }
                }
                finally { Unpacking.Release(); }
            } while (_again);
        }
        catch (Exception ex) { Log.Error($"Pictures {Photo}", ex); }
        finally { _unpacking = false; }
    }

    /// <summary>The straightened photo changed.</summary>
    private void PhotoChanged()
    {
        Images.Dropped(Images.Size(CardImage) + Images.Size(_fullImage));
        _fullImage = null;
        CardImage = null;
        _ = UnpackAsync();
        OnPropertyChanged(nameof(FullImage));
    }

    internal void ForgetFull() => _fullImage = null;
}
