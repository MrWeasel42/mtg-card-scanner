using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Platform.Storage;
using CardScanner.App.ViewModels;

namespace CardScanner.App.Views;

public partial class TokensView : UserControl
{
    private TokensViewModel? Vm => DataContext as TokensViewModel;

    public TokensView()
    {
        InitializeComponent();
        AddHandler(DragDrop.DragOverEvent, (_, e) => e.DragEffects = Vm?.Open == true && e.Data.Contains(DataFormats.Files) ? DragDropEffects.Copy : DragDropEffects.None);
        AddHandler(DragDrop.DropEvent, OnDrop);
        AddButton.Click += OnAdd;
    }

    private async void OnDrop(object? sender, DragEventArgs e) =>
        await AddAsync(e.Data.GetFiles()?.Select(f => f.TryGetLocalPath()).OfType<string>());

    private async void OnAdd(object? sender, RoutedEventArgs e)
    {
        if (TopLevel.GetTopLevel(this) is not { } top) return;
        var files = await top.StorageProvider.OpenFilePickerAsync(new FilePickerOpenOptions
        {
            Title = "Choose the photos of this pass", AllowMultiple = true,
            FileTypeFilter = [new FilePickerFileType("Photos") { Patterns = [.. IdentifyViewModel.ImageExtensions.Select(x => "*" + x)] }],
        });
        await AddAsync(files.Select(f => f.TryGetLocalPath()).OfType<string>());
    }

    private async Task AddAsync(IEnumerable<string>? paths)
    {
        if (paths is not null && Vm is { } vm) await vm.AddFilesAsync(IdentifyViewModel.Expand(paths).ToList());
    }
}
