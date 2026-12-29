using System.Collections.ObjectModel;
using System.Globalization;
using CardScanner.Core.Collection;
using CardScanner.Core.Sorting;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>A toggle in a bin's rule (a colour, a rarity, a card type).</summary>
public partial class RuleOption : ObservableObject
{
    public string Code { get; }
    public string Text { get; }
    private readonly Action _changed;
    [ObservableProperty] private bool _isOn;
    public RuleOption(string code, string text, Action changed) { Code = code; Text = text; _changed = changed; }
    partial void OnIsOnChanged(bool value) => _changed();
}

/// <summary>Something to fill the bins with: a saved setup, or a preset.</summary>
public sealed record SetupChoice(string Text, string? Saved = null, SortBy? By = null)
{
    public override string ToString() => Text;
}

/// <summary>A one-click fill for a condition's range or letters ("$1 – $5", "2nd copy and later").</summary>
public sealed record RangePreset(string Text, string Min, string Max);

/// <summary>
/// One condition being edited: a bin's own rule, one of its AND conditions, or a condition in an OR group. The
/// same kinds and words as the machine's touchscreen editor (machine/sorter/ui/extras.js).
/// </summary>
public partial class ConditionEditor : ObservableObject
{
    /// <summary>Kinds a bin's own rule can be (Empty = the bin takes nothing).</summary>
    public static readonly (string Text, RuleKind? Kind)[] MainKinds =
    [
        ("Empty (takes nothing)", null), ("Price range", RuleKind.Price), ("Color", RuleKind.Color), ("Name starts with", RuleKind.Letters),
        ("Rarity", RuleKind.Rarity), ("Set", RuleKind.Set), ("Card type", RuleKind.Type), ("Mana value", RuleKind.ManaValue),
        ("Finish (foil / etched)", RuleKind.Foil), ("Release year", RuleKind.Released), ("Set type", RuleKind.SetType),
        ("Format (legal in)", RuleKind.Legal), ("Reserved List", RuleKind.Reserved), ("Language", RuleKind.Language),
        ("Game Changers", RuleKind.GameChanger), ("Banned", RuleKind.Banned), ("Treatment / frame", RuleKind.Treatment),
        ("Rotating soon", RuleKind.Rotation), ("Duplicates", RuleKind.Copies), ("Card list", RuleKind.List),
        ("Overflow (full bins spill here)", RuleKind.Overflow), ("Everything else", RuleKind.Anything), ("Deck list (build a deck)", RuleKind.Deck),
    ];
    public static readonly string[] MainKindList = [.. MainKinds.Select(k => k.Text)];
    /// <summary>AND / OR conditions: no Empty, Deck or Overflow.</summary>
    public static readonly string[] SubKindList = [.. MainKinds.Where(k => k.Kind is not (null or RuleKind.Deck or RuleKind.Overflow)).Select(k => k.Text)];

    private readonly Action _changed;
    private readonly Action<ConditionEditor>? _remove;
    private bool _loading;
    public bool IsMain { get; }
    public string[] KindChoices => IsMain ? MainKindList : SubKindList;

    [ObservableProperty] private string _kind;
    [ObservableProperty] private bool _not;
    [ObservableProperty] private string _minText = "";
    [ObservableProperty] private string _maxText = "";
    [ObservableProperty] private string _letters = "";
    [ObservableProperty] private string _setsText = "";
    [ObservableProperty] private string _subtypesText = "";
    [ObservableProperty] private string _deckText = "";
    [ObservableProperty] private string _deckInfo = "";
    [ObservableProperty] private bool _byName;

    public ObservableCollection<RuleOption> Colors { get; } = [];
    public ObservableCollection<RuleOption> Rarities { get; } = [];
    public ObservableCollection<RuleOption> Types { get; } = [];
    public ObservableCollection<RuleOption> Finishes { get; } = [];
    public ObservableCollection<RuleOption> SetTypes { get; } = [];
    public ObservableCollection<RuleOption> Formats { get; } = [];
    public ObservableCollection<RuleOption> Languages { get; } = [];
    public ObservableCollection<RuleOption> Treatments { get; } = [];

    /// <summary>The list is one of the decks instead of typed.</summary>
    public DeckLink Deck { get; }
    public bool HasDeck => HasCardList && Deck.IsOn;
    public bool HasTypedList => HasCardList && !Deck.IsOn;

    public ConditionEditor(bool isMain, Action changed, Action<ConditionEditor>? remove = null, RuleKind? kind = null, Func<string, bool, (string, string)?>? deckNow = null)
    {
        Deck = new DeckLink(deckNow ?? ((_, _) => null), list =>
        {
            if (list is not null) DeckText = list;
            DeckChanged();
            Changed();
        });
        IsMain = isMain;
        _changed = changed;
        _remove = remove;
        _kind = kind is { } k ? TextOf(k) : isMain ? MainKindList[0] : TextOf(RuleKind.Rarity);
        void Fill(ObservableCollection<RuleOption> list, string[] codes, Func<int, string> text)
        {
            for (int i = 0; i < codes.Length; i++) list.Add(new RuleOption(codes[i], text(i), Changed));
        }
        static string Cap(string x) => char.ToUpperInvariant(x[0]) + x[1..];
        Fill(Colors, BinCondition.ColorCodes, i => BinCondition.ColorNames[i]);
        Fill(Rarities, BinCondition.RarityCodes, i => BinCondition.RarityCodes[i] == "special" ? "Special / bonus" : Cap(BinCondition.RarityCodes[i]));
        Fill(Types, BinCondition.TypeNames, i => BinCondition.TypeNames[i]);
        Fill(Finishes, BinCondition.FinishCodes, i => BinCondition.FinishNames[i]);
        Fill(SetTypes, BinCondition.SetTypeCodes, i => Cap(BinCondition.SetTypeCodes[i].Replace('_', ' ')));
        Fill(Formats, BinCondition.FormatCodes, i => Cap(BinCondition.FormatCodes[i]));
        Fill(Languages, BinCondition.LanguageCodes, i => BinCondition.LanguageNames[i]);
        Fill(Treatments, BinCondition.TreatmentCodes, i => BinCondition.TreatmentNames[i]);
    }

