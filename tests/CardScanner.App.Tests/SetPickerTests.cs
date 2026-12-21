using Avalonia.Controls;
using Avalonia.Headless.XUnit;
using Avalonia.Threading;
using CardScanner.App.ViewModels;
using CardScanner.App.Views;
using CardScanner.Core.Catalog;
using CardScanner.Core.Sorting;
using Xunit;

namespace CardScanner.App.Tests;

/// <summary>The set picker in the bin rules and the set lock: type a name or code, pick, and the codes land in the rule.</summary>
public class SetPickerTests
{
    private static void UseSets() => SetList.Use([
        new SetEntry("HOB", "The Hobbit", "expansion", "2026-08-14", 280),
        new SetEntry("HOC", "The Hobbit Eternal", "commander", "2026-08-14", 120),
        new SetEntry("SPG", "Special Guests", "masterpiece", "2026-02-07", 10),
        new SetEntry("MH3", "Modern Horizons 3", "draft_innovation", "2024-06-14", 303),
        new SetEntry("RVR", "Ravnica Remastered", "masters", "2024-01-12", 291),
        new SetEntry("RNA", "Ravnica Allegiance", "expansion", "2019-01-25", 273),
        new SetEntry("GRN", "Guilds of Ravnica", "expansion", "2018-10-05", 273),
    ]);

    [Fact]
    public void Finds_sets_by_code_or_name()
    {
        UseSets();
        Assert.Equal(["HOB", "HOC"], SetList.Find("hob").Select(s => s.Code));
        Assert.Equal(["HOB", "HOC", "MH3"], SetList.Find("ho").Select(s => s.Code));   // codes first, then names (Horizons)
        Assert.Equal("HOB", SetList.Find("hob")[0].Code);                       // exact code first
        Assert.Equal(["RVR", "RNA", "GRN"], SetList.Find("ravni").Select(s => s.Code));  // by name, newest first
        Assert.Equal(["HOC"], SetList.Find("hobbit", skip: ["HOB"]).Select(s => s.Code)); // picked sets drop out
        Assert.Empty(SetList.Find("  "));
        Assert.Equal(["HOB", "HOC"], SetList.MainSetsFrom(2026).Select(s => s.Code));   // not the bonus sheet
    }

    [AvaloniaFact]
    public void Picking_a_set_fills_the_bin_rule()
    {
        UseSets();
        var cond = new ConditionEditor(false, () => { }, kind: RuleKind.Set);
        var picker = new SetPicker();
        picker.Bind(SetPicker.CodesProperty, new Avalonia.Data.Binding(nameof(ConditionEditor.SetsText)) { Mode = Avalonia.Data.BindingMode.TwoWay });
        picker.DataContext = cond;
        var w = new Window { Content = picker };
        w.Show();

        picker.SearchText = "hobbit";
        Dispatcher.UIThread.RunJobs();
        Assert.Equal(["HOB", "HOC"], picker.Offered.Select(s => s.Code));
        picker.Commit();                                                         // Enter takes the first one
        Assert.Equal("HOB", cond.SetsText);

        picker.SearchText = "mh3, rna zzz";                                     // a pasted list: known codes only
        picker.Commit();
        Assert.Equal("HOB, MH3, RNA", cond.SetsText);

        cond.SetsText = "grn";                                                   // loading a saved rule shows its chips
        Dispatcher.UIThread.RunJobs();
        Assert.Equal("grn", picker.Codes);
        picker.SearchText = "ravnica a";
        picker.Commit();
        Assert.Equal("GRN, RNA", cond.SetsText);
        Assert.Equal(["GRN", "RNA"], cond.ToCondition()!.Sets.Select(s => s.ToUpperInvariant()));
        w.Close();
    }

    [AvaloniaFact]
    public void Copying_everything_else_to_more_bins_makes_the_end_bin_flagged_only()
    {
        var ed = new BinEditorViewModel();
        ed.Load(new BinSetup { BinsInUse = 9, Rules = [new BinRule { Kind = RuleKind.Price, Min = 5, Max = 10 }, new BinRule { Kind = RuleKind.Price, Min = 10 },
                                                       new BinRule { Kind = RuleKind.Set, Sets = ["LTR", "LTC"] }] });
        Assert.Equal("Flagged + everything else", ed.Slots[8].Summary);
        ed.Selected = ed.Slots[3];
        ed.Selected.Main.Kind = "Everything else";
        Assert.Equal("Flagged", ed.Slots[8].Summary);
        Assert.Equal(["Bin 5", "Bins 5–6", "Bins 5–7", "Bins 5–8"], ed.CopyChoices);
        Assert.Equal("Bins 5–8", ed.CopyThru);
        ed.CopyRuleCommand.Execute(null);
        var s = ed.ToSetup();
        Assert.All(Enumerable.Range(3, 5), i => Assert.Equal(RuleKind.Anything, s.Rules[i]!.Kind));
        Assert.Equal("Flagged", BinSorter.BinLabels(s)[8]);
        ed.Selected = ed.Slots[8];
        Assert.False(ed.CanCopy);                                                // nothing to copy from the end bin
    }

    [AvaloniaFact]
    public void Bins_swap_by_drag_or_move_buttons_and_priority_bins_are_numbered()
    {
        var ed = new BinEditorViewModel();
        ed.Load(new BinSetup { BinsInUse = 9, Rules = [new BinRule { Kind = RuleKind.Price, Min = 5, Max = 10, Trump = true },
                                                       new BinRule { Kind = RuleKind.Price, Min = 10, Trump = true },
                                                       new BinRule { Kind = RuleKind.Set, Sets = ["LTR"], Trump = true }] });
        Assert.StartsWith("★ priority 1st", ed.Slots[0].Role);
        Assert.StartsWith("★ priority 3rd", ed.Slots[2].Role);
        Assert.True(ed.Swap(3, 1));                                              // drag bin 3 onto bin 1
        var s = ed.ToSetup();
        Assert.Equal(RuleKind.Set, s.Rules[0]!.Kind);
        Assert.Equal(RuleKind.Price, s.Rules[2]!.Kind);
        Assert.Same(ed.Slots[0], ed.Selected);
        Assert.False(ed.CanMoveLeft);
        ed.MoveRightCommand.Execute(null);
        Assert.Equal(RuleKind.Set, ed.ToSetup().Rules[1]!.Kind);
        Assert.False(ed.Swap(2, 9));                                             // the end bin stays put
        ed.Selected = ed.Slots[7];
        Assert.False(ed.CanMoveRight);
    }
}
