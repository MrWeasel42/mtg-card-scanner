using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Globalization;
using Avalonia.Threading;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>A line of the collection.</summary>
public sealed partial class CollectionRow(InventoryItem item, Action changed, ThumbnailCache? pictures = null) : ObservableObject
{
    public InventoryItem Item { get; } = item;
    [ObservableProperty] private bool _isSelected;
    partial void OnIsSelectedChanged(bool value) => changed();

    public string Qty => $"{Item.Qty}×";
    public CardPicture Picture { get; } = new(pictures, item.CardId, item.ImageUrl);
    public bool IsFoil => Item.Finish != "nonfoil";
    public string SetLine => $"{Item.SetCode.ToUpperInvariant()} #{Item.Number}";
    public string Extras => string.Join(" · ", new[]
    {
        Item.Grade, Item.Finish == "nonfoil" ? "" : Item.Finish, Item.Altered ? "altered" : "", Item.Misprint ? "misprint" : "",
        Item.Signed ? Item.SignedBy.Length > 0 ? "signed by " + Item.SignedBy : "signed" : "",
    }.Where(x => x.Length > 0));
    public string Line => $"{Item.SetCode.ToUpperInvariant()} #{Item.Number} · {Item.Condition} · {(Item.Store.Length > 0 ? Item.Store : "no store")} / " +
                          (Item.Location.Length > 0 ? Item.Location : "no location") + (Item.Tags.Count > 0 ? " · " + string.Join(", ", Item.Tags) : "");
    public string Price => Numbers.Dollars(Item.Price);
    public string Total => Item.Qty > 1 && Item.Price is { } p ? Numbers.Dollars(p * Item.Qty) + " total" : "";
}

/// <summary>The collection: every card added from a session, and (signed in) from the phone, web app and machine. Search, filter, sort, change many at once,
/// export. The same page as Collection on the machine's screen.</summary>
public partial class CollectionViewModel : ObservableObject
{
    private const int PageSize = 100;
    private const string Any = "Any";
    private readonly MainViewModel _main;
    private readonly IdentifyViewModel _scan;
    private readonly DispatcherTimer _typing = new() { Interval = TimeSpan.FromMilliseconds(300) };
    private bool _quiet;

    private static readonly (string Text, string Key)[] SortKeys =
        [("Name", "name"), ("Price", "price"), ("Total value", "value"), ("Date added", "added"), ("Set", "set"), ("Quantity", "qty"), ("Rarity", "rarity")];
    private static readonly (string Text, string Key)[] ColorKeys =
        [(Any, ""), ("White", "W"), ("Blue", "U"), ("Black", "B"), ("Red", "R"), ("Green", "G"), ("Colorless", "C"), ("Lands", "L")];
    private const string Leave = "Leave as is";
    public static readonly string[] SortList = [.. SortKeys.Select(k => k.Text)];
    public static readonly string[] ColorList = [.. ColorKeys.Select(k => k.Text)];
    public static readonly string[] RarityList = [Any, "common", "uncommon", "rare", "mythic", "special"];
    public static readonly string[] SpecialList = [Any, "graded", "signed", "altered", "misprint"];
    public static readonly string[] EditSignedList = [Leave, "Signed", "Not signed"];
    public static readonly string[] EditConditions = [Leave, .. RunOptions.Conditions];
    public static readonly string[] EditFinishes = [Leave, "nonfoil", "foil", "etched"];

    public ObservableCollection<CollectionRow> Rows { get; } = [];
    [ObservableProperty] private string _summary = "";
    [ObservableProperty] private string _note = "";
    [ObservableProperty] private bool _isEmpty;
    [ObservableProperty] private string _moreText = "";

