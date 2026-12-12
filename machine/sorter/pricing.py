"""Card prices from several sellers, an optional market average, and the price stored on each scanned card.

Sources (key -> label):
  tcgplayer    TCGplayer MARKET price (sales-based). It comes with every card in the catalog (Scryfall syncs it daily),
               so it needs no extra download. TCGplayer Direct prices are never read, so Direct cannot skew it.
  cardkingdom  Card Kingdom retail (sell) price, from Card Kingdom's public price list (refresh_cardkingdom).
  cardmarket   Cardmarket trend price in EUR, from Scryfall (one lookup per scanned card, cached). Converted to USD
               with the euro rate stored by refresh_rate; with no rate yet it is shown in EUR and kept out of the average.
  manapool     Mana Pool's lowest price, from its public price list (refresh_manapool).

Selection (settings["priceSource"]): one source key, or "average" = the mean of settings["priceAverage"] over the
sources that actually have a price for that card and finish. Default "tcgplayer".

The record kept on every scanned card (card["priceSnapshot"], written once at scan time):
  {"time": iso, "source": "tcgplayer"|..|"average", "averageOf": [...], "usdPerEur": 1.08 | None,
   "bySource": {"tcgplayer": {"nonfoil": 1.2, "foil": 3.4, "etched": None, "currency": "USD"}, ...}}
so the marked price, every source's price and the average can all be exported later, whatever the finish ends up as.

NOT yet tested against the live sites from the build environment (no access there): the Card Kingdom and Mana Pool
list formats follow what other tools document, and the Scryfall / euro-rate calls follow their public docs.
Every network call fails soft: a source that can't be reached just leaves that price blank.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import sqlite3
import threading
import time
import urllib.request

SOURCES = ["tcgplayer", "cardkingdom", "cardmarket", "manapool"]
LABELS = {"tcgplayer": "TCGplayer", "cardkingdom": "Card Kingdom", "cardmarket": "Cardmarket", "manapool": "Mana Pool"}
FINISHES = ("nonfoil", "foil", "etched")
UA = "MTGCardScanner-Pi/1.0 (+https://github.com/MrWeasel42/mtg-card-scanner)"
FRESH_S = 24 * 3600
DEFAULTS = {"priceSource": "tcgplayer", "priceAverage": list(SOURCES)}


def _num(v):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if v > 0 else None


def pick(prices: dict | None, finish: str | None):
    """One price out of {"nonfoil","foil","etched"}: the finish asked for, else the nearest sensible one."""
    p = prices or {}
    order = {"foil": ("foil", "nonfoil"), "etched": ("etched", "foil", "nonfoil")}.get(finish or "nonfoil", ("nonfoil", "foil"))
    for k in order:
        if p.get(k) is not None:
            return p[k]
    return None


def usd(entry: dict | None, finish: str | None, usd_per_eur: float | None):
    """A source entry's price in USD (None when it has no price, or it is in EUR and there is no rate)."""
    v = pick(entry, finish)
    if v is None:
        return None
    if (entry or {}).get("currency", "USD") == "EUR":
        return None if not usd_per_eur else round(v * usd_per_eur, 2)
    return v


def normalize_settings(s: dict | None) -> dict:
    s = s or {}
    src = s.get("priceSource")
    src = src if src in SOURCES or src == "average" else DEFAULTS["priceSource"]
    avg = [x for x in (s.get("priceAverage") or DEFAULTS["priceAverage"]) if x in SOURCES] or list(SOURCES)
    return {"priceSource": src, "priceAverage": avg}


def average(by_source: dict, finish: str | None, sources: list[str], usd_per_eur: float | None):
    vals = [v for k in sources if (v := usd(by_source.get(k), finish, usd_per_eur)) is not None]
    return (round(sum(vals) / len(vals), 2), len(vals)) if vals else (None, 0)


