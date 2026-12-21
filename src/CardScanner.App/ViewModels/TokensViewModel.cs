using System.Collections.ObjectModel;
using System.Text.Json;
using Avalonia.Media.Imaging;
using CardScanner.Core.Catalog;
using CardScanner.Core.Collection;
using CardScanner.Core.Recognition;
using CardScanner.Core.Sorting;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;

namespace CardScanner.App.ViewModels;

/// <summary>A token session as it is kept in its folder (tokens.json) until its pairs are saved, and after.</summary>
public sealed class TokenRecord
{
    public const string FileName = "tokens.json";
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public DateTime Started { get; set; }
    public int Pass { get; set; } = 1;
    /// <summary>Pass 2 comes in the opposite order (the whole stack was turned over).</summary>
    public bool Reversed { get; set; }
    public List<TokenScan> Scans { get; set; } = [];
}

/// <summary>One token in the list: its two sides and what it was taken for.</summary>
public sealed class TokenRow(TokenPair pair, CardInfo? card, Func<TokenScan?, Bitmap?> picture)
{
    public sealed record Printing(TokenRow Row, CardInfo Card, bool Chosen)
    {
        public string Text => (Chosen ? "✓ " : "") + $"{Card.SetCode.ToUpperInvariant()} #{Card.CollectorNumber}";
    }

    public TokenPair Pair { get; } = pair;
    public CardInfo? Card { get; } = card;
    private readonly Lazy<Bitmap?> _first = new(() => picture(pair.First)), _second = new(() => picture(pair.Second));
    public Bitmap? FirstPicture => _first.Value;
    public Bitmap? SecondPicture => _second.Value;
    public string Title => $"#{Pair.Position}  " + (Card is null ? "No token matched" : $"{Card.Name} · {Card.SetCode.ToUpperInvariant()} #{Card.CollectorNumber}");
    public string Text => $"{(IsSure ? "✓" : "⚑")} {Side(Pair.First)} + {Side(Pair.Second)}: {Pair.Reason}";
    private static string Side(TokenScan? s) => s?.Read.Kind switch
    {
        TokenKind.Face => "token", TokenKind.MagicBack => "Magic back", TokenKind.AdBack => "ad back", TokenKind.Unknown => "not recognized", _ => "missing",
    };
    public bool IsSure => Pair.Status == TokenStatus.Sure && Card is not null;
    public bool IsSingle => Pair.Mode == TokenMode.Single;
    public bool IsDouble => Pair.Mode == TokenMode.Double;
    public bool IsAd => Pair.Mode == TokenMode.Ad;
    public bool HasFirst => Pair.First is not null;
    public bool HasSecond => Pair.Second is not null;
    public bool HasBoth => HasFirst && HasSecond;
    public bool HasOthers => Pair.Others.Count > 0;
    public IReadOnlyList<Printing> Printings =>
        Card is null ? [] : [new(this, Card, true), .. Pair.Others.Where(o => o.Id != Card.Id).Select(o => new Printing(this, o.Card, false))];
}

/// <summary>Token mode: scan the stack, flip it, scan it again; the two sides are paired by their order. Saving writes a
/// normal session, so History can add it to the collection, export it or label it.</summary>
public partial class TokensViewModel(MainViewModel main, IdentifyViewModel scan) : ObservableObject
{
    private static readonly JsonSerializerOptions Json = new() { IgnoreReadOnlyProperties = true };
    private TokenRecord? _s;
    private string _dir = "";
    private TokenLibrary? _library;
    private TokenLibrary Library => _library ??= new TokenLibrary(Path.Combine(scan.AppPaths.Root, "token_backs.json"));
    private readonly Dictionary<string, Bitmap?> _pictures = [];

    [ObservableProperty] [NotifyPropertyChangedFor(nameof(NoSession))] private bool _open;
    public bool NoSession => !Open;
    [ObservableProperty] private string _name = "";
    [ObservableProperty] private string _title = "";
    [ObservableProperty] private string _progress = "";
    [ObservableProperty] private string _warning = "";
    [ObservableProperty] private string _note = "";
    [ObservableProperty] private string _busy = "";
    [ObservableProperty] private string _continueText = "";
    [ObservableProperty] private bool _onlyUnsure;
    public ObservableCollection<TokenRow> Rows { get; } = [];
    public bool IsPass1 => _s?.Pass != 2;
    public bool IsPass2 => _s?.Pass == 2;
    public bool Reversed
    {
        get => _s?.Reversed == true;
        set
        {
            if (_s is null || _s.Reversed == value) return;
            _s.Reversed = value;
            Changed();
        }
    }
    partial void OnOnlyUnsureChanged(bool value) => Show();

