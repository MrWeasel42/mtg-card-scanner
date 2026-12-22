using CardScanner.Core.Collection;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>Something to fill a bin's list or the watch list with: a saved card list, or a deck from the Decks page.</summary>
public sealed record ListChoice(string Text, string? SavedList = null, SavedDeck? Deck = null)
{
    public override string ToString() => Text;
}

/// <summary>A list that is one of the decks: which one, and all of it or only the cards still missing.</summary>
/// <param name="now">deck id, only missing → its name and list as it is now; null when it isn't there</param>
/// <param name="changed">another deck, or another part of it: its list (null = unknown, keep the old one)</param>
public partial class DeckLink(Func<string, bool, (string Name, string List)?> now, Action<string?> changed) : ObservableObject
{
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(IsOn))] private string _id = "";
    [ObservableProperty] private string _name = "";
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(Whole))] private bool _missing;
    private bool _loading;
    public bool IsOn => Id.Length > 0;
    public bool Whole { get => !Missing; set { if (value) Missing = false; } }

    partial void OnMissingChanged(bool value) { if (!_loading) Refill(); }

    public void Load(string id, string name, bool missing)
    {
        _loading = true;
        (Id, Name, Missing) = (id, name, missing);
        _loading = false;
    }

    public void Use(SavedDeck deck)
    {
        Load(deck.Id, deck.Name, false);
        Refill();
    }

    private void Refill() => changed(IsOn ? now(Id, Missing)?.List : null);

    /// <summary>Back to a typed list; the cards stay in it.</summary>
    [RelayCommand]
    private void Remove()
    {
        Load("", "", false);
        changed(null);
    }
}
