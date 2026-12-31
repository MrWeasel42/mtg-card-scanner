using System.Globalization;
using Avalonia;
using Avalonia.Collections;
using Avalonia.Media;
using Avalonia.Platform;
using CardScanner.Core.Collection;

namespace CardScanner.App.ViewModels;

/// <summary>Set symbols from the Keyrune font, the same as setIcon in app/js/cards.js.</summary>
public static class SetSymbols
{
    public static FontFamily Font { get; } = new("avares://MTGCardScanner/Assets/keyrune.ttf#Keyrune, $Default");
    private static readonly Dictionary<string, string> Codes = Load();

    private static Dictionary<string, string> Load()
    {
        using var r = new StreamReader(AssetLoader.Open(new Uri("avares://MTGCardScanner/Assets/keyrune.txt")));
        return r.ReadToEnd().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(l => l.Trim().Split(' '))
            .ToDictionary(p => p[0], p => char.ConvertFromUtf32(int.Parse(p[1], NumberStyles.HexNumber)));
    }

    /// <summary>Unknown codes fall back to their parent set (tokens "tltr", promos "pltr").</summary>
    public static string Of(string code)
    {
        var c = code.ToLowerInvariant();
        return Codes.TryGetValue(c, out var g) || c.Length > 1 && Codes.TryGetValue(c[1..], out g) || c.Length > 3 && Codes.TryGetValue(c[..3], out g) ? g : Codes["default"];
    }
}

/// <summary>A set badge on the Home page: the set's symbol on a medal, gray and dashed until it's earned. Colors as in app.css (.medal).</summary>
public sealed class BadgeTile(SetBadge b, string setName)
{
    /// <summary>"LTR~mainf", what #badge/ of the web app takes.</summary>
    public string Id => b.Code + "~" + b.Key;
    public string SetName => setName;
    public string Name => b.Name;
    public bool Done => b.Done;
    public bool IsSerial => b.Done && b.Key == "serial";
    public string Glyph { get; } = SetSymbols.Of(b.Code);
    public string Count => b.Done ? "Complete" : $"{b.Have:N0} of {b.Need:N0}";
    public double Percent => b.Need == 0 ? 0 : Math.Max(1, 100.0 * b.Have / b.Need);
    public string Tip => $"{setName}. {b.What}: {(b.Done ? "complete" : $"{b.Have:N0} of {b.Need:N0}, {b.Missing:N0} to go")}";

    private static SolidColorBrush Solid(string c) => new(Color.Parse(c));
    private static GradientStops Stops(params string[] colors)
    {
        var s = new GradientStops();
        for (int i = 0; i < colors.Length; i++) s.Add(new GradientStop(Color.Parse(colors[i]), (double)i / (colors.Length - 1)));
        return s;
    }
    private static IBrush Metal(string light, string dark) => new LinearGradientBrush { StartPoint = new RelativePoint(0.15, 0, RelativeUnit.Relative), EndPoint = new RelativePoint(0.85, 1, RelativeUnit.Relative), GradientStops = Stops(light, dark) };

    public IBrush Face => !b.Done ? Solid("#1F94A3B8") : b.Key switch
    {
        "main" => Metal("#7FF0DF", "#129A8C"), "art" => Metal("#A9C1FF", "#4A6FDC"), "show" => Metal("#D9B8FF", "#8A4FD6"), "special" => Metal("#FFC3A1", "#E0603A"),
        "serial" => new ConicGradientBrush { GradientStops = Stops("#FFE08A", "#C98512", "#FFF0B8", "#D99A1C", "#FFE08A", "#B87408", "#FFF0B8", "#D99A1C", "#FFE08A") },
        _ => new ConicGradientBrush { Angle = 20, GradientStops = Stops("#8FF5E4", "#A7C4FF", "#DCB3FF", "#FFB8D2", "#FFE0A0", "#B5F5B0", "#8FF5E4") },
    };
    public IBrush Rim => !b.Done ? Solid("#8094A3B8") : b.Key switch { "mainf" => Solid("#129A8C"), "artf" => Solid("#4A6FDC"), "serial" => Solid("#7A4D00"), _ => Solid("#59FFFFFF") };
    public double RimWidth => !b.Done ? 2 : b.Key is "mainf" or "artf" ? 4 : 3;
    public AvaloniaList<double>? Dashes => b.Done ? null : [2, 2];
    public IBrush Shine { get; } = new RadialGradientBrush { Center = new RelativePoint(0.32, 0.26, RelativeUnit.Relative), GradientOrigin = new RelativePoint(0.32, 0.26, RelativeUnit.Relative), GradientStops = [new GradientStop(Color.Parse("#B0FFFFFF"), 0), new GradientStop(Color.Parse("#00FFFFFF"), 0.75)] };
    public IBrush Glow { get; } = new RadialGradientBrush { GradientStops = [new GradientStop(Color.Parse("#F5B942"), 0.86), new GradientStop(Color.Parse("#00F5B942"), 1)] };
    public IBrush Ink => !b.Done ? Solid("#94A3B8") : b.Key == "serial" ? Solid("#3A2500") : Solid("#0B1224");
    public IBrush CountInk => b.Done ? Solid("#D99A1C") : Solid("#94A3B8");
}
