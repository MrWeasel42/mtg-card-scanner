# How card recognition works (v0.2)

## Why not just match the picture?
v0.1 matched the whole card image against every printing's fingerprint. On 45 real phone photos it named the
wrong card 19 times: most modern cards share the same frame layout, so lighting, glare and sleeves were enough
to tip it to a different card. The crops themselves were fine.

## The pipeline
1. **Find the card** in the photo and straighten it (`Vision/CardDetector`). Works raw, single- and
   double-sleeved on a plain background.
2. **Read the name** (`Ocr/CardTextReader`, PaddleOCR PP-OCRv3 models bundled as ONNX). The top 20% of the
   card is read both ways up; each line (and words on the same row joined together) is fuzzy-matched against
   every card name (`Recognition/CardIndex`, ratio = 2·LCS / total length, min 0.85). If nothing matches,
   the whole card is read (borderless/showcase cards put the name elsewhere; min 0.90, 5+ letters).
   Tokens, emblems and art cards are never matched by name.
3. **Which way up?** Each orientation is scored by its best name reading plus how well the picture matches
   that card; the better one wins.
4. **Read the collector line** (bottom-left small print), e.g. `R0381 DSK • EN` → number 381, set DSK,
   non-foil. `★` = foil, `•` = non-foil (`Recognition/CollectorLine`).
5. **Score printings** of the card named (plus anything the collector line points at directly):

   `2 × picture similarity + name score + 0.30 (number matches) + 0.20 (set matches) + 0.50 (both match)`

   Old-card rules (skipped when set and number both match):
   - **Border colour** (`Vision/CardBorder`): a clearly white border rules out black/gold-bordered printings
     (−0.40) and vice versa. Tells 4th Edition/Revised from Alpha/Beta.
   - **Copyright year** (e.g. `©1995`): +0.25 for printings released that year.
   - **Unlikely printings** (collector-only reprints, Summer Magic, Anthologies/Battle Royale/Beatdown/Deckmasters): −0.20.

6. **Confidence**
   - *Pinned*: name, set and number all agree.
   - *Flagged* (needs a look): name and collector line unreadable; picture disagrees with an unpinned match;
     or look-alike printings of the same card differ a lot in price (e.g. Alpha/Beta/Unlimited/Revised
     duals, which have no collector line).

7. **Second look** (`Recognition/SecondLook`, once the top match's catalog image is downloaded): the photo is lined up
   with that image, so it's known exactly where the small print is. If set code and number hadn't settled the printing, the
   bottom-left is read again there, at double size. It counts only if set code *and* number match exactly one candidate of that
   card; a possible List reprint, or a card outside a set lock, is left alone. On 43 of the hardest graded phone photos it
   settled 9 (5 of them not pinned before), all correct. The usual cause: a crop a little too low or high, so the first read got rules text.

The review screen shows close-ups of the set symbol and the bottom edge; `Vision/CardRegions` says where they are on each frame.

## Measured on real photos (336 phone photos: raw, single and double sleeved)
Name read: 98%. Exact printing pinned by set + number: 72% (raw 67%, single 71%, double 82%).
Only 5 cards flagged. Older cards with no collector line rely on picture + border + year.

## Added Dec 31, 2026
- **Promo pack stamp.** PTDM #118p prints TDM 118, so only the foil planeswalker symbol in the picture's corner tells them apart
  (`PromoStamp.cs`, `PromoTwin.cs`). 120 phone scans: 118 right, 2 unsure, none wrong. Unsure = flagged. Both versions are always offered.
- **A letter in the number.** Since 2023 the number has four digits with zeros in front, so "P 090S" can only be 0905 or 0908 (Cryptic Command SLD #905).
  Both count as read; if two printings of the same card fit the guess, it isn't pinned. "Secret Lair" printed next to it counts as SLD.
- **Wrong card.** The search after "✗ Wrong card" lists the card you pick by what the small print fits, then by look. The log keeps what the
  scanner had found, with rank 0 and the right card next to it.
- **Prerelease date.** POTJ #126s prints OTJ 126, plus a gold date on the picture (`DateStamp.cs`): found on both real ones, and on no other
  card in 146 photos.
- **"Illus." = old frame.** Newer frames print a paintbrush, so a read "Illus." rules out every printing with a newer frame (RVR #407 vs #283).
- **Its only printing.** The name is enough when nothing else is left (other printings ruled out by border, frame, List symbol or stamp).
- **Unsure cards** list their other printings by themselves, closest look first (`ByLook`, then `DetailCompare`).
- **Saved sessions** are looked at again when opened (`IdentifyViewModel.LookAgain.cs`); raise `LookVersion` when the rules get better.
- **Rainbow shimmer** was tried as a foil clue and dropped: plain blue cards and two-color lands score as high as foils.

## Known limits
- Non-English cards aren't in the catalog (English only by design); they get flagged.
- Pre-2015 cards have no set code/number on them, so the edition comes from the picture alone.
- Foil detection uses the ★/• marker (and the 1999–2003 shooting star); the bigger star some newer old-frame foils have). When no mark can be read, strong rainbow shimmer in the photo (`Shimmer.cs`, compared with the clean picture) fills in foil and still asks: 46 of 108 foils reach it, none of 297 non-foils (Dec 31, 2026). No shimmer says nothing. The machine's low-angle sheen LED is wired and switchable (`hw.sheen`), but no foil check uses it yet: see the card sorter notes.

## On the card sorter (Raspberry Pi 5)
The machine carries its own copy of this engine (`machine/sorter/engine/`, Python): same catalog, AI model, text-reader
models and rules, including the checks after recognition (crop refine, ★/• mark, detail compare). It identifies
whenever the PC app isn't connected (see machine/README.md, **Identifying**). The **Pi engine** workflow
(`.github/workflows/pi-engine.yml`) runs `tools/CardScanner.Parity` (this C# engine) and `tools/pi_parity` (the Pi's)
on the same photos and fails if they disagree on the card or the pin too often. Any change to the scoring here must be
made there too.


## Optional catalog columns

Newer catalog builds also store mana value (`cmc`), Reserved List (`reserved`) and per-format legality (`legal`). The machine detects these columns at load; with an older catalog, rules that depend on them simply never match. Publish a new catalog release to enable them.