def marked(snap: dict | None, finish: str | None):
    """The price this scan is 'marked' with, in USD: the selected source's price, or the average. None = no price."""
    if not snap:
        return None
    by, rate = snap.get("bySource") or {}, snap.get("usdPerEur")
    if snap.get("source") == "average":
        return average(by, finish, snap.get("averageOf") or SOURCES, rate)[0]
    return usd(by.get(snap.get("source")), finish, rate)


def snapshot(card: dict | None, extra: dict | None, settings: dict | None, usd_per_eur: float | None = None,
             when: str | None = None) -> dict | None:
    """Builds the record stored on a scan. card["prices"] is the catalog's TCGplayer market price; extra is the
    other sources' entries ({"cardkingdom": {...}, ...}) from the PriceBook."""
    if not card:
        return None
    st = normalize_settings(settings)
    by = {"tcgplayer": {**{k: (card.get("prices") or {}).get(k) for k in FINISHES}, "currency": "USD"}}
    for k, v in (extra or {}).items():
        if k in SOURCES and k != "tcgplayer":
            by[k] = {**{f: _num(v.get(f)) for f in FINISHES}, "currency": v.get("currency", "USD")}
    return {"time": when or dt.datetime.now().isoformat(timespec="seconds"), "source": st["priceSource"],
            "averageOf": st["priceAverage"], "usdPerEur": usd_per_eur, "bySource": by}


def columns(snap: dict | None, finish: str | None) -> dict:
    """Everything a CSV needs from one scan's snapshot: {'marked', 'marked source', 'average', 'time', <label>: USD}."""
    out = {"marked": "", "marked source": "", "average": "", "time": "", **{LABELS[k]: "" for k in SOURCES}}
    if not snap:
        return out
    by, rate = snap.get("bySource") or {}, snap.get("usdPerEur")
    m = marked(snap, finish)
    out["marked"] = "" if m is None else f"{m:.2f}"
    out["marked source"] = "Average" if snap.get("source") == "average" else LABELS.get(snap.get("source"), "")
    a, n = average(by, finish, snap.get("averageOf") or SOURCES, rate)
    out["average"] = "" if a is None else f"{a:.2f}"
    out["time"] = snap.get("time", "")
    for k in SOURCES:
        v = usd(by.get(k), finish, rate)
        out[LABELS[k]] = "" if v is None else f"{v:.2f}"
    return out