    private static string TextOf(RuleKind k) => MainKinds.First(x => x.Kind == k).Text;
    public RuleKind? KindValue => MainKinds.FirstOrDefault(x => x.Text == Kind).Kind;

    public bool IsEmpty => KindValue is null;
    public bool IsColor => KindValue == RuleKind.Color;
    public bool IsLetters => KindValue == RuleKind.Letters;
    public bool IsSet => KindValue == RuleKind.Set;
    public bool IsType => KindValue == RuleKind.Type;
    public bool IsCopies => KindValue == RuleKind.Copies;
    public bool IsDeck => KindValue == RuleKind.Deck;
    public bool HasCardList => KindValue is RuleKind.List or RuleKind.Deck;
    public bool HasRange => KindValue is RuleKind.Price or RuleKind.ManaValue or RuleKind.Released or RuleKind.Copies;
    /// <summary>The on/off chips for this kind (empty for kinds that have none).</summary>
    public ObservableCollection<RuleOption>? Toggles => KindValue switch
    {
        RuleKind.Color => Colors, RuleKind.Rarity => Rarities, RuleKind.Type => Types, RuleKind.Foil => Finishes,
        RuleKind.SetType => SetTypes, RuleKind.Legal or RuleKind.Banned => Formats, RuleKind.Language => Languages,
        RuleKind.Treatment => Treatments, _ => null,
    };
    public bool HasToggles => Toggles is not null;
    public bool CanNot => KindValue is not (null or RuleKind.Anything or RuleKind.Deck or RuleKind.Overflow);
    public bool AnyName { get => !ByName; set { if (value) ByName = false; } }

    public string MinLabel => KindValue switch
    {
        RuleKind.Price => "From $", RuleKind.ManaValue => "Mana value from", RuleKind.Released => "Released from (year)",
        RuleKind.Copies => "This is copy number, from", _ => "From",
    };
    public string MaxLabel => KindValue switch { RuleKind.Price => "up to $", _ => "to" };
    public IReadOnlyList<RangePreset> Presets => KindValue switch
    {
        RuleKind.Price => [new("Under $0.25", "", "0.25"), new("$0.25 – $1", "0.25", "1"), new("$1 – $5", "1", "5"), new("$5 – $20", "5", "20"),
                           new("$5 and up", "5", ""), new("$20 and up", "20", "")],
        RuleKind.Released => [new("Before 2003 (old frame)", "", "2002"), new("2003 – 2014", "2003", "2014"),
                              new($"2015 – {DateTime.Now.Year - 3}", "2015", $"{DateTime.Now.Year - 3}"),
                              new("Last 3 years", $"{DateTime.Now.Year - 2}", ""), new("This year", $"{DateTime.Now.Year}", "")],
        RuleKind.Copies => [new("First copy only", "", "1"), new("2nd copy and later", "2", ""), new("5th copy and later (keep playsets)", "5", ""),
                            new("Only the 2nd–4th copies", "2", "4")],
        RuleKind.Letters => [new("A – F", "A-F", ""), new("G – M", "G-M", ""), new("N – S", "N-S", ""), new("T – Z", "T-Z", ""),
                             new("Numbers #", "#", "")],
        _ => [],
    };
    public bool HasPresets => Presets.Count > 0;

    /// <summary>A line about what this kind takes, for the kinds with nothing to set (and a few notes).</summary>
    public string Help => KindValue switch
    {
        null => "Nothing goes in this bin: the door stays shut.",
        RuleKind.Price => "Both prices included: a card at exactly the top price stays in this bin.",
        RuleKind.Letters => "First letter of the card's name. # = starts with a number or symbol. Æ counts as A.",
        RuleKind.Set => "Type a set's name or code (the 3–5 letters in the bottom-left corner) and pick it from the list.",
        RuleKind.SetType => "Needs the newer card catalog (Settings → update the catalog).",
        RuleKind.Legal => "Legal in any of the formats picked. Needs the newer card catalog.",
        RuleKind.Reserved => "Cards on the Reserved List. Needs the newer card catalog.",
        RuleKind.Language => "The language of the printing that was identified.",
        RuleKind.GameChanger => "Cards on the Commander Game Changers list (the bracket 3 limit). The list comes with the card catalog.",
        RuleKind.Banned => "Banned in any of the formats picked (from the card catalog).",
        RuleKind.Treatment => "Any of the treatments picked. Great for pulling collector-booster cards out of a box.",
        RuleKind.Rotation => "Standard-legal cards from the oldest Standard sets: the ones that rotate out next. A best guess from the catalog.",
        RuleKind.Copies => "Copy 1 is the first one this session sorts. \"From 2\" catches the second copy onward (a Duplicates bin); \"to 1\" is only first copies.",
        RuleKind.List => "One name per line; quantities are ignored. Takes any card whose name is on the list, as many copies as come.",
        RuleKind.Deck => "Takes the cards the deck still needs, ahead of every other bin, until it has the copies the list asks for; extras carry on to the other bins. Lines with no set named take any printing.",
        RuleKind.Overflow => "Takes cards whose own bin is full (see Lot size below). It never takes cards any other way.",
        RuleKind.Anything => "Takes every card that reached it (bins closer to the feeder get first pick).",
        RuleKind.ManaValue => "Needs the newer card catalog.",
        _ => "",
    };

