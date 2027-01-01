using Avalonia;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using CardScanner.Core.Catalog;
using CardScanner.Core.Vision;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>
/// The big side-by-side view: your photo next to one candidate printing, with a zoom on the
/// bottom of both cards (collector line, List symbol, copyright line) and arrows to flip
/// through the other candidates.
/// </summary>
public partial class CompareViewModel : ObservableObject
{
    /// <summary>The bottom slice shown by "Bottom of card": the last 30% of the card.</summary>
    private const double BottomFraction = 0.30;

    private readonly Action _close;
    private readonly Action<CompareViewModel> _advance;
    private readonly Func<CompareViewModel, Task>? _flip;
    public ResultItemViewModel Item { get; }

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Title), nameof(Subtitle), nameof(Extra), nameof(Rarity), nameof(HasRarity), nameof(RarityBackground), nameof(RarityForeground), nameof(RarityBorder), nameof(Counter), nameof(RightShown), nameof(IsChosen), nameof(Text),
        nameof(SymbolPhoto), nameof(SymbolReference), nameof(HasSymbol), nameof(BottomPhoto), nameof(BottomReference), nameof(HasBottom))]
    private CandidateViewModel _candidate;

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(LeftShown), nameof(RightShown), nameof(ZoomLabel))]
    private bool _bottomOnly;

    /// <param name="advance">Called after the card is marked (or skipped): moves on to the next card
    /// still waiting in the queue, or closes the view when there's none.</param>
    public CompareViewModel(ResultItemViewModel item, CandidateViewModel candidate, Action close,
        Action<CompareViewModel> advance, bool bottomOnly = false, string queueText = "",
        Func<CompareViewModel, Task>? flip = null, Action<CompareViewModel>? back = null,
        CompareLayout layout = CompareLayout.Left, Action<CompareLayout>? saveLayout = null,
        Func<string, CardText?>? textOf = null)
    {
        _flip = flip;
        _textOf = textOf;
        _back = back;
        _layout = layout;
        _saveLayout = saveLayout;
        Item = item;
        _candidate = candidate;
        _close = close;
        _advance = advance;
        _bottomOnly = bottomOnly;
        QueueText = queueText;
    }

    /// <summary>e.g. "12 cards left to verify".</summary>
    public string QueueText { get; }
    public string PhotoName => Item.ScanLabel;

    // ---- Layout: info + buttons in a panel on the left (default), on the right, or across the top ----
    private readonly Action<CompareLayout>? _saveLayout;
    public IReadOnlyList<string> LayoutOptions => LayoutList;
    private static readonly IReadOnlyList<string> LayoutList = ["Panel on the left", "Panel on the right", "Tags on top"];

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(IsTopLayout), nameof(IsPanelLayout), nameof(PanelColumn), nameof(LayoutChoice))]
    private CompareLayout _layout;

    partial void OnLayoutChanged(CompareLayout value) => _saveLayout?.Invoke(value);

    public bool IsTopLayout => Layout == CompareLayout.Top;
    public bool IsPanelLayout => !IsTopLayout;
    public int PanelColumn => Layout == CompareLayout.Right ? 2 : 0;
    public string LayoutChoice
    {
        get => LayoutList[Layout switch { CompareLayout.Right => 1, CompareLayout.Top => 2, _ => 0 }];
        set => Layout = Array.IndexOf(LayoutList.ToArray(), value) switch { 1 => CompareLayout.Right, 2 => CompareLayout.Top, _ => CompareLayout.Left };
    }

    // ---- Last card: back to the previous card to fix a mis-click ----
    private readonly Action<CompareViewModel>? _back;
    public bool CanGoBack => _back is not null;

    [RelayCommand]
    private void LastCard() => _back?.Invoke(this);

    // ---- Rules text and rulings of the printing shown (R), and the list of keys (?) ----
    private readonly Func<string, CardText?>? _textOf;
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(Text))] private bool _showText;
    [ObservableProperty] private bool _showKeys;
    public CardTextView? Text => ShowText ? new CardTextView(_textOf?.Invoke(Candidate.Card.Id), Candidate.Name) : null;
    [RelayCommand] private void ToggleText() { ShowKeys = false; ShowText = !ShowText; }
    [RelayCommand] private void ToggleKeys() => ShowKeys = !ShowKeys;

    public sealed record Shortcut(string Key, string Does);
    public static IReadOnlyList<Shortcut> Shortcuts { get; } =
    [
        new("Enter", "✓ This is the one"), new("← →", "Previous / next option"), new("Backspace", "Last card"), new("S", "Skip card"),
        new("U", "Undo the last answer"), new("Delete", "Remove the card from this scan (U puts it back)"), new("F", "Card was upside down: identify it again turned"), new("Z", "Zoom on the bottom of both cards"),
        new("M", "Magnifier on / off"), new("R", "Rules text and rulings"), new("?", "This list"), new("Esc", "Close"),
    ];

    public string Title => Candidate.Name;
    public string Subtitle => Candidate.SetLabel;
    public string Extra => Candidate.Extra;
    public string Rarity => Candidate.Rarity;
    public bool HasRarity => Candidate.HasRarity;
    public Avalonia.Media.IBrush RarityBackground => Candidate.RarityBackground;
    public Avalonia.Media.IBrush RarityForeground => Candidate.RarityForeground;
    public Avalonia.Media.IBrush RarityBorder => Candidate.RarityBorder;
    public string Counter => $"Option {Candidate.Rank} of {Item.Candidates.Count}";
    public bool IsChosen => Candidate.IsChosen;
    public string ZoomLabel => BottomOnly ? "🔍 Show whole card" : "🔍 Zoom: bottom of card";

    public IImage? LeftShown => Shown(Item.FullImage);
    public IImage? RightShown => Shown(Candidate.FullImage);

    private IImage? Shown(Bitmap? full)
    {
        if (full is null || !BottomOnly) return full;
        var size = full.PixelSize;
        int top = (int)(size.Height * (1 - BottomFraction));
        return new CroppedBitmap(full, new PixelRect(0, top, size.Width, size.Height - top));
    }

    // ---- Close-ups in the side panel: the same spot on your photo and on the printing shown ----
    public IImage? SymbolPhoto => CloseUp(Item.FullImage, CardRegions.Symbol(Candidate.Card));
    public IImage? SymbolReference => CloseUp(Candidate.FullImage, CardRegions.Symbol(Candidate.Card));
    public bool HasSymbol => SymbolPhoto is not null || SymbolReference is not null;
    public IImage? BottomPhoto => CloseUp(Item.FullImage, CardRegions.BottomLine(Candidate.Card));
    public IImage? BottomReference => CloseUp(Candidate.FullImage, CardRegions.BottomLine(Candidate.Card));
    public bool HasBottom => BottomPhoto is not null || BottomReference is not null;

    private static IImage? CloseUp(Bitmap? full, OpenCvSharp.Rect2d? where)
    {
        if (full is null || where is not { } r) return null;
        var size = full.PixelSize;
        return new CroppedBitmap(full, new PixelRect((int)(r.X * size.Width), (int)(r.Y * size.Height),
            Math.Max(1, (int)(r.Width * size.Width)), Math.Max(1, (int)(r.Height * size.Height))));
    }

    [RelayCommand] private void ToggleZoom() => BottomOnly = !BottomOnly;

    [RelayCommand]
    private void Next() => Move(+1);

    [RelayCommand]
    private void Previous() => Move(-1);

    /// <summary>More printings were added to the list.</summary>
    internal void MoreOptions() => OnPropertyChanged(nameof(Counter));

    private void Move(int step)
    {
        var list = Item.Candidates;
        int i = list.IndexOf(Candidate);
        Candidate = list[(i + step + list.Count) % list.Count];
    }

    [RelayCommand]
    private void PickThis()
    {
        Item.Choose(Candidate);
        _advance(this);
    }

    /// <summary>Right card, but none of the listed printings is the one.</summary>
    [RelayCommand]
    private void NameOnly()
    {
        Item.Choose(null, Verdict.NameOnly);
        _advance(this);
    }

    [RelayCommand]
    private void WrongCard() => Item.OpenFind();

    /// <summary>It's a wrong card, and the right one can't be found.</summary>
    internal void MarkWrong()
    {
        Item.Choose(null);
        _advance(this);
    }

    /// <summary>The card was searched for: its printings are the options now.</summary>
    internal void ShowTop() { if (Item.Top is { } top) { Candidate = top; MoreOptions(); } }

    /// <summary>Looking at an option's picture that just arrived.</summary>
    internal void PictureCame(CandidateViewModel vm)
    {
        if (vm != Candidate) return;
        foreach (var p in new[] { nameof(RightShown), nameof(SymbolReference), nameof(HasSymbol), nameof(BottomReference), nameof(HasBottom) }) OnPropertyChanged(p);
    }

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(FlipLabel))]
    private bool _isFlipping;

    public string FlipLabel => IsFlipping ? "↻ Flipping…" : "↻ Flip card";
    public bool CanFlip => _flip is not null && Item.CanFlip;

    /// <summary>Card upside down? Identify it again turned around, staying in this view.</summary>
    [RelayCommand]
    private async Task Flip()
    {
        if (_flip is null || IsFlipping) return;
        IsFlipping = true;
        try { await _flip(this); }
        finally { IsFlipping = false; }
    }

    /// <summary>Leave this card unmarked and look at the next one.</summary>
    [RelayCommand]
    private void Skip() { Item.CloseFind(); _advance(this); }

    [RelayCommand]
    private void Close() => _close();
}

/// <summary>A card's text as the review screen shows it.</summary>
public sealed class CardTextView(CardText? text, string name)
{
    public string Name => text?.Name ?? name;
    public string Line => text is null ? "" : string.Join("   ", new[] { text.TypeLine, text.ManaCost, text.Stats }.Where(x => x.Length > 0));
    public string Rules => text is null ? "The card database on this PC has no rules text for this card." : text.OracleText.Length > 0 ? text.OracleText : "No rules text.";
    public string RulingsTitle => text is null ? "" : text.Rulings.Count == 0 ? "No rulings." : $"Rulings ({text.Rulings.Count})";
    public IReadOnlyList<Ruling> Rulings => text?.Rulings ?? [];
}