# ------------------------------------------------------------------------------------------------ the price book
class PriceBook:
    """A small sqlite cache of the other sellers' prices, keyed by Scryfall id. Lives next to the catalog."""

    def __init__(self, path: str):
        self.path = path
        self.lock = threading.Lock()
        self._offline_until = 0.0              # after a failed lookup, don't wait on the network again for a few minutes
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with self._db() as c:
            c.execute("CREATE TABLE IF NOT EXISTS prices (id TEXT, source TEXT, nonfoil REAL, foil REAL, etched REAL, "
                      "currency TEXT, updated REAL, PRIMARY KEY (id, source))")
            c.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT, updated REAL)")

    def _db(self):
        return sqlite3.connect(self.path, timeout=10)

    # -- reading
    def entries(self, scryfall_id: str) -> dict:
        with self.lock, self._db() as c:
            rows = c.execute("SELECT source, nonfoil, foil, etched, currency FROM prices WHERE id = ?", (scryfall_id,)).fetchall()
        return {s: {"nonfoil": n, "foil": f, "etched": e, "currency": cur} for s, n, f, e, cur in rows}

    def age(self, scryfall_id: str, source: str):
        with self.lock, self._db() as c:
            r = c.execute("SELECT updated FROM prices WHERE id = ? AND source = ?", (scryfall_id, source)).fetchone()
        return None if r is None else time.time() - r[0]

    def rate(self):
        """US dollars per euro, or None if it has never been fetched."""
        with self.lock, self._db() as c:
            r = c.execute("SELECT v FROM meta WHERE k = 'usdPerEur'").fetchone()
        return _num(r[0]) if r else None

    # -- writing
    def put(self, rows, source: str, currency: str = "USD") -> int:
        """rows: iterable of (scryfall_id, nonfoil, foil, etched)."""
        now = time.time()
        data = [(i, source, _num(n), _num(f), _num(e), currency, now) for i, n, f, e in rows if i]
        with self.lock, self._db() as c:
            c.executemany("INSERT OR REPLACE INTO prices VALUES (?,?,?,?,?,?,?)", data)
        return len(data)

    def set_rate(self, usd_per_eur: float) -> None:
        with self.lock, self._db() as c:
            c.execute("INSERT OR REPLACE INTO meta VALUES ('usdPerEur', ?, ?)", (str(usd_per_eur), time.time()))

    # -- fetching (all fail soft)
    def refresh_rate(self, timeout=10):
        try:
            d = json.loads(_get("https://api.frankfurter.app/latest?from=EUR&to=USD", timeout))
            r = _num(d["rates"]["USD"])
            if r:
                self.set_rate(r)
            return r
        except Exception:
            return None

    def lookup_scryfall(self, scryfall_id: str, timeout=2) -> bool:
        """Cardmarket (EUR trend) for one card. Fresh cached prices are not fetched again."""
        age = self.age(scryfall_id, "cardmarket")
        if age is not None and age < FRESH_S:
            return True
        if time.time() < self._offline_until:
            return False
        try:
            d = json.loads(_get(f"https://api.scryfall.com/cards/{scryfall_id}", timeout))
            p = d.get("prices") or {}
            self.put([(scryfall_id, p.get("eur"), p.get("eur_foil"), p.get("eur_etched"))], "cardmarket", "EUR")
            return True
        except Exception:
            self._offline_until = time.time() + 300
            return False

    def refresh_cardkingdom(self, timeout=120) -> int:
        """Card Kingdom's public price list: retail (sell) price per Scryfall id and finish."""
        try:
            return self.put(parse_cardkingdom(json.loads(_get("https://api.cardkingdom.com/api/v2/pricelist", timeout))), "cardkingdom")
        except Exception:
            return 0

    def refresh_manapool(self, timeout=120) -> int:
        try:
            return self.put(parse_manapool(json.loads(_get("https://manapool.com/api/v1/prices/singles", timeout))), "manapool")
        except Exception:
            return 0

    def scan_extra(self, scryfall_id: str) -> dict:
        """What a scan needs from the book right now (looks Cardmarket up first if it isn't cached)."""
        self.lookup_scryfall(scryfall_id)
        return self.entries(scryfall_id)


def _get(url: str, timeout=30) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"}), timeout=timeout).read()


def parse_cardkingdom(doc: dict):
    """Card Kingdom list: {"data": [{"scryfall_id", "is_foil": "true"/"false", "price_retail": "1.49", ...}]}.
    Yields (scryfall_id, nonfoil, foil, etched); a card with both finishes is merged into one row."""
    merged: dict[str, list] = {}
    for it in (doc or {}).get("data", []):
        i = it.get("scryfall_id")
        if not i:
            continue
        p = _num(it.get("price_retail"))
        row = merged.setdefault(i, [None, None])
        foil = str(it.get("is_foil", "")).lower() in ("true", "1", "yes")
        k = 1 if foil else 0
        if p is not None and (row[k] is None or p < row[k]):
            row[k] = p
    return [(i, n, f, None) for i, (n, f) in merged.items()]


def parse_manapool(doc):
    """Mana Pool list: [{"scryfall_id", "price_cents" (non-foil), "price_cents_foil", "price_cents_etched"}, ...]
    (a bare list or {"data": [...]}). Cents -> dollars."""
    items = doc.get("data", []) if isinstance(doc, dict) else (doc or [])
    cents = lambda v: None if _num(v) is None else round(float(v) / 100, 2)
    return [(it.get("scryfall_id"), cents(it.get("price_cents")), cents(it.get("price_cents_foil")),
             cents(it.get("price_cents_etched"))) for it in items if it.get("scryfall_id")]
