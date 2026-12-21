"""Full-sort planner: how to put a stack of any size in alphabetical order with this machine's few bins.

The machine sorts one pass into (bins - 1) bins by first letters (the end bin keeps flagged cards). A bin that is still
too big to finish by hand is run again on its own, split by the next letters ("SA-SH", "SI-SO", ...). Each bin keeps the
order its cards came in, so the plan is a tree: run the whole stack, then each big bin, until every pile is small
enough to hand-sort (or already one name). The plan lists the passes in order with the bin ranges for each one."""
from __future__ import annotations

import unicodedata

import rules


def name_key(name: str) -> str:
    """Letters only, upper case, accents dropped, front face only: "Æther Vial" -> "AETHERVIAL"."""
    name = name.split(" // ")[0].replace("Æ", "AE").replace("æ", "ae").replace("Œ", "OE").replace("œ", "oe")
    return "".join(ch.upper() for ch in unicodedata.normalize("NFD", name) if ch.isalpha() and ch.isascii())


def _split(groups: list[tuple[str, int]], k: int) -> list[list[tuple[str, int]]]:
    """Consecutive groups (prefix, count) -> at most k runs with sizes as even as possible (greedy on a target)."""
    total = sum(c for _, c in groups)
    k = max(1, min(k, len(groups)))
    runs, cur, done = [], [], 0
    for i, g in enumerate(groups):
        cur.append(g)
        left_groups, left_runs = len(groups) - i - 1, k - len(runs) - 1
        target = (total - done) / (k - len(runs))
        size = sum(c for _, c in cur)
        if left_runs and (size >= target or left_groups == left_runs):
            runs.append(cur)
            done += size
            cur = []
    if cur:
        runs.append(cur)
    return runs


def _label(run: list[tuple[str, int]]) -> str:
    lo, hi = run[0][0], run[-1][0]
    return lo if lo == hi else f"{lo}-{hi}"


def plan_sort(names: list[str], bins: int, hand_max: int = 40) -> dict:
    """names: the cards in the stack. bins: bins the machine sorts into in one pass (not counting the end bin).
    -> {"passes": [{"step", "stack", "cards", "bins": [{"bin", "range", "cards", "then"}]}], "handSorts": n}"""
    passes, hand = [], 0
    # a name with a digit before its first letter matches no letter bin, so it goes to the end bin (rules.first_letter)
    all_keys = [name_key(n) if rules.first_letter(n) else "" for n in names]
    nums = [k for k in all_keys if not k]
    todo = [("All cards", [k for k in all_keys if k], 0)]
    while todo:
        label, keys, depth = todo.pop(0)
        if len(keys) <= hand_max or len(set(keys)) == 1:
            hand += 1 if len(set(keys)) > 1 else 0
            continue
        d = depth + 1
        while len({k[:d] for k in keys}) == 1 and d < max(map(len, keys)):     # everything shares this prefix: look deeper
            d += 1
        counts: dict[str, int] = {}
        for k in keys:
            counts[k[:d]] = counts.get(k[:d], 0) + 1
        runs = _split(sorted(counts.items()), bins)
        step = {"step": len(passes) + 1, "stack": label, "cards": len(keys), "bins": []}
        for b, run in enumerate(runs, 1):
            rng, n = _label(run), sum(c for _, c in run)
            sub = [k for k in keys if run[0][0] <= k[:d] <= run[-1][0]]
            big = n > hand_max and len(set(sub)) > 1
            step["bins"].append({"bin": b, "range": rng, "cards": n,
                                 "then": "run it again (a later pass)" if big else "hand-sort" if len(set(sub)) > 1 else "done (one name)"})
            if big:
                todo.append((f"Bin {b} of pass {step['step']} ({rng})", sub, d))
        passes.append(step)
    return {"passes": passes, "handSorts": hand, "cards": len(names), "numbers": len(nums),
            "note": "Each pass: put the stack in the hopper, sort, then take each bin out and keep its cards in order."}


def pass_setup(step: dict, bins_in_use: int) -> dict:
    """The bin setup for one pass: a Letters rule per bin (ranges may be 2+ letters, e.g. "SA-SH")."""
    rules_ = [{"kind": "Letters", "letters": b["range"], "name": b["range"]} for b in step["bins"]]
    return {"binsInUse": bins_in_use, "by": "Alphabet", "rules": rules_ + [None] * (8 - len(rules_))}