    partial void OnKindChanged(string value)
    {
        foreach (var p in new[] { nameof(KindValue), nameof(IsEmpty), nameof(IsColor), nameof(IsLetters), nameof(IsSet), nameof(IsType),
                                  nameof(IsCopies), nameof(IsDeck), nameof(HasCardList), nameof(HasDeck), nameof(HasTypedList), nameof(HasRange), nameof(Toggles), nameof(HasToggles),
                                  nameof(CanNot), nameof(MinLabel), nameof(MaxLabel), nameof(Presets), nameof(HasPresets), nameof(Help) })
            OnPropertyChanged(p);
        Changed();
    }
    partial void OnNotChanged(bool value) => Changed();
    partial void OnMinTextChanged(string value) => Changed();
    partial void OnMaxTextChanged(string value) => Changed();
    partial void OnLettersChanged(string value) => Changed();
    partial void OnSetsTextChanged(string value) => Changed();
    partial void OnSubtypesTextChanged(string value) => Changed();
    partial void OnByNameChanged(bool value) { OnPropertyChanged(nameof(AnyName)); Changed(); }
    partial void OnDeckTextChanged(string value)
    {
        var d = DeckList.Parse(value);
        DeckInfo = d.Count == 0 ? "No cards read yet." : $"{DeckList.TotalCards(d)} cards, {d.Count} different lines.";
        Changed();
    }

    private void DeckChanged() { OnPropertyChanged(nameof(HasDeck)); OnPropertyChanged(nameof(HasTypedList)); }

    private void Changed()
    {
        if (!_loading) _changed();
    }

    [RelayCommand]
    private void UsePreset(RangePreset p)
    {
        if (IsLetters) { Letters = p.Min; return; }
        _loading = true;
        MinText = p.Min;
        _loading = false;
        MaxText = p.Max;
    }

    [RelayCommand] private void Remove() => _remove?.Invoke(this);

    private static string Num(decimal? d) => d?.ToString("0.##", CultureInfo.InvariantCulture) ?? "";

    public void Load(BinCondition? c)
    {
        _loading = true;
        Kind = c is null ? (IsMain ? MainKindList[0] : TextOf(RuleKind.Rarity)) : TextOf(c.Kind);
        Not = c?.Not ?? false;
        // Copies are typed as copy numbers (1 = the first copy) but kept as "copies before this one"
        bool copies = c?.Kind == RuleKind.Copies;
        MinText = copies ? Num(c!.Min + 1) : Num(c?.Min);
        MaxText = copies ? Num(c!.Max + 1) : Num(c?.Max);
        Letters = c?.Letters ?? "";
        SetsText = c is null ? "" : string.Join(", ", c.Sets);
        SubtypesText = c is null ? "" : string.Join(", ", c.Types.Where(t => !BinCondition.TypeNames.Contains(t)));
        DeckText = c?.DeckList ?? "";
        Deck.Load(c?.DeckId ?? "", c?.DeckName ?? "", c?.DeckMissing ?? false);
        DeckChanged();
        ByName = c?.DupeBy == "name";
        void Set(ObservableCollection<RuleOption> opts, List<string>? on) { foreach (var o in opts) o.IsOn = on?.Contains(o.Code) == true; }
        Set(Colors, c?.Colors); Set(Rarities, c?.Rarities); Set(Types, c?.Types); Set(Finishes, c?.Finishes);
        Set(SetTypes, c?.SetTypes); Set(Formats, c?.Formats); Set(Languages, c?.Languages); Set(Treatments, c?.Treatments);
        _loading = false;
    }

