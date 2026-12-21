using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.VisualTree;
using CardScanner.App.ViewModels;

namespace CardScanner.App.Views;

public partial class BinEditorView : UserControl
{
    private const string BinFormat = "schmidt-tcg/bin";
    private BinSlot? _pressed;
    private Point _pressedAt;
    private bool _dragging;

    public BinEditorView()
    {
        InitializeComponent();
        // Drag a bin onto another to swap them. Bins are buttons, so listen to handled events too.
        BinRow.AddHandler(PointerPressedEvent, OnPressed, RoutingStrategies.Tunnel, true);
        BinRow.AddHandler(PointerMovedEvent, OnMoved, RoutingStrategies.Tunnel, true);
        BinRow.AddHandler(PointerReleasedEvent, (_, _) => _pressed = null, RoutingStrategies.Tunnel, true);
        BinRow.AddHandler(DragDrop.DragOverEvent, OnDragOver);
        BinRow.AddHandler(DragDrop.DropEvent, OnDrop);
    }

    private static BinSlot? SlotAt(object? source) =>
        (source as Visual)?.FindAncestorOfType<Button>(includeSelf: true)?.DataContext as BinSlot;

    private void OnPressed(object? sender, PointerPressedEventArgs e)
    {
        if (!e.GetCurrentPoint(this).Properties.IsLeftButtonPressed) return;
        _pressed = SlotAt(e.Source);
        _pressedAt = e.GetPosition(this);
    }

    private async void OnMoved(object? sender, PointerEventArgs e)
    {
        if (_pressed is not { } slot || _dragging || DataContext is not BinEditorViewModel) return;
        var d = e.GetPosition(this) - _pressedAt;
        if (Math.Abs(d.X) < 8 && Math.Abs(d.Y) < 8) return;
        _dragging = true;
        _pressed = null;
        try
        {
            var data = new DataObject();
            data.Set(BinFormat, slot.Bin.ToString());
            await DragDrop.DoDragDrop(e, data, DragDropEffects.Move);
        }
        finally { _dragging = false; }
    }

    private void OnDragOver(object? sender, DragEventArgs e) =>
        e.DragEffects = e.Data.Contains(BinFormat) && SlotAt(e.Source) is not null ? DragDropEffects.Move : DragDropEffects.None;

    private void OnDrop(object? sender, DragEventArgs e)
    {
        if (DataContext is not BinEditorViewModel vm || SlotAt(e.Source) is not { } to) return;
        if (e.Data.Get(BinFormat) is string s && int.TryParse(s, out int from)) vm.Swap(from, to.Bin);
    }
}
