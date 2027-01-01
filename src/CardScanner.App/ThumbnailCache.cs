using CardScanner.Core;
using CardScanner.Core.Catalog;

namespace CardScanner.App;

/// <summary>
/// Card pictures fetched from Scryfall the first time and cached on disk. Uses Scryfall's
/// "large" images so the compare view stays sharp. If you're offline, results still work;
/// you just won't see the pictures.
/// </summary>
public sealed class ThumbnailCache(AppPaths paths)
{
    private static readonly HttpClient Http = CatalogUpdater.CreateHttpClient();
    private static readonly SemaphoreSlim Limit = new(4);

    /// <summary>It's there; and its date says when it was last shown, give or take a day, so PictureCleanup knows which ones nobody looks at.</summary>
    private static bool Have(string file)
    {
        var at = File.GetLastWriteTimeUtc(file);                     // the year 1601 when there's no such file
        if (at.Year < 1700) return false;
        if (at < DateTime.UtcNow.AddDays(-1))
            try { File.SetLastWriteTimeUtc(file, DateTime.UtcNow); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return true;
    }

    /// <summary>Local path of a smaller picture for the card grids, downloading it if needed; null if unavailable.</summary>
    public async Task<string?> GetSmallAsync(string cardId, string imageUrl)
    {
        // both come from the cloud too: only Scryfall's pictures, and only an id that is safe as a file name
        if (!Guid.TryParse(cardId, out var id) || !imageUrl.StartsWith("https://cards.scryfall.io/", StringComparison.Ordinal)) return null;
        var large = Path.Combine(paths.ThumbnailDir, id + "_large.jpg");
        if (Have(large)) return large;
        var file = Path.Combine(paths.ThumbnailDir, id + "_normal.jpg");
        if (Have(file)) return file;
        await Limit.WaitAsync();
        try
        {
            if (File.Exists(file)) return file;
            var tmp = file + ".tmp";
            await File.WriteAllBytesAsync(tmp, await Http.GetByteArrayAsync(imageUrl));
            File.Move(tmp, file, overwrite: true);
            return file;
        }
        catch { return null; }
        finally { Limit.Release(); }
    }

    /// <summary>Local path of the card's large image, downloading it if needed; null if unavailable.</summary>
    public async Task<string?> GetPathAsync(CardInfo card)
    {
        if (string.IsNullOrEmpty(card.ImageUrl) || !card.ImageUrl.StartsWith("https://")) return null;
        var file = Path.Combine(paths.ThumbnailDir, card.Id + "_large.jpg");
        if (Have(file)) return file;
        await Limit.WaitAsync();
        try
        {
            if (File.Exists(file)) return file;
            var url = card.ImageUrl.Replace("/normal/", "/large/");
            byte[] bytes;
            try { bytes = await Http.GetByteArrayAsync(url); }
            catch { bytes = await Http.GetByteArrayAsync(card.ImageUrl); } // fall back to the normal size
            var tmp = file + ".tmp";
            await File.WriteAllBytesAsync(tmp, bytes);
            File.Move(tmp, file, overwrite: true);
            return file;
        }
        catch
        {
            return null;
        }
        finally
        {
            Limit.Release();
        }
    }
}