    /// <summary>Writes this editor's fields into a condition (or a rule). False when the kind is Empty.</summary>
    public bool WriteTo(BinCondition c)
    {
        if (KindValue is not { } kind) return false;
        static decimal? Number(string t) =>
            decimal.TryParse(t.Trim().TrimStart('$'), NumberStyles.Number, CultureInfo.InvariantCulture, out var d) && d >= 0 ? d : null;
        static List<string> On(ObservableCollection<RuleOption> o) => [.. o.Where(x => x.IsOn).Select(x => x.Code)];
        c.Kind = kind;
        c.Not = CanNot && Not;
        c.Min = Number(MinText);
        c.Max = Number(MaxText);
        if (kind == RuleKind.Copies)
        {
            c.Min = c.Min is { } lo && lo > 1 ? lo - 1 : null;
            c.Max = c.Max is { } hi && hi >= 1 ? hi - 1 : null;
        }
        c.Letters = Letters.Trim();
        c.Sets = [.. SetsText.Split([',', ' ', ';', '/', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                             .Select(s => s.ToUpperInvariant()).Distinct()];
        c.Colors = On(Colors);
        c.Rarities = On(Rarities);
        c.Types = [.. On(Types).Concat(SubtypesText.Split([',', ';', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)).Distinct()];
        c.Finishes = On(Finishes);
        c.SetTypes = On(SetTypes);
        c.Formats = On(Formats);
        c.Languages = On(Languages);
        c.Treatments = On(Treatments);
        c.DupeBy = ByName ? "name" : "exact";
        bool list = kind is RuleKind.Deck or RuleKind.List;
        c.DeckList = list ? DeckText : "";
        (c.DeckId, c.DeckName, c.DeckMissing) = list ? (Deck.Id, Deck.Name, Deck.Missing) : ("", "", false);
        return true;
    }

    public BinCondition? ToCondition() => new BinCondition() is var c && WriteTo(c) ? c : null;
}

/// <summary>An OR group: the bin also takes cards that fit every condition in it.</summary>
public partial class OrGroupEditor : ObservableObject
{
    private readonly BinSlot _slot;
    public ObservableCollection<ConditionEditor> Conditions { get; } = [];
    public OrGroupEditor(BinSlot slot) => _slot = slot;

    internal ConditionEditor NewCondition(BinCondition? c = null)
    {
        var e = new ConditionEditor(false, _slot.ConditionChanged, x => { Conditions.Remove(x); if (Conditions.Count == 0) _slot.RemoveGroup(this); else _slot.ConditionChanged(); }, deckNow: _slot.DeckNow);
        e.Load(c);
        return e;
    }

    [RelayCommand]
    private void AddCondition()
    {
        Conditions.Add(NewCondition());
        _slot.ConditionChanged();
    }

    [RelayCommand] private void RemoveGroup() => _slot.RemoveGroup(this);
}

/// <summary>One bin in the picture of the machine, and the rule it's edited with.</summary>
public partial class BinSlot : ObservableObject
{
    private readonly BinEditorViewModel _owner;
    private bool _loading;
    public int Bin { get; }
    public string Title => $"Bin {Bin}";
    /// <summary>Bin 10 only ever exists as the end of the line.</summary>
    public bool CanHaveRule => Bin < BinSetup.MaxBins;

    [ObservableProperty] private bool _isOff;
    [ObservableProperty] private bool _isEnd;
    [ObservableProperty] private bool _isSelected;
    [ObservableProperty] private string _summary = "";
    [ObservableProperty] private string _role = "";

    [ObservableProperty] private string _name = "";
    [ObservableProperty] private bool _exactPrinting;
    [ObservableProperty] private bool _trump;
    [ObservableProperty] private string _limitText = "";
    [ObservableProperty] private bool _showMore;
    /// <summary>The binder or box its cards go to in the collection; blank = where the session goes.</summary>
    [ObservableProperty] private string? _target = "";
    public bool CanHaveTarget => !IsOff;
    partial void OnIsOffChanged(bool value) => OnPropertyChanged(nameof(CanHaveTarget));
    partial void OnTargetChanged(string? value) { if (!_loading) _owner.SlotChanged(); }
    internal void LoadTarget(string name) { _loading = true; Target = name; _loading = false; }

    /// <summary>The bin's own condition (its kind and settings, and NOT).</summary>
    public ConditionEditor Main { get; }
    /// <summary>AND: every one of these must fit as well.</summary>
    public ObservableCollection<ConditionEditor> Also { get; } = [];
    /// <summary>OR: or any one of these groups (each group all of its conditions).</summary>
    public ObservableCollection<OrGroupEditor> OrGroups { get; } = [];

    public bool AnyPrinting { get => !ExactPrinting; set { if (value) ExactPrinting = false; } }
    /// <summary>The rule editor shows (not the end bin).</summary>
    public bool ShowRule => !IsEnd && CanHaveRule;
    /// <summary>AND / OR, priority and lot size make sense for this kind.</summary>
    public bool CanHaveMore => Main.KindValue is not (null or RuleKind.Deck);
    public bool CanCombine => Main.KindValue is not (null or RuleKind.Deck or RuleKind.Overflow);
    public bool HasAlso => Also.Count > 0;
    public bool HasOrGroups => OrGroups.Count > 0;

    public BinSlot(BinEditorViewModel owner, int bin)
    {
        _owner = owner;
        Bin = bin;
        Main = new ConditionEditor(true, MainChanged, deckNow: DeckNow);
    }

    internal (string, string)? DeckNow(string id, bool missing) => _owner.DeckNow?.Invoke(id, missing);

    private void MainChanged()
    {
        OnPropertyChanged(nameof(CanHaveMore));
        OnPropertyChanged(nameof(CanCombine));
        Changed();
    }

    partial void OnNameChanged(string value) => Changed();
    partial void OnTrumpChanged(bool value) => Changed();
    partial void OnLimitTextChanged(string value) => Changed();
    partial void OnExactPrintingChanged(bool value) { OnPropertyChanged(nameof(AnyPrinting)); Changed(); }
    partial void OnIsEndChanged(bool value) => OnPropertyChanged(nameof(ShowRule));

    internal void ConditionChanged()
    {
        OnPropertyChanged(nameof(HasAlso));
        OnPropertyChanged(nameof(HasOrGroups));
        Changed();
    }

    private ConditionEditor NewAnd(BinCondition? c = null)
    {
        var e = new ConditionEditor(false, ConditionChanged, x => { Also.Remove(x); ConditionChanged(); }, deckNow: DeckNow);
        e.Load(c);
        return e;
    }

    [RelayCommand]
    private void AddAnd()
    {
        Also.Add(NewAnd());
        ConditionChanged();
    }

    [RelayCommand]
    private void AddOrGroup()
    {
        var g = new OrGroupEditor(this);
        g.Conditions.Add(g.NewCondition());
        OrGroups.Add(g);
        ConditionChanged();
    }

    internal void RemoveGroup(OrGroupEditor g)
    {
        OrGroups.Remove(g);
        ConditionChanged();
    }

    private void Changed()
    {
        if (_loading) return;
        Refresh();
        _owner.SlotChanged();
    }

    internal void Refresh()
    {
        Summary = IsEnd ? _owner.EndLabel : !CanHaveRule ? "End bin only" : ToRule()?.Label ?? "Empty";
        Role = IsOff ? "off" : IsEnd ? "end of the line" : (Trump ? $"★ priority {_owner.PriorityRank(Bin)} · " : "") + (Bin == 1 ? "first door" : "door");
    }

    public void Load(BinRule? r)
    {
        _loading = true;
        Main.Load(r);
        Name = r?.Name ?? "";
        ExactPrinting = r?.ExactPrinting ?? false;
        Trump = r?.Trump ?? false;
        LimitText = r?.Limit?.ToString(CultureInfo.InvariantCulture) ?? "";
        Also.Clear();
        foreach (var c in r?.Also ?? []) Also.Add(NewAnd(c));
        OrGroups.Clear();
        foreach (var grp in r?.OrGroups ?? [])
        {
            if (grp.Count == 0) continue;
            var g = new OrGroupEditor(this);
            foreach (var c in grp) g.Conditions.Add(g.NewCondition(c));
            OrGroups.Add(g);
        }
        ShowMore = r is not null && (r.Not || r.Trump || r.Limit is > 0 || r.Also.Count > 0 || r.OrGroups.Count > 0);
        _loading = false;
        OnPropertyChanged(nameof(CanHaveMore));
        OnPropertyChanged(nameof(CanCombine));
        OnPropertyChanged(nameof(HasAlso));
        OnPropertyChanged(nameof(HasOrGroups));
        Refresh();
    }

    public BinRule? ToRule()
    {
        var r = new BinRule();
        if (!Main.WriteTo(r)) return null;
        r.Name = Name.Trim();
        r.ExactPrinting = r.Kind == RuleKind.Deck && ExactPrinting;
        if (r.Kind == RuleKind.Deck) return r;
        r.Trump = Trump;
        r.Limit = int.TryParse(LimitText.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) && n > 0 ? n : null;
        if (r.Kind == RuleKind.Overflow) return r;
        r.Also = [.. Also.Select(e => e.ToCondition()).OfType<BinCondition>()];
        r.OrGroups = [.. OrGroups.Select(g => g.Conditions.Select(e => e.ToCondition()).OfType<BinCondition>().ToList()).Where(g => g.Count > 0)];
        return r;
    }
}

/// <summary>One condition's price factor ("Lightly Played × 0.85").</summary>
public partial class ConditionFactor(string condition, Action changed) : ObservableObject
{
    public string Condition { get; } = condition;
    public string Label { get; } = ResultItemViewModel.ConditionCode(condition) + " ×";
    [ObservableProperty] private string _text = "";
    partial void OnTextChanged(string value) => changed();
}

/// <summary>
/// The bin setup as a picture of the machine: 10 bins from the feeder to the end. Click a bin to set what it
/// takes. Used by the Start session panel and the Settings page.
/// </summary>
public partial class BinEditorViewModel : ObservableObject
{
    public static readonly int[] BinCountList = [2, 3, 4, 5, 6, 7, 8, 9, 10];
    public static readonly string[] PresetList = ["Price brackets", "Color", "Card type", "Alphabetical", "Rarity", "Set (keeps your set lists)", "Mana value", "Finish (foil / etched)", "Sift, then sort"];
    private static readonly SortBy[] PresetOf = [SortBy.Price, SortBy.Color, SortBy.Type, SortBy.Alphabet, SortBy.Rarity, SortBy.Set, SortBy.ManaValue, SortBy.Finish, SortBy.Sift];
    public static readonly string[] ThenByList = ["Color", "Alphabetical", "Rarity", "Set", "Card type", "Mana value", "Finish"];
    private static readonly SortBy[] ThenByOf = [SortBy.Color, SortBy.Alphabet, SortBy.Rarity, SortBy.Set, SortBy.Type, SortBy.ManaValue, SortBy.Finish];

    public ObservableCollection<BinSlot> Slots { get; } = [];
    [ObservableProperty] private int _binsInUse = 3;
    [ObservableProperty] private BinSlot? _selected;
    /// <summary>"Sift, then sort": the price that comes out first, and what the rest are sorted by.</summary>
    [ObservableProperty] private string _siftMinText = "10";
    [ObservableProperty] private string _thenBy = ThenByList[0];
    partial void OnSiftMinTextChanged(string value) => SiftChanged();
    partial void OnThenByChanged(string value) => SiftChanged();
    private BinSetup _base = new();
    private bool _loading;
    private UiSettings? _store;

    // ---- run options: the same as on the machine's start screen
    [ObservableProperty] private bool _scanOnly;
    [ObservableProperty] private string _missingPriceText = "";
    [ObservableProperty] private string _alertAboveText = "";
    [ObservableProperty] private bool _conditionPricing;
    [ObservableProperty] private string _defaultCondition = RunOptions.Conditions[0];
    [ObservableProperty] private string _watchText = "";
    [ObservableProperty] private bool _optionsOpen;
    public static readonly string[] ConditionList = RunOptions.Conditions;
    public ObservableCollection<ConditionFactor> Factors { get; } = [];
    partial void OnScanOnlyChanged(bool value) => OptionChanged();
    partial void OnMissingPriceTextChanged(string value) => OptionChanged();
    partial void OnAlertAboveTextChanged(string value) => OptionChanged();
    partial void OnConditionPricingChanged(bool value) => OptionChanged();
    partial void OnDefaultConditionChanged(string value) => OptionChanged();
    partial void OnWatchTextChanged(string value) => OptionChanged();
    private void OptionChanged()
    {
        OnPropertyChanged(nameof(OptionsHeader));
        if (!_loading) Edited();
    }

    /// <summary>What's switched on, so it shows with the panel closed.</summary>
    public string OptionsHeader
    {
        get
        {
            var on = new List<string>();
            if (ScanOnly) on.Add("scan only");
            if (Numbers.Money(MissingPriceText) is { } m) on.Add($"no price = ${Numbers.Text(m)}");
            if (Numbers.Money(AlertAboveText) is { } a) on.Add($"beep from ${Numbers.Text(a)}");
            if (DefaultCondition != RunOptions.Conditions[0]) on.Add($"cards are {ResultItemViewModel.ConditionCode(DefaultCondition)}");
            if (ConditionPricing) on.Add("price by condition");
            if (WatchDeck.IsOn) on.Add($"watching for {WatchDeck.Name}");
            else if (DeckList.Parse(WatchText).Count is > 0 and var w) on.Add($"watching for {w} card{(w == 1 ? "" : "s")}");
            return on.Count == 0 ? "Run options: scan only, prices, condition, beeps, watch list" : "Run options: " + string.Join(" · ", on);
        }
    }

    // ---- the decks and the saved card lists (Settings), for the watch list or a Deck list / Card list bin. A saved list
    // is copied in; a deck stays linked, so the next sort uses it as it is then.
    internal IReadOnlyList<SavedDeck> Decks { get; private set; } = [];
    /// <summary>A deck's name and list as they are now (the app's collection).</summary>
    internal Func<string, bool, (string Name, string List)?>? DeckNow { get; set; }
    public IReadOnlyList<ListChoice> ListChoices { get; private set; } = [];
    public bool HasListChoices => ListChoices.Count > 0;
    public DeckLink WatchDeck { get; }
    [ObservableProperty] private ListChoice? _watchPick;
    [ObservableProperty] private ListChoice? _rulePick;
    partial void OnWatchPickChanged(ListChoice? value) => Fill(value, WatchDeck, text => WatchText = text);
    partial void OnRulePickChanged(ListChoice? value) { if (Selected is { } s) Fill(value, s.Main.Deck, text => s.Main.DeckText = text); }

    private void Fill(ListChoice? pick, DeckLink link, Action<string> typed)
    {
        if (pick?.Deck is { } deck) link.Use(deck);
        else if (pick?.SavedList is { } name && _store?.CardLists.GetValueOrDefault(name) is { } text)
        {
            if (link.IsOn) link.RemoveCommand.Execute(null);
            typed(text);
        }
    }

    internal void SetDecks(IReadOnlyList<SavedDeck> decks)
    {
        Decks = decks;
        RefreshCardLists();
    }

    /// <summary>The saved lists or the decks may have changed.</summary>
    internal void RefreshCardLists()
    {
        WatchPick = RulePick = null;
        ListChoices = [.. Decks.Select(d => new ListChoice($"{d.Name} (deck: {d.Cards} cards, {d.Missing} missing)", Deck: d)),
                       .. (_store?.CardLists.Keys ?? Enumerable.Empty<string>()).Order(StringComparer.OrdinalIgnoreCase).Select(n => new ListChoice($"{n} (saved list)", n))];
        OnPropertyChanged(nameof(ListChoices));
        OnPropertyChanged(nameof(HasListChoices));
    }

    // ---- one dropdown to fill the bins: saved setups ("★ Save these bins as…", the same as on the machine's
    // touchscreen) and the presets. Picking one changes the bins straight away; Undo brings back what was there.
    /// <summary>The saved setups (★), then the presets.</summary>
    public IReadOnlyList<SetupChoice> SetupChoices { get; private set; } = Presets([]);
    /// <summary>What the bins are now; null once they're changed by hand, so the same one can be picked again.</summary>
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(IsSift))] [NotifyPropertyChangedFor(nameof(IsSavedPick))] private SetupChoice? _setupPick;
    [ObservableProperty] private string _saveName = "";
    [ObservableProperty] private string _savedText = "";
    public bool IsSift => SetupPick?.By == SortBy.Sift;
    public bool IsSavedPick => SetupPick?.Saved is not null;
    private bool _picking;                      // the pick only shows what the bins are
    private string _pickedAs = "";              // the bins as the pick made them
    private BinSetup? _before;
    public bool CanUndoPick => _before is not null;

    /// <summary>Where saved setups are kept (the app's settings).</summary>
    public void AttachStore(UiSettings store)
    {
        _store = store;
        RefreshSaved();
        RefreshCardLists();
    }

    private static IReadOnlyList<SetupChoice> Presets(IEnumerable<string> saved) =>
        [.. saved.Select(n => new SetupChoice("★ " + n, n)), .. PresetList.Zip(PresetOf, (text, by) => new SetupChoice(text, null, by))];

    private void RefreshSaved()
    {
        _picking = true;                        // (a new list empties the dropdown)
        SetupChoices = Presets(_store?.SavedSetups.Select(x => x.Name) ?? []);
        OnPropertyChanged(nameof(SetupChoices));
        _picking = false;
        ShowPick();
    }

    private void SetPick(SetupChoice? pick, BinSetup now)
    {
        _picking = true;
        SetupPick = pick;
        _pickedAs = Json(now);
        _picking = false;
    }

    private static string Json(BinSetup s) => System.Text.Json.JsonSerializer.Serialize(s);

    /// <summary>Finds the saved setup or preset the bins are.</summary>
    private void ShowPick()
    {
        var now = ToSetup();
        var json = Json(now);
        var saved = _store?.SavedSetups.FirstOrDefault(x => Json(x.Setup) == json)?.Name;
        SetPick(SetupChoices.FirstOrDefault(c => saved is not null ? c.Saved == saved : c.By == now.By && now.IsPreset()), now);
    }

    private void SetBefore(BinSetup? setup)
    {
        _before = setup;
        OnPropertyChanged(nameof(CanUndoPick));
    }

    /// <summary>Something was changed by hand.</summary>
    private void Edited()
    {
        SetBefore(null);
        if (SetupPick is { } pick)
        {
            var now = ToSetup();
            if (Json(now) != _pickedAs && !(pick.By == now.By && now.IsPreset())) SetPick(null, now);
        }
        Changed?.Invoke();
    }

    partial void OnSetupPickChanged(SetupChoice? value)
    {
        if (_picking || value is null) return;
        var before = ToSetup();
        if (value.Saved is { } name)
        {
            if (_store?.SavedSetups.FirstOrDefault(x => x.Name == name) is not { } x) return;
            Load(x.Setup);
            SaveName = name;
            SavedText = $"Loaded “{name}”.";
        }
        else
        {
            FillFrom(value.By!.Value);
            SavedText = "";
        }
        SetPick(value, ToSetup());
        SetBefore(before);
        Changed?.Invoke();
    }

    private void FillFrom(SortBy by)
    {
        var setup = ToSetup();
        if (Numbers.Money(SiftMinText) is > 0 and var lo) setup.SiftMin = lo;
        setup.ThenBy = ThenByOf[Math.Max(0, Array.IndexOf(ThenByList, ThenBy))];
        setup.ApplyPreset(by);
        Load(setup);
    }

    /// <summary>"Sift, then sort" is on and its price or order changed: fill the bins again.</summary>
    private void SiftChanged()
    {
        if (_loading || SetupPick is not { By: SortBy.Sift } pick) return;
        var (typed, before) = (SiftMinText, _before);
        FillFrom(SortBy.Sift);
        _loading = true;
        SiftMinText = typed;                    // as it's being typed ("2" on the way to "25", "1.")
        _loading = false;
        SetPick(pick, ToSetup());
        SetBefore(before);
        Changed?.Invoke();
    }

    [RelayCommand]
    private void UndoPick()
    {
        if (_before is not { } before) return;
        Load(before);
        SavedText = "";
        Changed?.Invoke();
    }

    [RelayCommand]
    private void SaveAs()
    {
        if (_store is null) return;
        var name = SaveName.Trim();
        if (name.Length == 0) name = "My setup";
        _store.SavedSetups.RemoveAll(s => s.Name == name);
        _store.SavedSetups.Insert(0, new NamedSetup { Name = name, Setup = ToSetup() });
        if (_store.SavedSetups.Count > 12) _store.SavedSetups.RemoveRange(12, _store.SavedSetups.Count - 12);
        _store.Save();
        RefreshSaved();                         // (and it's the one picked now)
        SavedText = $"★ Saved as “{name}”.";
    }

    [RelayCommand]
    private void DeleteSaved()
    {
        if (_store is null || SetupPick?.Saved is not { } name) return;
        _store.SavedSetups.RemoveAll(s => s.Name == name);
        _store.Save();
        RefreshSaved();                         // the bins stay as they are
        SavedText = $"Deleted “{name}”.";
    }

    /// <summary>Raised whenever anything changes (the Settings page shows "not saved yet").</summary>
    public event Action? Changed;

    public BinEditorViewModel()
    {
        WatchDeck = new DeckLink((id, missing) => DeckNow?.Invoke(id, missing), list => { if (list is not null) WatchText = list; OptionChanged(); });
        foreach (var c in RunOptions.Conditions) Factors.Add(new ConditionFactor(c, OptionChanged));
        for (int b = 1; b <= BinSetup.MaxBins; b++) Slots.Add(new BinSlot(this, b));
        Load(new BinSetup());
    }

    public bool SelectedIsOff => Selected?.IsOff == true;

    // ---- the binder or box each bin's cards go to
    private Dictionary<string, string> _binderKinds = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>Binders, boxes and locations to pick from (a new name can be typed too).</summary>
    [ObservableProperty] private IReadOnlyList<string> _binders = [];
    internal void SetBinders(IEnumerable<(string Name, string Kind)> binders)
    {
        _binderKinds = new(StringComparer.OrdinalIgnoreCase);
        foreach (var (name, kind) in binders) _binderKinds.TryAdd(name, kind);
        Binders = [.. _binderKinds.Keys.Order(StringComparer.OrdinalIgnoreCase)];
    }
    internal void ClearTargets() { foreach (var s in Slots) s.LoadTarget(""); Edited(); }

    /// <summary>"1st", "2nd"...: where a ★ priority bin comes among the priority bins (they're tried in bin order).</summary>
    internal string PriorityRank(int bin)
    {
        int n = Slots.Count(x => x.Bin <= bin && x.Bin < Math.Clamp(BinsInUse, 2, BinSetup.MaxBins) && x.Trump);
        return n switch { 1 => "1st", 2 => "2nd", 3 => "3rd", _ => n + "th" };
    }

    /// <summary>The end bin: "Flagged", or "Flagged + everything else" when no bin takes the leftovers.</summary>
    public string EndLabel => BinSorter.EndLabel(ToSetup());

    // ---- "Use this rule in more bins": the bins fill in order
    /// <summary>"Bins 5–6", "Bins 5–8"...: the bins after the selected one, up to the bin before the end.</summary>
    public IReadOnlyList<string> CopyChoices => Selected is { ShowRule: true } s
        ? [.. Enumerable.Range(s.Bin + 1, Math.Max(0, Math.Clamp(BinsInUse, 2, BinSetup.MaxBins) - 1 - s.Bin))
                        .Select(t => t == s.Bin + 1 ? $"Bin {t}" : $"Bins {s.Bin + 1}–{t}")]
        : [];
    public bool CanCopy => CopyChoices.Count > 0;
    [ObservableProperty] private string? _copyThru;

    /// <summary>Copies the selected bin's rule into the next bins (as far as <see cref="CopyThru"/>).</summary>
    [RelayCommand]
    private void CopyRule()
    {
        if (Selected is not { } s) return;
        int k = CopyChoices.ToList().IndexOf(CopyThru ?? "");
        if (k < 0) k = CopyChoices.Count - 1;
        if (k < 0) return;
        var rule = s.ToRule();
        for (int b = s.Bin + 1; b <= s.Bin + 1 + k; b++) Slots[b - 1].Load(rule?.Clone());
        UpdateRoles();
        Edited();
    }

    private void CopyChanged()
    {
        OnPropertyChanged(nameof(CopyChoices));
        OnPropertyChanged(nameof(CanCopy));
        CopyThru = CopyChoices.LastOrDefault();
    }
    public string SelectedHeader => Selected is not { } s ? "" : $"Bin {s.Bin} · {s.Role}";
    public string TurnOnText => Selected is { } s ? $"Use bins 1–{s.Bin}" : "";

    partial void OnSelectedChanged(BinSlot? oldValue, BinSlot? newValue)
    {
        if (oldValue is not null) oldValue.IsSelected = false;
        if (newValue is not null) newValue.IsSelected = true;
        OnPropertyChanged(nameof(SelectedIsOff));
        OnPropertyChanged(nameof(SelectedHeader));
        OnPropertyChanged(nameof(TurnOnText));
        OnPropertyChanged(nameof(CanMoveLeft));
        OnPropertyChanged(nameof(CanMoveRight));
        RulePick = null;
        CopyChanged();
    }

    partial void OnBinsInUseChanged(int oldValue, int newValue)
    {
        if (!_loading)
        {
            // bins filled from a preset are filled again for the new count (prices, letters, rarities re-spread)
            var setup = ToSetup();
            setup.BinsInUse = Math.Clamp(oldValue, 2, BinSetup.MaxBins);
            if (setup.Resize(newValue)) Load(setup);
        }
        UpdateRoles();
        if (!_loading) Edited();
    }

    private void UpdateRoles()
    {
        int n = Math.Clamp(BinsInUse, 2, BinSetup.MaxBins);
        foreach (var s in Slots)
        {
            s.IsOff = s.Bin > n;
            s.IsEnd = s.Bin == n;
            s.Refresh();
        }
        OnPropertyChanged(nameof(SelectedIsOff));
        OnPropertyChanged(nameof(SelectedHeader));
        OnPropertyChanged(nameof(CanMoveLeft));
        OnPropertyChanged(nameof(CanMoveRight));
        CopyChanged();
    }

    [RelayCommand] private void Select(BinSlot? slot) => Selected = slot;

    // ---- moving bins (drag a bin onto another, or the ◀ ▶ buttons): the two bins swap rules
    /// <summary>Bins that have a rule: 1 to the one before the end bin.</summary>
    private bool Movable(int bin) => bin >= 1 && bin < Math.Clamp(BinsInUse, 2, BinSetup.MaxBins);
    public bool CanMoveLeft => Selected is { } s && Movable(s.Bin) && Movable(s.Bin - 1);
    public bool CanMoveRight => Selected is { } s && Movable(s.Bin) && Movable(s.Bin + 1);

    /// <summary>Swaps the rules of two bins (the end bin can't move: it's always Flagged). The moved bin stays selected.</summary>
    public bool Swap(int from, int to)
    {
        if (from == to || !Movable(from) || !Movable(to)) return false;
        BinSlot a = Slots[from - 1], b = Slots[to - 1];
        var ra = a.ToRule()?.Clone();
        var rb = b.ToRule()?.Clone();
        a.Load(rb);
        b.Load(ra);
        var (ta, tb) = (a.Target ?? "", b.Target ?? "");
        a.LoadTarget(tb);
        b.LoadTarget(ta);
        UpdateRoles();
        Selected = b;
        Edited();
        return true;
    }

    [RelayCommand] private void MoveLeft() { if (Selected is { } s) Swap(s.Bin, s.Bin - 1); }
    [RelayCommand] private void MoveRight() { if (Selected is { } s) Swap(s.Bin, s.Bin + 1); }

    [RelayCommand]
    private void TurnOnUpTo()
    {
        if (Selected is { } s) BinsInUse = s.Bin;
    }

    internal void SlotChanged()
    {
        if (_loading) return;
        foreach (var x in Slots) x.Refresh();     // the end bin's label and the ★ priority order follow the other bins
        Edited();
    }

    public void Load(BinSetup setup)
    {
        _loading = true;
        _base = setup.Clone();
        SiftMinText = setup.SiftMin.ToString("0.##", CultureInfo.InvariantCulture);
        ThenBy = ThenByList[Math.Max(0, Array.IndexOf(ThenByOf, setup.ThenBy))];
        ScanOnly = setup.ScanOnly;
        MissingPriceText = Numbers.Text(setup.MissingPrice);
        AlertAboveText = Numbers.Text(setup.AlertAbove);
        ConditionPricing = setup.ConditionPricing;
        DefaultCondition = RunOptions.DefaultCondition(setup);
        WatchText = setup.Watch;
        WatchDeck.Load(setup.WatchDeckId, setup.WatchDeckName, setup.WatchDeckMissing);
        foreach (var f in Factors) f.Text = Numbers.Text(RunOptions.Multiplier(setup, f.Condition));
        WatchPick = null;
        var rules = setup.EffectiveRules();
        BinsInUse = Math.Clamp(setup.BinsInUse, 2, BinSetup.MaxBins);
        foreach (var s in Slots)
        {
            s.Load(s.CanHaveRule ? rules[s.Bin - 1] : null);
            s.LoadTarget(setup.TargetOf(s.Bin)?.Name ?? "");
        }
        UpdateRoles();
        _loading = false;
        Selected ??= Slots[0];
        SetBefore(null);
        ShowPick();
    }

    public BinSetup ToSetup()
    {
        var s = _base.Clone();
        s.BinsInUse = Math.Clamp(BinsInUse, 2, BinSetup.MaxBins);
        s.ScanOnly = ScanOnly;
        s.MissingPrice = Numbers.Money(MissingPriceText);
        s.AlertAbove = Numbers.Money(AlertAboveText);
        s.ConditionPricing = ConditionPricing;
        s.DefaultCondition = DefaultCondition ?? RunOptions.Conditions[0];
        s.Watch = WatchText.Trim();
        (s.WatchDeckId, s.WatchDeckName, s.WatchDeckMissing) = (WatchDeck.Id, WatchDeck.Name, WatchDeck.Missing);
        foreach (var f in Factors)
            if (Numbers.Money(f.Text) is > 0 and var m) s.ConditionMultipliers[f.Condition] = m;
        s.Rules = [.. Slots.Where(x => x.CanHaveRule).Select(x => x.ToRule())];
        s.BinTargets = Slots.Where(x => !string.IsNullOrWhiteSpace(x.Target))
            .ToDictionary(x => x.Bin, x => x.Target!.Trim() is var n ? new BinTarget(n, _binderKinds.GetValueOrDefault(n, "box")) : null!);
        // set lists typed in Set bins are remembered for the Set preset
        var sets = s.Rules.Where(r => r?.Kind == RuleKind.Set).Select(r => string.Join(", ", r!.Sets)).Where(g => g.Length > 0).ToList();
        if (sets.Count > 0) s.SetGroups = sets;
        return s;
    }
}
