using System.Text.Json;
using System.Text.Json.Serialization;
using CardScanner.Core;

namespace CardScanner.App.ViewModels;

/// <summary>Where the compare view puts the tags, card info and buttons.</summary>
public enum CompareLayout { Left, Top, Right }

/// <summary>A bin setup saved under a name.</summary>
public sealed class NamedSetup
{
    public string Name { get; set; } = "";
    public CardScanner.Core.Sorting.BinSetup Setup { get; set; } = new();
}

/// <summary>Small per-user preferences, saved as settings.json next to the logs.</summary>
public sealed class UiSettings
{
    [JsonConverter(typeof(JsonStringEnumConverter))]
    public CompareLayout Layout { get; set; } = CompareLayout.Left;

    /// <summary>When the photo can't show foil vs non-foil, call it non-foil instead of asking. Off by default:
    /// those cards go to "Check finish" until the machine's camera can see the foil sheen.</summary>
    public bool AssumeNonFoil { get; set; }

    /// <summary>Listen for the Android scanner app on the local network.</summary>
    public bool PhoneLink { get; set; }

    /// <summary>The bin rules and mode used for the last scan session (the start panel opens with them).</summary>
    public CardScanner.Core.Sorting.BinSetup Bins { get; set; } = new();
    public bool CatalogMode { get; set; } = true;

    /// <summary>Bin setups saved by name ("★ Save these bins as…"), newest first, up to 12. The same list the
    /// machine's touchscreen keeps; the machine also offers these as "★ name (PC)".</summary>
    public List<NamedSetup> SavedSetups { get; set; } = [];

    /// <summary>The Collection page in the menu. Off by default: the Library has the same cards, and this page is for selling
    /// (listing exports, packs and lots).</summary>
    public bool ShowCollection { get; set; }

    /// <summary>Set locks typed on the Card sorter page and not used yet, by mode. The machine keeps the last one used.</summary>
    public Dictionary<string, string> SorterSetLocks { get; set; } = [];

    /// <summary>The version "Not now" was pressed for: it isn't offered in the big banner again, the next one is.</summary>
    public string SkippedUpdate { get; set; } = "";

    /// <summary>The Collection page as a list instead of card pictures.</summary>
    public bool CollectionAsList { get; set; }

    /// <summary>Export formats ticked last time (Finish writes these too).</summary>
    public List<string> ExportFormats { get; set; } = ["ManaBox", "Moxfield"];

    // ---- alerts: a beep on this PC, and messages to the phone (ntfy) or by email ----
    public bool AlertSound { get; set; } = true;
    /// <summary>Which events also send a message: valuable, watch, lot, done.</summary>
    public List<string> NotifyKinds { get; set; } = [];
    public string NotifyNtfy { get; set; } = "";
    public string NotifyEmail { get; set; } = "";
    public string SmtpHost { get; set; } = "";
    public int SmtpPort { get; set; } = 587;
    public bool SmtpStartTls { get; set; } = true;
    public string SmtpUser { get; set; } = "";
    /// <summary>Locked to this Windows user (see <see cref="Secret"/>), never the password itself.</summary>
    public string SmtpPasswordLocked { get; set; } = "";

    internal CardScanner.Core.Alerts.MessageSettings Messages() => new()
    {
        Kinds = [.. NotifyKinds], Ntfy = NotifyNtfy, Email = NotifyEmail, SmtpHost = SmtpHost, SmtpPort = SmtpPort,
        SmtpStartTls = SmtpStartTls, SmtpUser = SmtpUser, SmtpPassword = Secret.Reveal(SmtpPasswordLocked),
    };

    /// <summary>Card lists kept by name, for Card list bins and the watch list.</summary>
    public Dictionary<string, string> CardLists { get; set; } = [];

    /// <summary>Filled in when a session is added to the collection.</summary>
    public string DefaultStore { get; set; } = "";
    public string DefaultLocation { get; set; } = "";

    // ---- prices: whose price a card counts as, and the asking prices of the selling exports ----
    /// <summary>tcgplayer, cardkingdom, cardmarket, manapool or average.</summary>
    public string PriceSource { get; set; } = CardScanner.Core.Prices.PriceBook.Default;
    public List<string> PriceAverageOf { get; set; } = [.. CardScanner.Core.Prices.PriceBook.Sources.Select(s => s.Key)];
    public decimal SellFloor { get; set; } = 0.25m;
    public decimal SellFactor { get; set; } = 1m;
    internal CsvExport.Selling Selling() => new(SellFloor, SellFactor);

    /// <summary>"Dark", "Light" or "System".</summary>
    public string Theme { get; set; } = "Dark";

    /// <summary>Applies a theme name to the running app.</summary>
    public static void ApplyTheme(string theme)
    {
        if (Avalonia.Application.Current is not { } app) return;
        app.RequestedThemeVariant = theme switch
        {
            "Light" => Avalonia.Styling.ThemeVariant.Light,
            "System" => Avalonia.Styling.ThemeVariant.Default,
            _ => Avalonia.Styling.ThemeVariant.Dark,
        };
    }

    [JsonIgnore] private string _path = "";

    public static UiSettings Load(AppPaths paths)
    {
        var path = Path.Combine(paths.Root, "settings.json");
        UiSettings s;
        try { s = File.Exists(path) ? JsonSerializer.Deserialize<UiSettings>(File.ReadAllText(path)) ?? new() : new(); }
        catch (Exception ex) { Log.Error("Read settings", ex); s = new(); }
        s._path = path;
        return s;
    }

    public void Save()
    {
        try { File.WriteAllText(_path, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true })); }
        catch (Exception ex) { Log.Error("Save settings", ex); }
    }
}
