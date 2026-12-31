using CardScanner.App.ViewModels;
using CardScanner.Core;
using CardScanner.Core.Collection;

namespace CardScanner.App;

/// <summary>Which cards each set badge needs: the web app's own list, fetched at every start, so new sets show up without
/// a new version of this app and both always count the same. Offline it uses the last one, or the one this version came with.</summary>
public sealed class BadgeData
{
    private readonly string _file;
    private readonly HttpClient _http;
    public SetBadges Rules { get; private set; }
    /// <summary>A newer list arrived. On the UI thread.</summary>
    public event Action? Updated;

    public BadgeData(AppPaths paths, HttpClient? http = null)
    {
        _http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        _file = Path.Combine(paths.CacheDir, "setbadges.json");
        Rules = Saved() ?? SetBadges.BuiltIn();
    }

    private SetBadges? Saved()
    {
        try
        {
            // a copy older than this version of the app is behind the list the app came with
            if (!File.Exists(_file) || File.GetLastWriteTimeUtc(_file) < File.GetLastWriteTimeUtc(Environment.ProcessPath ?? "")) return null;
            return new SetBadges(File.ReadAllText(_file));
        }
        catch (Exception ex) { Log.Error("Read setbadges.json", ex); return null; }
    }

    public async Task UpdateAsync()
    {
        try
        {
            var json = await _http.GetStringAsync(WebAppViewModel.Site + "/data/setbadges.json");
            var rules = await Task.Run(() => new SetBadges(json));
            if (rules.Sets < 300) return;                            // not the real list
            Rules = rules;
            Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
            await File.WriteAllTextAsync(_file, json);
            Updated?.Invoke();
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { /* offline: the list it has */ }
        catch (Exception ex) { Log.Error("Set badge list", ex); }
    }
}
