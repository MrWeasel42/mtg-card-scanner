using System.Collections.ObjectModel;
using System.Globalization;
using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

public sealed record PackRow(string Title, IReadOnlyList<string> Cards);

/// <summary>Packs &amp; lots: random packs or bulk lots from the collection, as a pick list with where each card is. The
/// same page as on the machine's screen.</summary>
public partial class PacksViewModel(MainViewModel main, IdentifyViewModel scan) : ObservableObject
{
    public const int MaxPacks = 200;
    private const string Any = "Any";
    [ObservableProperty] private string _packs = "10";
    [ObservableProperty] private string _commons = "10";
    [ObservableProperty] private string _uncommons = "3";
    [ObservableProperty] private string _rares = "1";
    [ObservableProperty] private string _anyRarity = "0";
    [ObservableProperty] private string? _tag = Any;
    [ObservableProperty] private string? _location = Any;
    [ObservableProperty] private IReadOnlyList<string> _tags = [Any];
    [ObservableProperty] private IReadOnlyList<string> _locations = [Any];
    [ObservableProperty] private string _note = "";
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(HasResult))] private PackResult? _result;
    public bool HasResult => Result is { Packs: var p } && p.Any(x => x.Cards.Count > 0);
    public ObservableCollection<PackRow> Rows { get; } = [];

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh() => Try("read the collection", inv =>
    {
        Note = "";
        var f = inv.Facets();
        var (tag, location) = (Tag, Location);               // a new list clears the picked value in its box
        Tags = [Any, .. f.Tags]; Tag = tag is not null && Tags.Contains(tag) ? tag : Any;
        Locations = [Any, .. f.Locations]; Location = location is not null && Locations.Contains(location) ? location : Any;
    });

    private void Try(string what, Action<Inventory> work)
    {
        try { using var inv = new Inventory(scan.AppPaths.Inventory); work(inv); }
        catch (Exception ex) { Log.Error("Packs: " + what, ex); Note = $"Couldn't {what}: {ex.Message}"; }
    }

    private static string? Pick(string? v) => string.IsNullOrEmpty(v) || v == Any ? null : v;
    private static int? Count(string text) =>
        text.Trim().Length == 0 ? 0 : int.TryParse(text.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n <= 1000 ? n : null;

    [RelayCommand]
    private void Build()
    {
        if (Count(Packs) is not (> 0 and <= MaxPacks and var packs)) { Note = $"Packs has to be a number from 1 to {MaxPacks}."; return; }
        if (Count(Commons) is not { } c || Count(Uncommons) is not { } u || Count(Rares) is not { } r || Count(AnyRarity) is not { } a)
        { Note = "Cards per pack have to be whole numbers."; return; }
        if (c + u + r + a == 0) { Note = "Say how many cards go in a pack."; return; }
        Try("build the packs", inv => Show(PackBuilder.Build(
            inv.PackLines(new InventoryFilter { Tag = Pick(Tag), Location = Pick(Location) }), packs, new PackRecipe(c, u, r, a))));
    }

    private void Show(PackResult made)
    {
        Result = made;
        Rows.Clear();
        foreach (var p in made.Packs.Where(p => p.Cards.Count > 0))
            Rows.Add(new PackRow($"Pack {p.Number} · {p.Cards.Count} cards · {Numbers.Dollars(p.Value)}",
                [.. p.Cards.Select(x => $"{x.Name}  ·  {x.Set.ToUpperInvariant()} #{x.Number}  ·  {(x.Location.Length > 0 ? x.Location : "no location")}")]));
        Note = !HasResult ? "No cards match. Add cards to the collection from Session history first, or pick another tag or location."
             : made.Short.Count > 0 ? "Not enough cards for every pack: short " + string.Join(", ", made.Short.Select(s => $"{s.Value} {(s.Key == "any" ? "of any rarity" : s.Key)}")) + "."
             : "";
    }

    [RelayCommand]
    private void Export()
    {
        if (Result is not { } made || !HasResult) return;
        try
        {
            var dir = Path.Combine(scan.AppPaths.ExportsDir, $"{DateTime.Now:yyyy-MM-dd HHmm} packs");
            var file = CsvExport.WritePacks(made, dir);
            Note = $"Saved the pick list to {file}";
            HomeViewModel.OpenFolder(dir);
        }
        catch (Exception ex) { Log.Error("Packs export", ex); Note = "Couldn't save the pick list: " + ex.Message; }
    }

    [RelayCommand] private void Back() => main.GoBack();
}
