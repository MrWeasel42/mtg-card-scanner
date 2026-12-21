using System.Collections.ObjectModel;
using System.Net.Http;
using System.Text.Json;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>One line of the systems check. Status: ok, warn, fail or skip.</summary>
public sealed record CheckRow(string Name, string Status, string Detail, string Fix = "")
{
    public string Icon => Status switch { "ok" => "✅", "warn" => "⚠️", "fail" => "❌", _ => "➖" };
    public bool HasFix => Fix.Length > 0;
    public string FixText => "→ " + Fix;
}

/// <summary>Looks at everything this PC needs, and asks the machine for its own check when it's on the network: what's
/// wrong, and what to do about it.</summary>
public partial class SystemsCheckViewModel : ObservableObject
{
    private static readonly HttpClient SharedHttp = new() { Timeout = TimeSpan.FromSeconds(45) };   // the camera and sensors take a while
    private readonly MainViewModel _main;
    private readonly HttpClient _http;
    public IdentifyViewModel Scan { get; }
    public ObservableCollection<CheckRow> Pc { get; } = [];
    public ObservableCollection<CheckRow> Machine { get; } = [];
    [ObservableProperty] private string _title = "Systems check";
    [ObservableProperty] private bool _hasMachine;

    public SystemsCheckViewModel(MainViewModel main, IdentifyViewModel scan, HttpClient? http = null)
    {
        _main = main;
        Scan = scan;
        _http = http ?? SharedHttp;
    }

    [RelayCommand]
    private async Task Check()
    {
        Title = "Checking everything…";
        Pc.Clear();
        Machine.Clear();
        HasMachine = false;
        foreach (var r in PcRows()) Pc.Add(r);
        var (rows, problem) = await MachineRowsAsync();
        Pc.Add(rows is null ? new CheckRow("Card sorter", "skip", $"not reachable at {Scan.MachineHost} (optional: the PC identifies photos without it){problem}")
                            : new CheckRow("Card sorter", "ok", $"answers at {Scan.MachineHost}"));
        foreach (var r in rows ?? []) Machine.Add(r);
        HasMachine = Machine.Count > 0;
        int fails = Pc.Concat(Machine).Count(r => r.Status == "fail");
        Title = fails > 0 ? $"{fails} problem{(fails == 1 ? "" : "s")}"
              : Pc.Concat(Machine).Any(r => r.Status == "warn") ? "Works, with warnings" : "All good";
    }

    private IEnumerable<CheckRow> PcRows()
    {
        yield return new CheckRow("App", "ok", $"v{MainViewModel.AppVersion}" + (_main.AppUpdateText is null ? "" : " · an update is waiting (button in the top right)"));
        CheckRow storage;
        try
        {
            double gb = new DriveInfo(Path.GetFullPath(Scan.AppPaths.Root)).AvailableFreeSpace / 1e9;
            storage = new CheckRow("Storage", gb >= 2 ? "ok" : gb >= 0.5 ? "warn" : "fail", $"{gb:0.0} GB free",
                                   gb < 2 ? "Delete old sessions (Session history) to make room." : "");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { storage = new CheckRow("Storage", "fail", ex.Message); }
        yield return storage;
        yield return Scan.ReaderReady
            ? new CheckRow("Card reader", _main.UpdateAvailable ? "warn" : "ok", _main.CatalogText, _main.UpdateAvailable ? "New cards are out: update the database (button in the top right)." : "")
            : new CheckRow("Card reader", "fail", "the card database isn't loaded", "Restart the app; it downloads the database again if it's damaged.");
        yield return !Scan.PhoneLinkOn ? new CheckRow("Phone link", "skip", "off (Settings turns it on for the phone app and the machine)")
            : PhoneLink.Instance.IsRunning ? new CheckRow("Phone link", "ok", Scan.PhoneLinkStatus)
            : new CheckRow("Phone link", "fail", Scan.PhoneLinkStatus, "Settings: turn Phone link off and on again.");
    }

    private async Task<(List<CheckRow>? Rows, string Problem)> MachineRowsAsync()
    {
        try
        {
            using var doc = JsonDocument.Parse(await _http.GetStringAsync($"http://{Scan.MachineHost}:8080/api/systems-check"));
            string S(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
            return ([.. doc.RootElement.GetProperty("checks").EnumerateArray().Select(c => new CheckRow(S(c, "name"), S(c, "status"), S(c, "detail"), S(c, "fix")))], "");
        }
        catch (HttpRequestException ex) when (ex.StatusCode is not null) { return (null, " · it answered with an error; its software may need an update"); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException) { return (null, ""); }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { return (null, " · it gave an answer this app doesn't understand"); }
    }

    [RelayCommand] private void Back() => _main.GoBack();
}