    // ---- search, sort, filters
    [ObservableProperty] private string _search = "";
    [ObservableProperty] private string _sort = SortList[0];
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(DirectionText))] private bool _descending;
    [ObservableProperty] private bool _filtersOpen;
    [ObservableProperty] private string? _store = Any;
    [ObservableProperty] private string? _location = Any;
    [ObservableProperty] private string? _finish = Any;
    [ObservableProperty] private string? _condition = Any;
    [ObservableProperty] private string? _tag = Any;
    [ObservableProperty] private string? _language = Any;
    [ObservableProperty] private string? _set = Any;
    [ObservableProperty] private string? _rarity = Any;
    [ObservableProperty] private string? _color = Any;
    [ObservableProperty] private string? _special = Any;
    [ObservableProperty] private string _type = "";
    [ObservableProperty] private string _minPrice = "";
    [ObservableProperty] private string _maxPrice = "";
    [ObservableProperty] private IReadOnlyList<string> _stores = [Any];
    [ObservableProperty] private IReadOnlyList<string> _locations = [Any];
    [ObservableProperty] private IReadOnlyList<string> _finishes = [Any];
    [ObservableProperty] private IReadOnlyList<string> _conditions = [Any];
    [ObservableProperty] private IReadOnlyList<string> _tags = [Any];
    [ObservableProperty] private IReadOnlyList<string> _languages = [Any];
    [ObservableProperty] private IReadOnlyList<string> _sets = [Any];
    public string DirectionText => Descending ? "↓ High to low" : "↑ Low to high";
    private static readonly HashSet<string> FilterProperties =
    [
        nameof(Search), nameof(Sort), nameof(Descending), nameof(Store), nameof(Location), nameof(Finish), nameof(Condition), nameof(Tag),
        nameof(Language), nameof(Set), nameof(Rarity), nameof(Color), nameof(Special), nameof(Type), nameof(MinPrice), nameof(MaxPrice),
    ];

    /// <summary>A list instead of card pictures; remembered.</summary>
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(AsGrid))] private bool _asList;
    public bool AsGrid => !AsList;
    partial void OnAsListChanged(bool value) { _scan.Settings.CollectionAsList = value; _scan.Settings.Save(); }

    // ---- edit panel (blank = leave as is)
    [ObservableProperty] private bool _editOpen;
    [ObservableProperty] private string _editCondition = Leave;
    [ObservableProperty] private string _editFinish = Leave;
    [ObservableProperty] private string? _editStore = "";
    [ObservableProperty] private string? _editLocation = "";
    [ObservableProperty] private string _editQty = "";
    [ObservableProperty] private bool _editStacks;        // some of the lines have several copies: ask how many change
    [ObservableProperty] private bool _editEveryCopy;
    [ObservableProperty] private string _editPrice = "";
    [ObservableProperty] private string _editFactor = "";
    [ObservableProperty] private string _editAddTags = "";
    [ObservableProperty] private string _editRemoveTags = "";
    [ObservableProperty] private string _editSigned = Leave;
    [ObservableProperty] private string _editSignedBy = "";
    [ObservableProperty] private bool _confirmDelete;
    /// <summary>What the open panel was opened for: later clicks in the list don't change it.</summary>
    private InventoryFilter? _editing;
    [ObservableProperty] private string _editTitle = "";
    [ObservableProperty] private IReadOnlyList<string> _editStores = [];
    [ObservableProperty] private IReadOnlyList<string> _editLocations = [];

    public sealed record ExportButton(string Key, string Text);
    public IReadOnlyList<ExportButton> Exports { get; } = [.. CsvExport.CollectionFormats.Select(f => new ExportButton(f.Key, f.Title))];

    public CloudLink Cloud => _main.Cloud;

    public CollectionViewModel(MainViewModel main, IdentifyViewModel scan)
    {
        _main = main;
        _scan = scan;
        _asList = scan.Settings.CollectionAsList;
        _typing.Tick += (_, _) => { _typing.Stop(); Load(); };
    }

    private Inventory Open() => new(_scan.AppPaths.Inventory);

    /// <summary>Runs something on the collection; a problem (say, the file is locked) is shown, not thrown.</summary>
    private void Try(string what, Action<Inventory> work)
    {
        try { using var inv = Open(); work(inv); }
        catch (Exception ex) { Log.Error("Collection: " + what, ex); Note = $"Couldn't {what}: {ex.Message}"; }
    }

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        Note = "";
        EditOpen = false;
        LoadChoices();
        Load();
    }

    /// <summary>Lines came in from the other apps while this page is open. Not while lines are ticked or being edited.</summary>
    internal void CloudChanged()
    {
        if (EditOpen || Picked.Count > 0 || Rows.Count > PageSize) return;
        LoadChoices();
        Load();
    }

    protected override void OnPropertyChanged(PropertyChangedEventArgs e)
    {
        base.OnPropertyChanged(e);
        if (_quiet || e.PropertyName is null || !FilterProperties.Contains(e.PropertyName)) return;
        _typing.Stop();                                      // wait for a pause in the typing
        _typing.Start();
    }

    private static string? Pick(string? value) => string.IsNullOrEmpty(value) || value == Any ? null : value;

    private InventoryFilter Filter() => new()
    {
        Text = Search, Store = Pick(Store), Location = Pick(Location), Finish = Pick(Finish), Condition = Pick(Condition), Tag = Pick(Tag),
        Lang = Pick(Language), Set = Pick(Set)?.Split(' ')[0], Rarity = Pick(Rarity), Special = Pick(Special),
        Color = Pick(Color) is { } c ? ColorKeys.First(k => k.Text == c).Key : null,
        Type = Type.Trim().Length > 0 ? Type.Trim() : null, MinPrice = Numbers.Money(MinPrice), MaxPrice = Numbers.Money(MaxPrice),
    };

    private void LoadChoices() => Try("read the collection", inv =>
    {
        var f = inv.Facets();
        _quiet = true;
        // a new list clears the picked value in its box, so put it back (if it still exists)
        var (st, lo, fi, co, ta, la, se) = (Store, Location, Finish, Condition, Tag, Language, Set);
        static string Keep(string? v, IReadOnlyList<string> list) => v is not null && list.Contains(v) ? v : Any;
        Stores = [Any, .. f.Stores]; Store = Keep(st, Stores);
        Locations = [Any, .. f.Locations]; Location = Keep(lo, Locations);
        Finishes = [Any, .. f.Finishes]; Finish = Keep(fi, Finishes);
        Conditions = [Any, .. f.Conditions]; Condition = Keep(co, Conditions);
        Tags = [Any, .. f.Tags]; Tag = Keep(ta, Tags);
        Languages = [Any, .. f.Langs]; Language = Keep(la, Languages);
        Sets = [Any, .. f.Sets.Select(x => x.ToUpperInvariant() + (SetList.Get(x) is { } s ? $" · {s.Name}" : ""))]; Set = Keep(se, Sets);
        (EditStores, EditLocations) = (f.Stores, f.Locations);
        _quiet = false;
    });

    private void Load(bool more = false) => Try("read the collection", inv =>
    {
        var f = Filter();
        var page = inv.Query(f, SortKeys.First(k => k.Text == (Sort ?? SortList[0])).Key, Descending, PageSize, more ? Rows.Count : 0);
        if (!more) Rows.Clear();
        foreach (var i in page.Items) Rows.Add(new CollectionRow(i, SelectionChanged, _scan.Thumbs));
        var text = $"{page.Lines:N0} lines · {page.Cards:N0} cards · {Numbers.Dollars(page.Value)}";
        if (!f.IsEverything && inv.Query(new(), limit: 1) is var all) text += $"   (matching; the whole collection is {all.Cards:N0} cards, {Numbers.Dollars(all.Value)})";
        if (page.IsClose) text = $"Nothing matches \"{Search.Trim()}\". Showing the closest names: {text}";
        Summary = text;
        MoreText = Rows.Count < page.Lines ? $"Show more ({Rows.Count} of {page.Lines})" : "";
        IsEmpty = Rows.Count == 0;
        SelectionChanged();
    });

    // ---- picking lines
    private List<long> Picked => [.. Rows.Where(r => r.IsSelected).Select(r => r.Item.Id)];
    public string SelectText => Rows.Any(r => r.IsSelected) ? "Select none" : "Select all shown";
    /// <summary>Edits need lines ticked or a filter on, so the whole collection is never changed by accident.</summary>
    public bool CanEdit => Rows.Any(r => r.IsSelected) || (Rows.Count > 0 && !Filter().IsEverything);
    public string EditText => Picked.Count is > 0 and var n ? $"✎ Edit {n} selected" : CanEdit ? "✎ Edit all matching" : "✎ Edit (pick cards)";
    private bool _picking;
    private void SelectionChanged()
    {
        if (_picking) return;
        OnPropertyChanged(nameof(SelectText));
        OnPropertyChanged(nameof(CanEdit));
        OnPropertyChanged(nameof(EditText));
    }

    [RelayCommand]
    private void SelectAll()
    {
        bool on = !Rows.Any(r => r.IsSelected);
        _picking = true;
        foreach (var r in Rows) r.IsSelected = on;
        _picking = false;
        SelectionChanged();
    }

    /// <summary>The ticked lines, else everything the filters show.</summary>
    private InventoryFilter Scope() => Picked is { Count: > 0 } ids ? new InventoryFilter { Ids = ids } : Filter();

    [RelayCommand] private void ShowMore() => Load(more: true);
    [RelayCommand] private void ToggleDirection() => Descending = !Descending;
    [RelayCommand]
    private void ClearFilters()
    {
        _quiet = true;
        Search = Type = MinPrice = MaxPrice = "";
        Store = Location = Finish = Condition = Tag = Language = Set = Rarity = Color = Special = Any;
        _quiet = false;
        Load();
    }

    // ---- changing many lines at once
    [RelayCommand]
    private void OpenEdit()
    {
        if (_typing.IsEnabled) { _typing.Stop(); Load(); }    // a filter just changed: work from what it shows
        if (!CanEdit) return;
        _editing = Scope();
        int lines = 0;
        Try("read the collection", inv => { var page = inv.Query(_editing, limit: 1); lines = page.Lines; EditStacks = page.Cards > page.Lines; });
        EditEveryCopy = _editing.Ids is null;          // cards you ticked: one copy, unless you say every one
        EditTitle = _editing.Ids is null ? $"Edit all {lines:N0} matching lines" : $"Edit {lines:N0} selected line{(lines == 1 ? "" : "s")}";
        EditCondition = EditFinish = EditSigned = Leave;
        EditStore = EditLocation = EditQty = EditPrice = EditFactor = EditAddTags = EditRemoveTags = EditSignedBy = "";
        ConfirmDelete = false;
        Note = "";
        EditOpen = true;
    }

    [RelayCommand] private void CancelEdit() { EditOpen = false; _editing = null; }

    [RelayCommand]
    private void ApplyEdit()
    {
        if (_editing is not { } scope) return;
        static string? Text(string? t) => string.IsNullOrWhiteSpace(t) ? null : t.Trim();
        int? qty = null;
        if (EditQty.Trim().Length > 0)
        {
            if (!int.TryParse(EditQty.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var q)) { Note = "The quantity has to be a whole number."; return; }
            qty = q;
        }
        if (!Numbers.TryMoney(EditPrice, out var price) || !Numbers.TryMoney(EditFactor, out var factor)) { Note = "Prices have to be numbers, like 2.50."; return; }
        var ch = new InventoryChanges
        {
            Condition = EditCondition == Leave ? null : EditCondition, Finish = EditFinish == Leave ? null : EditFinish,
            Store = Text(EditStore), Location = Text(EditLocation), Qty = qty, PriceSet = price, PriceFactor = factor,
            AddTags = EditAddTags.Trim(), RemoveTags = EditRemoveTags.Trim(),
            // a name alone means signed
            Signed = EditSigned == "Not signed" ? false : EditSigned == "Signed" || EditSignedBy.Trim().Length > 0 ? true : null,
            SignedBy = EditSigned == "Not signed" ? "" : EditSignedBy.Trim(),
        };
        if (ch.IsNothing) { Note = "Nothing to change: every box is blank."; return; }
        Try("change them", inv => { int n = inv.Edit(scope, ch, _scan.PriceOf, EditEveryCopy || !EditStacks); Done($"{n:N0} line{(n == 1 ? "" : "s")} changed."); });
    }

    [RelayCommand] private void AskDelete() => ConfirmDelete = true;
    [RelayCommand] private void KeepThem() => ConfirmDelete = false;

    [RelayCommand]
    private void DeleteThem()
    {
        if (_editing is not { } scope || !ConfirmDelete) return;
        Try("delete them", inv => { int n = inv.Delete(scope, EditEveryCopy || !EditStacks); Done($"{n:N0} line{(n == 1 ? "" : "s")} deleted."); });
    }

    private void Done(string said)
    {
        EditOpen = false;
        _editing = null;
        LoadChoices();
        Load();
        Note = said;
    }

    // ---- export
    [RelayCommand]
    private void Export(string format) => Try("export them", inv =>
    {
        var rows = inv.ExportRows(Scope());
        if (rows.Count == 0) { Note = "Nothing to export."; return; }
        var dir = Path.Combine(_scan.AppPaths.ExportsDir, $"{DateTime.Now:yyyy-MM-dd HHmm} collection");
        var file = CsvExport.WriteCollection(rows, dir, format, _scan.Settings.Selling());
        Note = $"Saved {rows.Sum(r => r.Qty):N0} cards to {file}";
        HomeViewModel.OpenFolder(dir);
    });

    [RelayCommand] private void OpenPacks() => _main.ShowPacks();
    [RelayCommand] private void OpenHistory() => _main.ShowHistory();
    [RelayCommand] private void Back() { _typing.Stop(); _main.GoBack(); }
}
