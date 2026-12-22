using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Controls.Templates;
using Avalonia.Data;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;
using CardScanner.Core.Catalog;

namespace CardScanner.App.Views;

/// <summary>
/// Type a set's name or code and pick it from the list (newest sets first), like the machine's set picker. Picked
/// sets show as chips (click one to take it off). <see cref="Codes"/> holds the codes as "MH3, MH2", so the bin
/// rules and the set lock read it like the old text box. Pasting a list of codes and pressing Enter adds them all.
/// </summary>
public sealed class SetPicker : UserControl
{
    public static readonly StyledProperty<string?> CodesProperty =
        AvaloniaProperty.Register<SetPicker, string?>(nameof(Codes), "", defaultBindingMode: BindingMode.TwoWay);

    public static readonly StyledProperty<string> WatermarkProperty =
        AvaloniaProperty.Register<SetPicker, string>(nameof(Watermark), "Type a set name or code (e.g. ravnica, hob)…");

    public string? Codes { get => GetValue(CodesProperty); set => SetValue(CodesProperty, value); }
    public string Watermark { get => GetValue(WatermarkProperty); set => SetValue(WatermarkProperty, value); }

    private readonly WrapPanel _chips = new();
    private readonly TextBox _search = new();
    private readonly ListBox _hits = new() { MaxHeight = 280, MinWidth = 360, Classes = { "divs" } };
    private readonly TextBlock _none = new() { Margin = new Thickness(12, 8), Classes = { "muted" } };
    private readonly Popup _drop = new() { Placement = PlacementMode.BottomEdgeAlignedLeft, IsLightDismissEnabled = true };
    private List<string> _codes = [];

    public SetPicker()
    {
        HorizontalAlignment = HorizontalAlignment.Left;
        _search.Watermark = Watermark;
        _search.Width = 360;
        _search.HorizontalAlignment = HorizontalAlignment.Left;
        _hits.ItemTemplate = new FuncDataTemplate<SetEntry>((s, _) => s is null ? new TextBlock() : Row(s));
        _drop.PlacementTarget = _search;
        var box = new Border
        {
            BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(2),
            Child = new StackPanel { Children = { _hits, _none } },
        };
        Dyn(box, Border.BackgroundProperty, "PanelBrush");
        Dyn(box, Border.BorderBrushProperty, "InsetEdgeBrush");
        _drop.Child = box;

        var years = new WrapPanel { Margin = new Thickness(0, 2, 0, 0) };
        years.Children.Add(new TextBlock { Text = "Add every main set from:", FontSize = 12, VerticalAlignment = VerticalAlignment.Center,
                                           Margin = new Thickness(0, 0, 6, 0), Classes = { "muted" } });
        for (int y = DateTime.Now.Year; y > DateTime.Now.Year - 5; y--)
        {
            int year = y;
            var b = new Button { Content = year.ToString(), FontSize = 12, Padding = new Thickness(8, 2), Margin = new Thickness(0, 0, 6, 0) };
            ToolTip.SetTip(b, $"Adds every core, expansion, Masters and Commander set released in {year}.");
            b.Click += (_, _) => AddYear(year);
            years.Children.Add(b);
        }

        Content = new StackPanel { Spacing = 6, Children = { _chips, _search, years, _drop } };

        _search.TextChanged += (_, _) => Refresh();
        _search.AddHandler(KeyDownEvent, OnSearchKey, RoutingStrategies.Tunnel);
        _hits.AddHandler(PointerReleasedEvent, (_, _) => { if (_hits.SelectedItem is SetEntry s) Pick([s.Code]); }, RoutingStrategies.Bubble, true);
        ShowChips();
    }

    /// <summary>A theme brush that follows Dark / Light.</summary>
    private static void Dyn(Control c, AvaloniaProperty p, string key) => c.Bind(p, c.GetResourceObservable(key));

