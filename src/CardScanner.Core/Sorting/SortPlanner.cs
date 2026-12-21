namespace CardScanner.Core.Sorting;

/// <summary>One bin of a pass: the letters it takes, how many cards that is, and what to do with them after.</summary>
public sealed record PlanBin(int Bin, string Range, int Cards, string Then);
/// <summary>One run of a stack through the machine.</summary>
public sealed record PlanPass(int Step, string Stack, int Cards, IReadOnlyList<PlanBin> Bins)
{
    /// <summary>The bin setup for this pass: a "Name starts with" rule per bin (the letters can be longer, "SA-SH").</summary>
    public BinSetup Setup(int binsInUse) => new()
    {
        BinsInUse = binsInUse, By = SortBy.Alphabet,
        Rules = [.. Bins.Select(b => new BinRule { Kind = RuleKind.Letters, Letters = b.Range, Name = b.Range }),
                 .. Enumerable.Repeat<BinRule?>(null, BinSetup.MaxBins - 1 - Bins.Count)],
    };
}
/// <summary><paramref name="Numbers"/>: cards whose names have no letter, or a digit before it; they go to the end bin.</summary>
public sealed record SortPlan(IReadOnlyList<PlanPass> Passes, int HandSorts, int Cards, int Numbers);

/// <summary>
/// How to put a stack of any size in alphabetical order with a few bins: the C# side of machine/sorter/planner.py. One
/// pass sorts by first letters into all bins but the end one. A bin still too big to finish by hand is run again on its
/// own, split by the next letters, until every pile is small enough (or all one name).
/// </summary>
public static class SortPlanner
{
    /// <param name="names">the cards in the stack</param>
    /// <param name="bins">bins to sort into in one pass, not counting the end bin</param>
    /// <param name="handMax">a pile this small is finished by hand</param>
    public static SortPlan Plan(IReadOnlyCollection<string> names, int bins, int handMax = 40)
    {
        var keysOfAll = names.Select(n => BinSorter.FirstLetter(n) == '\0' ? "" : BinSorter.NameKey(n)).ToList();
        var passes = new List<PlanPass>();
        int hand = 0;
        var todo = new Queue<(string Label, List<string> Keys, int Depth)>();
        todo.Enqueue(("All cards", [.. keysOfAll.Where(k => k.Length > 0)], 0));
        while (todo.TryDequeue(out var t))
        {
            var (label, keys, depth) = t;
            bool oneName = keys.Distinct().Count() <= 1;
            if (keys.Count <= handMax || oneName) { if (!oneName) hand++; continue; }
            int d = depth + 1, longest = keys.Max(k => k.Length);
            string Cut(string k) => k.Length > d ? k[..d] : k;
            while (d < longest && keys.Select(Cut).Distinct().Count() == 1) d++;     // all share this start: look deeper
            var runs = Split([.. keys.GroupBy(Cut).OrderBy(g => g.Key, StringComparer.Ordinal).Select(g => (g.Key, g.Count()))], bins);
            var list = new List<PlanBin>();
            foreach (var run in runs)
            {
                string lo = run[0].Start, hi = run[^1].Start, range = lo == hi ? lo : $"{lo}-{hi}";
                var sub = keys.Where(k => string.CompareOrdinal(Cut(k), lo) >= 0 && string.CompareOrdinal(Cut(k), hi) <= 0).ToList();
                bool mixed = sub.Distinct().Skip(1).Any(), big = sub.Count > handMax && mixed;
                int bin = list.Count + 1;
                list.Add(new PlanBin(bin, range, sub.Count, big ? "run it again (a later pass)" : mixed ? "hand-sort" : "done (one name)"));
                if (big) todo.Enqueue(($"Bin {bin} of pass {passes.Count + 1} ({range})", sub, d));
            }
            passes.Add(new PlanPass(passes.Count + 1, label, keys.Count, list));
        }
        return new SortPlan(passes, hand, names.Count, keysOfAll.Count(k => k.Length == 0));
    }

    /// <summary>Neighboring groups put together into at most <paramref name="k"/> runs of about the same size.</summary>
    private static List<List<(string Start, int Count)>> Split(List<(string Start, int Count)> groups, int k)
    {
        int total = groups.Sum(g => g.Count), done = 0;
        k = Math.Clamp(k, 1, groups.Count);
        var runs = new List<List<(string, int)>>();
        var cur = new List<(string Start, int Count)>();
        for (int i = 0; i < groups.Count; i++)
        {
            cur.Add(groups[i]);
            int leftGroups = groups.Count - i - 1, leftRuns = k - runs.Count - 1, size = cur.Sum(g => g.Count);
            double target = (total - done) / (double)(k - runs.Count);
            if (leftRuns > 0 && (size >= target || leftGroups == leftRuns)) { runs.Add(cur); done += size; cur = []; }
        }
        if (cur.Count > 0) runs.Add(cur);
        return runs;
    }
}
