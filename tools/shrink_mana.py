"""Keeps only what the apps draw from the Mana icon font: costs, card types, counters on the life page. The watermarks,
abilities, loyalty and guild marks are three quarters of it and never shown. Run it on a fresh copy of mana.css and
mana.woff2 (app/vendor) after updating the font:  pip install fonttools brotli && python tools/shrink_mana.py"""
import pathlib
import re

from fontTools import subset

V = pathlib.Path(__file__).parent.parent / "app/vendor"
DROP = re.compile(r"\.ms-(watermark|ability|loyalty|defense|guild|clan|school|polis|dfc|counter|saga|duo-|ci-|flavor|set-)(?!-?rad\b)")
css = (V / "mana.css").read_text()


def rule(m: re.Match) -> str:
    keep = [s for s in m[1].split(",") if not DROP.search(s)]
    return ",".join(keep) + "{" + m[2] + "}" if keep else ""


head, body = re.match(r"((?:/\*.*?\*/|@font-face\{[^}]*\}|\s)*)(.*)", css, re.S).groups()
body = re.sub(r"([^{}]+)\{([^{}]*)\}", rule, body)
used = {ord(c) if len(c) == 1 else int(c.strip("\\"), 16) for t in re.findall(r'content:"([^"]+)"', body) for c in re.findall(r"\\[0-9a-f]+|[^\\]", t)}
o = subset.Options()
o.flavor, o.layout_features, o.name_IDs, o.notdef_outline = "woff2", ["*"], ["*"], True
f = subset.load_font(str(V / "fonts/mana.woff2"), o)
s = subset.Subsetter(o)
s.populate(unicodes=used)
s.subset(f)
subset.save_font(f, str(V / "fonts/mana.woff2"), o)
(V / "mana.css").write_text(head + body)
print(len(used), "symbols kept")
