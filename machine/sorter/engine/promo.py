"""Promo pack and prerelease versions of a card print the regular card's set code and number (PTDM #118p prints TDM 118): only a
stamp in the picture tells them apart. A copy of src/CardScanner.Core/Catalog/PromoTwin.cs."""
from __future__ import annotations

DOUBT = "Might be the promo pack version — check the picture's bottom right corner for the planeswalker stamp."


def printed(set_code: str, number: str) -> tuple[str, str]:
    """The set code and number printed on the card."""
    if len(set_code) > 3 and set_code[0] in "pP" and len(number) > 1 and number[-1] in "ps" and number[0].isdigit():
        return set_code[1:], number[:-1]
    return set_code, number


def _twin(c) -> bool:
    return printed(c.set_code, c.collector_number)[0] != c.set_code


def is_stamped(c) -> bool:
    return _twin(c) and c.collector_number[-1] == "p" and "stamped" in (getattr(c, "promo_types", "") or "")


def is_dated(c) -> bool:
    """The prerelease version, with the date stamped on it."""
    return _twin(c) and c.collector_number[-1] == "s"


def same(a, b) -> bool:
    x, y = printed(a.set_code, a.collector_number), printed(b.set_code, b.collector_number)
    return a.name == b.name and x[0].lower() == y[0].lower() and x[1].lower() == y[1].lower()


def version(card, stamped: bool, among):
    """Of the versions that print the same as this card, the one with (or without) the planeswalker stamp."""
    return next((c for c in [card, *among] if same(c, card) and is_stamped(c) == stamped and not is_dated(c)), None)


def dated(card, among):
    """Of these, the prerelease version of a regular card. None for the promo pack and prerelease versions themselves."""
    return None if is_stamped(card) or is_dated(card) else next((c for c in among if is_dated(c) and same(c, card)), None)


def matters(card, among) -> bool:
    """There is a stamped and a plain version among these, so the stamp decides."""
    return version(card, True, among) is not None and version(card, False, among) is not None