    /// <summary>Called each time the page is shown.</summary>
    public void Refresh()
    {
        if (Open) return;
        Name = $"Tokens {DateTime.Now:MMM d, h:mm tt}";
        ContinueText = Unfinished() is { } u ? $"Continue “{u.Record.Name}” ({u.Record.Scans.Count} scans)" : "";
    }

    /// <summary>The newest token session whose pairs were never saved.</summary>
    private (TokenRecord Record, string Folder)? Unfinished()
    {
        if (!Directory.Exists(scan.ExportFolder)) return null;
        foreach (var dir in Directory.GetDirectories(scan.ExportFolder).OrderByDescending(d => d))
        {
            var file = Path.Combine(dir, TokenRecord.FileName);
            if (!File.Exists(file) || File.Exists(Path.Combine(dir, "session.json"))) continue;
            try { if (JsonSerializer.Deserialize<TokenRecord>(File.ReadAllText(file), Json) is { Scans.Count: > 0 } r) return (r, dir); }
            catch (Exception ex) when (ex is IOException or JsonException) { Log.Error($"Read {file}", ex); }
        }
        return null;
    }

    [RelayCommand]
    private void Start()
    {
        if (scan.SessionActive) { Note = "A scan session is open: finish it first."; return; }
        var name = Name.Trim().Length > 0 ? Name.Trim() : $"Tokens {DateTime.Now:MMM d, h:mm tt}";
        var safe = string.Concat(name.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c)).Trim();
        var record = new TokenRecord { Id = DateTime.Now.ToString("yyyyMMdd_HHmmss"), Name = name, Started = DateTime.Now };
        Enter(record, Path.Combine(scan.ExportFolder, $"{DateTime.Now:yyyy-MM-dd HHmmss} {safe}"));
    }

    [RelayCommand] private void Continue() { if (Unfinished() is { } u) Enter(u.Record, u.Folder); }

    private void Enter(TokenRecord record, string folder)
    {
        (_s, _dir) = (record, folder);
        _pictures.Clear();
        scan.TokenPhoto = PhonePhotoAsync;
        scan.TokenStatus = () => (_s?.Name ?? "", _s?.Scans.Count ?? 0);
        Note = "";
        Open = true;
        Changed();
    }

    // ---------------------------------------------------------------- scanning
    public async Task AddFilesAsync(IEnumerable<string> files)
    {
        if (_s is null || Busy.Length > 0) return;
        var list = files.ToList();
        try
        {
            for (int i = 0; i < list.Count; i++)
            {
                Busy = $"Reading {i + 1} of {list.Count}…";
                await AddAsync(list[i]);
            }
        }
        finally { Busy = ""; }
    }

    private async Task<TokenScan> AddAsync(string file)
    {
        var s = _s!;
        // its place in the order is taken before it is read
        var t = new TokenScan { Number = s.Scans.Select(x => x.Number).DefaultIfEmpty().Max() + 1, Pass = s.Pass };
        s.Scans.Add(t);
        try
        {
            var (read, crop) = await scan.WithReader(r => r.ReadTokenPhoto(file, Library));
            Directory.CreateDirectory(Crops);
            t.Crop = $"{t.Number:0000}.jpg";
            await File.WriteAllBytesAsync(Path.Combine(Crops, t.Crop), crop);
            t.Read = read;
        }
        catch (Exception ex)
        {
            if (scan.HasReader) Log.Error($"Token {file}", ex);                 // (no database yet isn't a fault: the note says so)
            Note = $"Scan {t.Number} couldn't be read, but it keeps its place: {ex.Message}";
        }
        if (ReferenceEquals(s, _s)) Changed();
        return t;
    }
    private string Crops => Path.Combine(_dir, "Crops");

    /// <summary>A photo from the phone while this session is open.</summary>
    private async Task<string> PhonePhotoAsync(string file)
    {
        var t = await AddAsync(file);
        return t.Read.Kind switch
        {
            TokenKind.Face => t.Read.Matches[0].Card.Name, TokenKind.MagicBack => "Magic back", TokenKind.AdBack => "Ad back", _ => "Token (not recognized yet)",
        };
    }

    [RelayCommand] private void Pass2() => SetPass(2);
    [RelayCommand] private void Pass1() => SetPass(1);
    private void SetPass(int pass)
    {
        if (_s is null) return;
        if (pass == 2 && _s.Scans.Count == 0) { Note = "Scan the first side of the stack first."; return; }
        _s.Pass = pass;
        Note = "";
        Changed();
    }

    /// <summary>A token that was fed twice, or a photo of nothing: everything after it moves up one.</summary>
    [RelayCommand] private void RemoveFirst(TokenRow row) => Remove(row.Pair.First);
    [RelayCommand] private void RemoveSecond(TokenRow row) => Remove(row.Pair.Second);
    private void Remove(TokenScan? t)
    {
        if (_s is null || t is null || !_s.Scans.Remove(t)) return;
        Changed();
    }

    // ---------------------------------------------------------------- pairing
    private void Changed()
    {
        Save();
        Show();
    }

    private void Save()
    {
        if (_s is null) return;
        try
        {
            Directory.CreateDirectory(_dir);
            var file = Path.Combine(_dir, TokenRecord.FileName);
            File.WriteAllText(file + ".tmp", JsonSerializer.Serialize(_s, Json));
            File.Move(file + ".tmp", file, overwrite: true);
        }
        catch (Exception ex) { Log.Error("Save tokens", ex); Note = "Couldn't save: " + ex.Message; }
    }

    private List<TokenRow> AllRows()
    {
        var pairs = TokenPairs.PairUp(_s!.Scans, _s.Reversed);
        var known = _s.Scans.SelectMany(s => s.Read.Matches).GroupBy(m => m.Id).ToDictionary(g => g.Key, g => g.First().Card);
        // a double-sided token whose front wasn't among the matches comes from the catalog
        var missing = pairs.Select(p => p.CardId).OfType<string>().Where(id => !known.ContainsKey(id)).Distinct().ToList();
        if (missing.Count > 0 && scan.ReaderReady)
            foreach (var (id, c) in scan.Catalog.GetMany(missing)) known[id] = c;
        return [.. pairs.Select(p => new TokenRow(p, p.CardId is { } id ? known.GetValueOrDefault(id) : null, Picture))];
    }

    private Bitmap? Picture(TokenScan? t)
    {
        if (t is not { Crop.Length: > 0 }) return null;
        if (!_pictures.TryGetValue(t.Crop, out var b)) _pictures[t.Crop] = b = Images.SmallFromFile(Path.Combine(Crops, t.Crop), 200);
        return b;
    }

    private void Show()
    {
        Rows.Clear();
        if (_s is null) return;
        int one = _s.Scans.Count(s => s.Pass == 1), two = _s.Scans.Count - one;
        Title = $"{_s.Name} · pass {_s.Pass}";
        Progress = $"Pass 1: {one} scans · pass 2: {two} scans · backs it knows: {Library.Count(TokenKind.MagicBack)} Magic, {Library.Count(TokenKind.AdBack)} ad";
        Warning = IsPass2 && one != two
            ? $"Pass 1 has {one} scans, pass 2 has {two}. If you're done, a token was missed or fed twice: find where the two sides stop matching, and remove the extra scan." : "";
        if (IsPass2)
            foreach (var r in AllRows()) if (!OnlyUnsure || !r.IsSure) Rows.Add(r);
        foreach (var p in new[] { nameof(IsPass1), nameof(IsPass2), nameof(Reversed) }) OnPropertyChanged(p);
    }

    [RelayCommand] private Task SetSingle(TokenRow row) => AnswerAsync(row, TokenMode.Single);
    [RelayCommand] private Task SetDouble(TokenRow row) => AnswerAsync(row, TokenMode.Double);
    [RelayCommand] private Task SetAd(TokenRow row) => AnswerAsync(row, TokenMode.Ad);

    private async Task AnswerAsync(TokenRow row, TokenMode mode)
    {
        if (_s is null || row.Pair is not { First: { } a, Second: { } b }) return;
        a.Answer = new TokenAnswer(b.Number, mode, null);
        // the side that isn't a token shows what such a back looks like: learn it, and look at the unknown ones again
        var back = a.Read.Kind != TokenKind.Face ? a : b.Read.Kind != TokenKind.Face ? b : null;
        var kind = mode == TokenMode.Ad ? TokenKind.AdBack : TokenKind.MagicBack;
        if (mode != TokenMode.Double && back is { Crop.Length: > 0 } && back.Read.Kind != kind && scan.ReaderReady)
        {
            try
            {
                var s = _s;
                await scan.WithReader(r => { r.LearnTokenBack(Path.Combine(Crops, back.Crop), kind, Library); return true; });
                back.Read = back.Read with { Kind = kind };
                foreach (var t in s.Scans.Where(t => t.Read.Kind == TokenKind.Unknown && t.Crop.Length > 0).ToList())
                    t.Read = await scan.WithReader(r => r.ReadTokenCrop(Path.Combine(Crops, t.Crop), Library));
            }
            catch (Exception ex) { Log.Error("Learn token back", ex); Note = "Couldn't learn that back: " + ex.Message; }
        }
        Changed();
    }

    [RelayCommand]
    private void Pick(TokenRow.Printing p)
    {
        if (p.Row.Pair is not { First: { } a, Second: { } b }) return;
        a.Answer = new TokenAnswer(b.Number, p.Row.Pair.Mode, p.Card.Id);
        Changed();
    }

    // ---------------------------------------------------------------- saving
    /// <summary>The pairs as a finished session: one card per token.</summary>
    private int SaveSession()
    {
        var rows = AllRows();
        var before = SessionCards.Load(_dir)?.ToDictionary(c => c.Scan) ?? [];
        var cards = rows.Select(r => new SessionCard
        {
            Scan = (r.Pair.First ?? r.Pair.Second)!.Number, Card = r.Card, Bin = 1, Verdict = r.IsSure ? "ok" : "", Flagged = !r.IsSure,
            Price = r.Card is { } c ? scan.PricesOf(c)?.Marked("nonfoil") : null,
            Committed = before.GetValueOrDefault((r.Pair.First ?? r.Pair.Second)!.Number)?.Committed == true,
        }).ToList();
        SessionCards.Save(_dir, cards);
        var file = Path.Combine(_dir, "session.json");
        var record = new SessionRecord
        {
            Id = _s!.Id, Name = _s.Name, Catalog = true, Started = _s.Started, Ended = DateTime.Now, Cards = cards.Count, Flagged = cards.Count(c => c.Flagged),
            Bins = new BinSetup { ScanOnly = true },
        };
        var sure = cards.Where(c => !c.Flagged && c.Card is not null).GroupBy(c => c.Card!.Id)
            .Select(g => new InventoryExportRow(g.First().Card!, "nonfoil", "Near Mint", false, false, g.Count())).OrderBy(r => r.Card.Name).ToList();
        if (sure.Count > 0)
            record.Exports = [.. CsvExport.CollectionFormats.Where(f => scan.Settings.ExportFormats.Contains(f.Key))
                .Select(f => CsvExport.WriteCollection(sure, _dir, f.Key, scan.Settings.Selling(), "Tokens"))];
        File.WriteAllText(file, JsonSerializer.Serialize(record, new JsonSerializerOptions { WriteIndented = true }));
        return cards.Count(c => c.Flagged);
    }

    [RelayCommand]
    private void Finish()
    {
        if (_s is null || Busy.Length > 0) return;
        if (!IsPass2) { Note = "Flip the stack and scan the other sides first (Start pass 2)."; return; }
        try
        {
            int open = SaveSession();
            if (open > 0) { Note = $"Saved. {open} still need{(open == 1 ? "s" : "")} a look: answer {(open == 1 ? "it" : "them")} and save again, or go on without {(open == 1 ? "it" : "them")} in Session history."; return; }
            Leave();
            main.ShowHistory();
        }
        catch (Exception ex) { Log.Error("Save tokens", ex); Note = "Couldn't save the pairs: " + ex.Message; }
    }

    /// <summary>Closes the session here; it stays in its folder.</summary>
    [RelayCommand]
    private void Leave()
    {
        if (Busy.Length > 0) return;
        _s = null;
        scan.TokenPhoto = null;
        scan.TokenStatus = null;
        Open = false;
        Rows.Clear();
        Refresh();
    }

}
