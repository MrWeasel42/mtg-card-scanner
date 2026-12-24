"""The search cases the web app and the Windows app run too (tools/app-check/typo_cases.json):  python3 test_namesearch.py"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import namesearch  # noqa: E402

CASES = json.load(open(os.path.join(HERE, "..", "..", "tools", "app-check", "typo_cases.json"), encoding="utf-8"))


def test_ranks():
    for q, name, rank in CASES["ranks"]:
        assert namesearch.name_rank(name, q) == rank, (q, name, namesearch.name_rank(name, q))


def test_close_names():
    fast = namesearch.OSA
    for osa in (fast, None):                      # with and without rapidfuzz
        namesearch.OSA = osa
        for q, want in CASES["close"]:
            assert namesearch.close_names(q, CASES["names"])[:max(1, len(want))] == want, q
    namesearch.OSA = fast


if __name__ == "__main__":
    test_ranks()
    test_close_names()
    print("name search: ok")
