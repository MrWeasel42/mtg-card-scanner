"""Where every fin and every card is on the track, in mm.

The fins are welded/screwed to the belt every `fin_pitch_mm` (120 mm on the 3000 mm cleated belt, 122 mm on the
factory 1220 mm loops). The stations are fixed by the modules, `station_pitch_mm` (122) apart:

    x = 0      landing (a fin here: the feeder may push a card onto the floor in front of it)
    x = 1 S    scan (card under the camera)
    x = 2 S    bin 1 door ... x = (in_use) S  bin in_use-1 door
    x = (in_use + 1) S   end ramp: the card falls into the last bin (also Flagged)

x is where a fin's pushing face is, measured from the landing station. A card rides in front of the fin it was fed
onto, so it is always at its fin's x. When fin pitch = station pitch every fin is on a station at once (the old
"index one station" machine). When they differ the belt can't stop with every card on a station, so it moves from
event to event instead: the next card reaching the camera, the next card reaching its own door, or the next empty
fin reaching the landing. Each stop serves everything that is close enough (the tolerances), then the belt moves on.
Nothing ever goes past a station it still has to stop at, because the next move is never longer than the distance to
the nearest pending event.
"""
from __future__ import annotations

import math

CARD_L = 88.0        # raw card length along the track (sleeved 91)
LAND_GAP = 8.0       # fed card's tail sits this far in front of the landing fin (exit nip at X 136, fin face 128)


class Track:
    def __init__(self, cfg_track: dict, in_use: int):
        t = cfg_track
        self.P = float(t.get("fin_pitch_mm", t.get("pitch_mm", 122.0)))
        self.S = float(t.get("station_pitch_mm", 122.0))
        self.loop = float(t.get("belt_loop_mm") or 0.0)
        self.tol = {"feed": float(t.get("feed_tolerance_mm", 2.0)),
                    "scan": float(t.get("scan_tolerance_mm", 2.0)),
                    "door": float(t.get("door_tolerance_mm", 3.0))}
        self.in_use = int(in_use)
        if self.P < CARD_L + LAND_GAP + 6.0:
            raise ValueError(f"track.fin_pitch_mm {self.P:g} is too short: a card ({CARD_L:g} mm) plus the landing gap "
                             f"must fit between two fins (need {CARD_L + LAND_GAP + 6.0:g} mm or more)")
        if self.loop:
            n = self.loop / self.P
            if abs(n - round(n)) > 1e-6:
                raise ValueError(f"track.belt_loop_mm {self.loop:g} isn't a whole number of fin pitches "
                                 f"({self.P:g} mm): fins must be evenly spaced round the belt")
        self.offsets: list[float] = []   # measured: how far each fin sits behind its ideal spot (see set_offsets)
        self.reset()

    def set_offsets(self, offsets: list[float]) -> None:
        """Fin calibration (sorter.Sorter.calibrate_fins): offsets[k] = how many mm fin k (counted from the fin that
        was homed, fin 0) trails k fin pitches. Welded or drilled fins are never exactly evenly spaced; with this
        every fin's real position is used."""
        self.offsets = [float(o) for o in offsets]

    # ------------------------------------------------------------------ state
    def reset(self) -> None:
        """Just homed: fin 0 is on the scan station and the track is empty."""
        self.pos = 0.0                    # mm the belt has moved since homing
        self.cards: dict[int, object] = {}   # fin number -> card riding in front of it

    def fin_x(self, j: int) -> float:
        """Fin j's pushing face, mm past the landing station (fin 0 was on the scan station at homing; fin 1 is
        the one behind it, and so on)."""
        off = self.offsets[j % len(self.offsets)] if self.offsets else 0.0
        return self.S + self.pos - j * self.P - off

    @property
    def fins_per_loop(self) -> int | None:
        return round(self.loop / self.P) if self.loop else None

    def landing_fin(self) -> int | None:
        """The fin sitting on the landing station now (within tolerance), if it has no card yet."""
        j0 = round((self.S + self.pos) / self.P)
        for j in (j0, j0 - 1, j0 + 1):
            if abs(self.fin_x(j)) <= self.tol["feed"] and j not in self.cards:
                return j
        return None

    def load(self, card) -> int:
        j = self.landing_fin()
        if j is None:
            raise RuntimeError("no free fin on the landing station")
        self.cards[j] = card
        return j

    def x_of(self, card) -> float:
        for j, c in self.cards.items():
            if c is card:
                return self.fin_x(j)
        raise KeyError("card not on the track")

    def remove(self, card) -> None:
        for j, c in list(self.cards.items()):
            if c is card:
                del self.cards[j]

    def empty(self) -> bool:
        return not self.cards

    # ------------------------------------------------------------------ targets
    @property
    def scan_x(self) -> float:
        return self.S

    def door_x(self, b: int) -> float:
        return (b + 1) * self.S

    @property
    def end_x(self) -> float:
        return (self.in_use + 1) * self.S

    def _goal(self, card) -> tuple[str, float] | None:
        """What a card still has to stop for, and where."""
        if getattr(card, "result", None) is None:
            return "scan", self.scan_x
        b = getattr(card, "bin", None)
        if b is not None and 1 <= b < self.in_use:
            return "drop", self.door_x(b)
        return None                                   # end bin: it just rides off the end

    def due(self) -> list[tuple[str, object, float]]:
        """Jobs to do at this stop, front of the track first: ("scan" | "drop", card, error_mm). error_mm is how
        far the card is past its target (negative = short of it). Anything further past than the tolerance was
        missed (only possible after a manual move): the caller sends it to the end bin."""
        out = []
        for j in sorted(self.cards):
            c = self.cards[j]
            g = self._goal(c)
            if g is None:
                continue
            kind, tx = g
            err = self.fin_x(j) - tx
            if err >= -self.tol["scan" if kind == "scan" else "door"]:
                out.append((kind, c, err))
        return out

    def next_move(self, want_feed: bool) -> float | None:
        """Distance to the nearest event ahead, or None when there's nothing left to move for."""
        best = math.inf
        for j, c in self.cards.items():
            g = self._goal(c)
            if g is not None:
                d = g[1] - self.fin_x(j)
                if d > 1e-6:
                    best = min(best, d)
        if want_feed:
            # next fin to reach the landing that is still behind it (the one on it now, if any, was already used)
            j = math.floor((self.S + self.pos + self.tol["feed"]) / self.P) - 1
            while self.fin_x(j) >= -self.tol["feed"] or j in self.cards:
                j += 1
            best = min(best, -self.fin_x(j))
        if best == math.inf and self.cards:
            # only end-bin cards left: run the nearest one off the end
            best = min(self.end_x - self.fin_x(j) for j in self.cards)
            best = max(best, 1e-3)
        return None if best == math.inf else best

    def advance(self, mm: float) -> list:
        """The belt moved mm toward the bins. Returns the cards that went off the end (into the last bin)."""
        self.pos += mm
        gone = []
        for j in sorted(self.cards):
            if self.fin_x(j) >= self.end_x - 1e-6:
                gone.append(self.cards.pop(j))
        return gone
