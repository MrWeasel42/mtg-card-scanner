using System.Collections.ObjectModel;
using Avalonia.Media.Imaging;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>A picture from the phone that wasn't put on the list: the same card as the one before it, and nobody asked for another copy.</summary>
public sealed class LeftOutCard
{
    public string File { get; set; } = "";
    public string CardId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Print { get; set; } = "";
    /// <summary>The scan it came right after.</summary>
    public string After { get; set; } = "";
    public string Finish { get; set; } = "";
    public string Condition { get; set; } = "";
}

public sealed partial class LeftOutRow(LeftOutCard card) : ObservableObject
{
    public LeftOutCard Card { get; } = card;
    public string Name => Card.Name;
    public string Where => Card.Print + (Card.After.Length > 0 ? $" · right after {Card.After}" : "");
    [ObservableProperty] private Bitmap? _photo;
    [ObservableProperty] [NotifyPropertyChangedFor(nameof(CanAdd))] private bool _adding;
    public bool CanAdd => !Adding;

    internal async Task LoadAsync()
    {
        try { Photo = await Task.Run(() => { using var f = System.IO.File.OpenRead(Card.File); return Bitmap.DecodeToWidth(f, 160); }); }
        catch (Exception) { }                                          // no picture: the name still says it
    }
}

/// <summary>
/// Cards the phone scanned but the list doesn't have, because they were the same as the card before (Eric, Jan 1 2027: decks came out a land or
/// two short, and nothing said so). They are shown with their photo until each one is added or dismissed.
/// </summary>
public partial class IdentifyViewModel
{
    public ObservableCollection<LeftOutRow> LeftOut { get; } = [];
    [ObservableProperty] private string _leftOutText = "";
    public bool HasLeftOut => LeftOut.Count > 0;

    private void ShowLeftOut()
    {
        var want = _session?.LeftOut ?? [];
        foreach (var gone in LeftOut.Where(r => !want.Contains(r.Card)).ToList()) LeftOut.Remove(gone);
        foreach (var c in want.Where(c => LeftOut.All(r => r.Card != c)))
        {
            var row = new LeftOutRow(c);
            LeftOut.Add(row);
            _ = row.LoadAsync();
        }
        LeftOutText = LeftOut.Count == 1 ? "1 card not added: it's the same as the one before it. Two copies? Add it."
                                         : $"{LeftOut.Count} cards not added: each is the same as the one before it. Two copies? Add it.";
        OnPropertyChanged(nameof(HasLeftOut));
    }

    private void LeaveOut(string file, Core.Catalog.CardInfo card, string finish, string condition)
    {
        if (_session is null) { try { File.Delete(file); } catch { } return; }
        _session.LeftOut.Add(new LeftOutCard
        {
            File = Path.GetFullPath(file), CardId = card.Id, Name = card.Name, Print = $"{card.SetCode.ToUpperInvariant()} #{card.CollectorNumber}",
            After = _sessionItems.LastOrDefault()?.ScanLabel ?? "", Finish = finish, Condition = condition,
        });
        LeftOutChanged();
    }

    /// <summary>"Another copy" was tapped right after the phone said "same card again": that's the one that was left out.</summary>
    private void CountedAfterAll(string cardId)
    {
        if (_session?.LeftOut is not { Count: > 0 } left || left[^1] is not { } last || last.CardId != cardId || last.After != _sessionItems.LastOrDefault()?.ScanLabel) return;
        left.RemoveAt(left.Count - 1);
        try { File.Delete(last.File); } catch { }
        LeftOutChanged();
    }

    private void LeftOutChanged() { ShowLeftOut(); SaveSession(); }

    [RelayCommand]
    private void DismissLeftOut(LeftOutRow? row)
    {
        if (row is null || row.Adding || _session?.LeftOut.Remove(row.Card) != true) return;
        LeftOutChanged();                                              // the photo stays in its folder until the 30-day cleanup
    }

    [RelayCommand(AllowConcurrentExecutions = true)]
    private async Task AddLeftOut(LeftOutRow? row)
    {
        if (row is null || row.Adding || _session is not { } session) return;
        if (!File.Exists(row.Card.File)) { ExportText = $"The photo of {row.Name} is gone. Scan the card again to add it."; return; }
        row.Adding = true;
        try
        {
            await GetReadyAsync();
            var item = await ReadLeftOut(row.Card.File);
            if (!ReferenceEquals(_session, session) || !session.LeftOut.Contains(row.Card)) return;
            if (!item.HasResult || item.ShownCard is null) { ExportText = $"Couldn't read the photo of {row.Name}. Scan the card again to add it."; return; }
            (item.FromPhone, item.Copy) = (true, true);
            if (row.Card.Finish.Length > 0 && item.FinishOptions.FirstOrDefault(o => o.Key == row.Card.Finish) is { } picked) item.SetFinish(picked);
            item.PhoneCondition = ResultItemViewModel.ConditionList.FirstOrDefault(c => ResultItemViewModel.ConditionCode(c) == row.Card.Condition);
            Insert(item);
            if (SessionReviewing) AddToSession(item);
            session.LeftOut.Remove(row.Card);
            LeftOutChanged();
            SessionSizeChanged(0);
            UpdateScore();
            ApplyFilter();
            ExportText = $"Added {item.ShownCard.Name} as {item.ScanLabel}.";
        }
        catch (Exception ex) { Log.Error("Add a card that was left out", ex); ExportText = $"Couldn't add {row.Name}: {ex.Message}"; }
        finally { row.Adding = false; }
    }

    /// <summary>Reads a photo again. (Tests put their own here.)</summary>
    internal Func<string, Task<ResultItemViewModel>> ReadLeftOut { get => _readLeftOut ??= f => IdentifyPhonePhotoAsync(f); set => _readLeftOut = value; }
    private Func<string, Task<ResultItemViewModel>>? _readLeftOut;
}
