using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Data;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Layout;

namespace CardScanner.App.Views;

public enum SuggestSource { Names, Types }

/// <summary>What picking a suggestion does.</summary>
public enum SuggestMode
{
    /// <summary>The box is only for adding: the pick becomes a new line of <see cref="SuggestBox.Text"/>.</summary>
    AddLine,
    /// <summary>The box shows a comma separated text: the pick replaces the word being typed.</summary>
    CommaList,
    /// <summary>The box shows the text: the pick replaces all of it.</summary>
    Single,
}

/// <summary>A text box that offers card names or card types while you type, like the machine's type-ahead boxes.
/// Arrows and Enter (or a click) pick one. Anything else can still be typed.</summary>
public sealed class SuggestBox : UserControl
{
    public static readonly StyledProperty<string?> TextProperty =
        AvaloniaProperty.Register<SuggestBox, string?>(nameof(Text), "", defaultBindingMode: BindingMode.TwoWay);
    public static readonly StyledProperty<string> WatermarkProperty = AvaloniaProperty.Register<SuggestBox, string>(nameof(Watermark), "");
    public static readonly StyledProperty<SuggestSource> SourceProperty = AvaloniaProperty.Register<SuggestBox, SuggestSource>(nameof(Source));
    public static readonly StyledProperty<SuggestMode> ModeProperty = AvaloniaProperty.Register<SuggestBox, SuggestMode>(nameof(Mode));

    public string? Text { get => GetValue(TextProperty); set => SetValue(TextProperty, value); }
    public string Watermark { get => GetValue(WatermarkProperty); set => SetValue(WatermarkProperty, value); }
    public SuggestSource Source { get => GetValue(SourceProperty); set => SetValue(SourceProperty, value); }
    public SuggestMode Mode { get => GetValue(ModeProperty); set => SetValue(ModeProperty, value); }

    private readonly TextBox _box = new();
    private readonly ListBox _hits = new() { MaxHeight = 280, MinWidth = 260, Classes = { "divs" } };
    private readonly Popup _drop = new() { Placement = PlacementMode.BottomEdgeAlignedLeft, IsLightDismissEnabled = true };
    private bool _setting;

    public SuggestBox()
    {
        _drop.PlacementTarget = _box;
        var frame = new Border { BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(2), Child = _hits };
        frame.Bind(Border.BackgroundProperty, frame.GetResourceObservable("PanelBrush"));
        frame.Bind(Border.BorderBrushProperty, frame.GetResourceObservable("InsetEdgeBrush"));
        _drop.Child = frame;
        Content = new Panel { Children = { _box, _drop } };
        _box.HorizontalAlignment = HorizontalAlignment.Stretch;
        // not TextChanged: that one comes later, when _setting is off again
        _box.PropertyChanged += (_, e) => { if (e.Property == TextBox.TextProperty) Typed(); };
        _box.AddHandler(KeyDownEvent, OnKey, RoutingStrategies.Tunnel);
        _hits.AddHandler(PointerReleasedEvent, (_, _) => { if (_hits.SelectedItem is string s) Pick(s); }, RoutingStrategies.Bubble, true);
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
        if (change.Property == WatermarkProperty) _box.Watermark = Watermark;
        else if (change.Property == TextProperty || change.Property == ModeProperty) ShowText();
    }

    /// <summary>The bound text goes in the box, unless the box is only for adding.</summary>
    private void ShowText()
    {
        if (Mode == SuggestMode.AddLine || (_box.Text ?? "") == (Text ?? "")) return;
        _setting = true;
        _box.Text = Text;
        _setting = false;
        _drop.IsOpen = false;
    }

    /// <summary>What's typed now, and what the list offers (for tests).</summary>
    public string Typing { get => _box.Text ?? ""; set => _box.Text = value; }
    public IReadOnlyList<string> Offered => _drop.IsOpen ? _hits.ItemsSource as IReadOnlyList<string> ?? [] : [];

    private int WordStart => Mode == SuggestMode.CommaList ? Typing.LastIndexOf(',') + 1 : 0;

    private void Typed()
    {
        if (_setting) return;
        if (Mode != SuggestMode.AddLine) SetCurrentValue(TextProperty, Typing);
        var word = Typing[WordStart..].Trim();
        var hits = Source == SuggestSource.Names ? CardWords.FindNames(word) : CardWords.FindTypes(word);
        if (hits.Count == 1 && hits[0].Equals(word, StringComparison.OrdinalIgnoreCase) && Mode != SuggestMode.AddLine) hits = [];   // it's typed out already
        _hits.ItemsSource = hits;
        // Enter picks the first one only where the box has no other use for what was typed
        _hits.SelectedIndex = hits.Count > 0 && Mode == SuggestMode.AddLine ? 0 : -1;
        _drop.IsOpen = hits.Count > 0;
    }

    private void OnKey(object? sender, KeyEventArgs e)
    {
        switch (e.Key)
        {
            case Key.Down when _drop.IsOpen:
                _hits.SelectedIndex = Math.Min(_hits.SelectedIndex + 1, _hits.ItemCount - 1);
                _hits.ScrollIntoView(_hits.SelectedIndex); e.Handled = true; break;
            case Key.Up when _drop.IsOpen:
                _hits.SelectedIndex = Math.Max(_hits.SelectedIndex - 1, 0);
                _hits.ScrollIntoView(_hits.SelectedIndex); e.Handled = true; break;
            case Key.Escape when _drop.IsOpen:
                _drop.IsOpen = false; e.Handled = true; break;
            case Key.Enter when _drop.IsOpen && _hits.SelectedItem is string s:
                Pick(s); e.Handled = true; break;
            case Key.Enter when Mode == SuggestMode.AddLine && Typing.Trim().Length > 0:
                Pick(Typing.Trim()); e.Handled = true; break;       // a name the database doesn't have
        }
    }

    public void Pick(string word)
    {
        if (Mode == SuggestMode.AddLine)
        {
            var before = (Text ?? "").TrimEnd();
            SetCurrentValue(TextProperty, before.Length > 0 ? $"{before}\n{word}" : word);
            _box.Text = "";
        }
        else
        {
            var kept = Typing[..WordStart].TrimEnd();
            _setting = true;
            _box.Text = kept.Length > 0 ? $"{kept} {word}" : word;
            _setting = false;
            SetCurrentValue(TextProperty, Typing);
            _box.CaretIndex = Typing.Length;
        }
        _drop.IsOpen = false;
        _box.Focus();
    }
}