    private static Control Row(SetEntry s)
    {
        var d = new DockPanel { Margin = new Thickness(4, 2) };
        var right = new TextBlock { Text = s.Code + (s.Year.Length > 0 ? " · " + s.Year : ""), FontSize = 12, Margin = new Thickness(12, 0, 0, 0),
                                    VerticalAlignment = VerticalAlignment.Center, Classes = { "muted" } };
        DockPanel.SetDock(right, Dock.Right);
        d.Children.Add(right);
        d.Children.Add(new TextBlock { Text = s.Name, FontWeight = FontWeight.SemiBold, VerticalAlignment = VerticalAlignment.Center });
        return d;
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == CodesProperty)
        {
            var list = SetList.SplitCodes(Codes);
            if (!list.SequenceEqual(_codes)) { _codes = list; ShowChips(); }
        }
        else if (change.Property == WatermarkProperty) _search.Watermark = Watermark;
    }

    /// <summary>What's typed now (for tests).</summary>
    public string SearchText { get => _search.Text ?? ""; set => _search.Text = value; }
    /// <summary>The sets the list offers now (for tests).</summary>
    public IReadOnlyList<SetEntry> Offered => _hits.ItemsSource as IReadOnlyList<SetEntry> ?? [];

    private string _shownFor = "";
    private void Refresh()
    {
        var q = _shownFor = SearchText.Trim();
        if (q.Length == 0) { _drop.IsOpen = false; return; }
        var hits = SetList.Find(q, _codes);
        _hits.ItemsSource = hits;
        _hits.SelectedIndex = hits.Count > 0 ? 0 : -1;
        _hits.IsVisible = hits.Count > 0;
        _none.IsVisible = hits.Count == 0;
        _none.Text = SetList.All.Count == 0 ? "The card database isn't loaded: type set codes and press Enter."
                   : SetList.SplitCodes(q).Any(c => SetList.Get(c) is not null) ? "Press Enter to add the set codes typed here."
                   : $"No set matches “{q}”.";
        _drop.IsOpen = true;
    }

    private void OnSearchKey(object? sender, KeyEventArgs e)
    {
        switch (e.Key)
        {
            case Key.Down when _drop.IsOpen && _hits.ItemCount > 0:
                _hits.SelectedIndex = Math.Min(_hits.SelectedIndex + 1, _hits.ItemCount - 1);
                _hits.ScrollIntoView(_hits.SelectedIndex); e.Handled = true; break;
            case Key.Up when _drop.IsOpen && _hits.ItemCount > 0:
                _hits.SelectedIndex = Math.Max(_hits.SelectedIndex - 1, 0);
                _hits.ScrollIntoView(_hits.SelectedIndex); e.Handled = true; break;
            case Key.Escape when _drop.IsOpen:
                _drop.IsOpen = false; e.Handled = true; break;
            case Key.Enter or Key.Tab when SearchText.Trim().Length > 0:
                if (e.Key == Key.Tab && !_drop.IsOpen) break;
                Commit(); e.Handled = true; break;
            case Key.Back when SearchText.Length == 0 && _codes.Count > 0:
                Remove(_codes[^1]); e.Handled = true; break;
        }
    }

    /// <summary>Enter: adds the highlighted set; a pasted list of codes ("MH3, MH2") adds every code the database
    /// knows (every code if the database isn't loaded).</summary>
    public void Commit()
    {
        if (SearchText.Trim() != _shownFor) Refresh();                    // (the list follows the text)
        var typed = SetList.SplitCodes(SearchText);
        bool known(string c) => SetList.All.Count == 0 || SetList.Get(c) is not null;
        bool list = typed.Count > 1 && typed.All(known);               // "MH3, MH2" pasted: every one is a set code
        if (!list && _hits.SelectedItem is SetEntry s) { Pick([s.Code]); return; }
        var ok = typed.Where(known).ToList();
        if (ok.Count > 0) Pick(ok);
    }

    private void Pick(IEnumerable<string> codes)
    {
        foreach (var c in codes) if (!_codes.Contains(c, StringComparer.OrdinalIgnoreCase)) _codes.Add(c.ToUpperInvariant());
        Save();
        _search.Text = "";
        _drop.IsOpen = false;
        _search.Focus();
    }

    private void AddYear(int year) => Pick(SetList.MainSetsFrom(year).Select(s => s.Code));

    private void Remove(string code)
    {
        _codes.RemoveAll(c => c.Equals(code, StringComparison.OrdinalIgnoreCase));
        Save();
    }

    private void Save()
    {
        _codes = [.. _codes];
        SetCurrentValue(CodesProperty, string.Join(", ", _codes));
        ShowChips();
    }

    private void ShowChips()
    {
        _chips.Children.Clear();
        _chips.IsVisible = _codes.Count > 0;
        foreach (var code in _codes)
        {
            var set = SetList.Get(code);
            bool unknown = set is null && SetList.All.Count > 0;
            var b = new Button
            {
                Content = code + (set is not null ? " · " + set.Name : unknown ? " ⚠" : "") + "  ✕",
                FontSize = 12, Padding = new Thickness(10, 3), Margin = new Thickness(0, 0, 6, 6), CornerRadius = new CornerRadius(999),
                BorderThickness = new Thickness(1),
            };
            Dyn(b, BorderBrushProperty, unknown ? "WarnTextBrush" : "TealBrush");
            ToolTip.SetTip(b, unknown ? $"{code} isn't a set in the card database. Click to take it off."
                                      : $"{set?.Name ?? code}{(set?.Year is { Length: > 0 } y ? " (" + y + ")" : "")}. Click to take it off.");
            b.Click += (_, _) => Remove(code);
            _chips.Children.Add(b);
        }
    }
}
