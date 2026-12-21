using System.Collections.ObjectModel;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.Core.Alerts;

namespace CardScanner.App;

/// <summary>A message at the bottom of the window: a valuable card, a watch-list card, a full lot, a finished session,
/// or (from the machine) a stoppage.</summary>
public sealed record Notice(string Kind, string Text)
{
    public string Line => Kind switch { "stop" => "⛔ ", "valuable" => "💎 ", "watch" => "🔎 ", "lot" => "📦 ", _ => "✓ " } + Text;
}

/// <summary>Alerts: shown for a few seconds over whatever page is open, with a beep, and sent to the phone or by email
/// if the settings ask for it. The same icons and tones as the machine's screen.</summary>
public static class Notices
{
    public static ObservableCollection<Notice> Shown { get; } = [];
    private static readonly SemaphoreSlim Speaker = new(1, 1);

    /// <summary>Something that happened on this PC: show, beep and send. Call on the UI thread.</summary>
    public static void Raise(UiSettings s, string kind, string text, string session)
    {
        Show(s, kind, text);
        var title = kind switch { "valuable" => "Valuable card", "watch" => "Watch-list card", "lot" => "Lot complete",
                                  "done" => "Session finished", _ => "Card sorter" };
        _ = SendAsync(s.Messages(), kind, title, $"{text}\n{session}".Trim());
    }

    private static async Task SendAsync(MessageSettings m, string kind, string title, string body)
    {
        foreach (var problem in await Messenger.NotifyAsync(m, kind, title, body)) Log.Error("Alert message: " + problem, null);
    }

    /// <summary>Show and beep only (the machine sends its own messages). Call on the UI thread.</summary>
    public static void Show(UiSettings s, string kind, string text)
    {
        var n = new Notice(kind, text);
        Shown.Add(n);
        while (Shown.Count > 4) Shown.RemoveAt(0);
        DispatcherTimer.RunOnce(() => { for (int i = 0; i < Shown.Count; i++) if (ReferenceEquals(Shown[i], n)) { Shown.RemoveAt(i); break; } },
                                TimeSpan.FromSeconds(6));
        if (s.AlertSound) Beep(kind);
    }

    private static void Beep(string kind)
    {
        if (!OperatingSystem.IsWindows()) return;
        (int Hz, int Ms)[] tones = kind switch
        {
            "stop" => [(880, 180), (660, 180), (880, 180), (660, 180)],
            "valuable" => [(660, 120), (880, 120), (1320, 250)],
            "watch" => [(990, 150), (990, 150), (1320, 300)],
            "lot" => [(523, 150), (659, 150), (784, 300)],
            "done" => [(784, 150), (988, 300)],
            _ => [(700, 200)],
        };
        _ = Task.Run(async () =>
        {
            await Speaker.WaitAsync();                      // two alerts at once play one after the other
            try
            {
                foreach (var (hz, ms) in tones)
                {
                    if (OperatingSystem.IsWindows()) Console.Beep(hz, ms);
                    await Task.Delay(40);
                }
            }
            catch (Exception ex) { Log.Error("Beep", ex); }
            finally { Speaker.Release(); }
        });
    }
}
