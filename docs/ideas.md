# Ideas for the card sorter: quality of life, new features, and a bigger app

Status checked against the code on Dec 21, 2026 (by reading it, not by running it on the machine): nearly everything in A
and B is already built. "Built" below means in the sorter app (`machine/sorter`) or the phone/web app (`app/`).

**Built:** A1-A15 (A10 through the set picker's year buttons on Set rules), B1, B2, B4-B12, B13 (rotation; Pauper
through the Format rule; a cube list through the Card list rule), B14, B15 in the phone/web app, and phases 1-3 of section C.

## Eric's answers (Dec 21)

| # | From | Question | Answer |
|---|------|----------|--------|
| 1 | A16 | Sorter: remember the set lock separately for Catalog, Sort only and Tokens (one shared set lock today) | **Yes** (Dec 21) |
| 2 | B3 | Flag Universes Beyond / reflavored cards, and cards whose printed text differs from Oracle where Scryfall has it | **No** (Dec 21) |
| 3 | B15 | Life counter on the sorter's touchscreen too (phone/web app already has it) | **No** (Dec 21) |
| 4 | A1, A3 | Windows: suggestions while typing card names in card lists and creature types in Type rules | **Yes** (Dec 21) |
| 5 | A14 | Windows: undo the last review answer, and a keyboard shortcut cheat sheet | **Yes** (Dec 21) |
| 6 | B2 | Windows: rules text and rulings on the review screen | **Yes** (Dec 21) |
| 7 | B12 | Windows: the edge-wear condition hint on the review screen | **Yes** (Dec 21) |

**All the yeses are built (Dec 21).** Also changed the same day: a set lock with The List (PLST) in it counts List reprints of
other sets; the sorter's "Decks, tokens & trades" page is gone except for Packs & lots, which is now in all three apps.
That retires B8, the token inventory of B10, B11's chart and B9 on the sorter; the phone/web app keeps its own.

**Scope rule (Eric, Dec 21):** the sorter gets only what helps scanning and sorting (bin setups, CSVs, sorting settings).
Deck lists, bracket checks, life counter and the like belong in the phone/web app, not on the machine.

The original list is kept below for reference.

## Already done this round
- Set picker: type a set name or code and pick from a list (set bin rule, set lock, photo import).
- Language bin rule (non-English / chosen languages).
- Token mode (two passes, single / double / ad back, flip cards), double-faced flip in review.

## A. Quality of life (found by going through every screen and setting)

| # | Where | Change |
|---|-------|--------|
| A1 | Card list / Deck list / Watch list | Card-name autocomplete: type "lightn", pick "Lightning Bolt". Right now you paste or type full names by hand. |
| A2 | Review: "Not listed? Search a card name" | Live results while typing (same dropdown), instead of typing then pressing Search. |
| A3 | Type rule and Collection "Type contains" | Dropdown of card types and creature subtypes with autocomplete (Dwarf, Equipment, Treasure...). Free text today. |
| A4 | Tags (add to collection, edit, filters) | Chips with autocomplete from tags you already used, so "trade-binder" is never typed two ways. |
| A5 | Store / location / default store | Dropdown of existing values plus "new..." (add-to-collection already suggests them; Settings and edit don't). |
| A6 | Letters rule | Tap-letters grid or range chips (A-F, G-M, N-Z) instead of typing "A-F, Q". |
| A7 | Price rule | Quick buttons ("Bulk under $0.25", "$0.25-$1", "$1-$5", "$5+") that fill from/to. |
| A8 | Duplicates ("Copies") rule | Plain choices: "First copy only", "2nd copy and later", "5th copy and later" instead of "copy number from / to". |
| A9 | Release year rule | Presets: "Pre-2003 (old border)", "2003-2014", "Last 3 years", plus the year boxes. |
| A10 | Set rule groups ("Sort by set") | Use the set picker there too, with "all sets from a release year" buttons. |
| A11 | Collection filters | Set picker, rarity / color / language dropdowns as chips (sets are a text box today). |
| A12 | Notifications settings | Email presets (Gmail, Outlook, iCloud) fill the server and port; "Send test" buttons for email and phone push. |
| A13 | Bins | Name your bins ("Bin 3 = Trade binder"); the name shows on the run screen and in labels. |
| A14 | Review | A shortcut cheat-sheet overlay, and "Undo last decision". |
| A15 | Sessions list | Date range picker and set filter instead of typed dates. |
| A16 | Start screen | Remember per-mode settings (Tokens vs Catalog) so switching modes doesn't reset your set lock. |

## B. New feature ideas from the research

Sources: Wizards' Commander ban announcements and Game Changers list, Scryfall's card and printed-text docs, ManaBox / Moxfield / Archidekt feature lists, Roca / PhyzBatch / CardMill sorters.

| # | Idea | Why / how |
|---|------|-----------|
| B1 | Game Changers + banned rule | A bin rule "Game Changer" and "Banned in Commander" (and other formats). The Game Changers list and ban list change several times a year (Biorhythm unbanned and Farewell added Feb 9 2026). Scryfall exposes these on each card; we'd add them to the catalog and refresh with every rebuild. Great for sorting out cards for bracket 3-4 decks. |
| B2 | Rules text and rulings on the review screen | Show the Oracle text and Scryfall rulings for the card under review (cached offline). Helps tell similar printings apart and answers "what does this do". |
| B3 | Oracle vs printed text ("errata finder") | Honest limit: Scryfall only records printed text for non-English cards and a few English ones (reflavored Universes Beyond), not for every old card. So a full "errata'd cards" bin isn't possible from data alone. What we CAN do: flag cards that have printed text different from Oracle where Scryfall has it, and flag Universes Beyond / reflavored printings. Reading the printed text with OCR and diffing it against Oracle is possible later but is a big accuracy project. |
| B4 | Treatment rule | Bin by borderless, showcase, extended art, full art, retro frame, Secret Lair, serialized, promo type (the catalog already has promo types and frame). Quick win for sorting collector-booster pulls. |
| B5 | Full-sort planner | Your sorter has 10 bins; a multi-pass plan can fully alphabetize (or sort by set then collector number) any size stack: the app tells you "pass 1: sort by first letter into bins 1-9, then restack bins in this order for pass 2...". Roca offers "Set, Name" and "Name, Set" sorts; this would do it with your machine and show you each restack step. |
| B6 | Storage box labels | Print labels for each box/bin ("Set MH3 #1-120", "A-C") from the sort result, with a QR code that opens that box in the collection. |
| B7 | Selling exports | TCGplayer seller CSV, Card Kingdom buylist upload, eBay-style list, with condition and your price floor. Pairs with your TCGplayer price tool. |
| B8 | Deck helper | Paste a Moxfield/ManaBox deck list: "which of these do I own, where are they (bin/box), what's missing, what's in no deck". Deck bins already pull cards; this adds the report and the "put it back" list. |
| B9 | Playset / trade-binder planner | Keep 4 of each, flag the extras as trade bait; show cards that are in no deck and priced over $X. |
| B10 | Token inventory + "tokens needed" for a deck | You asked for this earlier. Token mode saves pairs; this adds the inventory page and a list of tokens a deck makes (from Scryfall's token links) vs what you own. |
| B11 | Collection value history | Snapshot total value daily; chart over time; biggest movers; "sell now" alerts. |
| B12 | Condition hint | CardMill lists AI condition grading as planned. Needs a higher resolution camera than a phone-quality one; a hint ("edges look worn") rather than a grade. Later. |
| B13 | Rotation / format helper | Standard rotation: bin "rotating out soon" cards; Pauper-legal commons; cube list match. Mostly rules using legality data we already have. |
| B14 | Pack / lot builder | Roca has a pack creator (customizable rarity quantities): build "bulk lots" or random packs from the sorted bins (e.g. 3 commons, 1 uncommon, 1 rare). |
| B15 | Playgroup tools | Life counter, commander damage, turn timer in the touchscreen app. Cheap to build, but many free apps do it better; low priority. |

## C. Should this become a full ManaBox-style app?

What ManaBox does today: offline card and set search with filters, camera scanning, prices from TCGplayer / Card Kingdom / Cardmarket / Cardhoarder, decks in folders with stats (curve, mana production) and EDHREC, binders and lists, a deck simulator, rules and legalities, a trade tool, sharing. The free tier limits folders; Pro is a subscription. It has no public sync API (CSV import/export is the integration point), and reviewers ask for cross-device sync. Moxfield adds a playtester, Commander brackets and Game Changers, tags and collection tracking. Archidekt adds combo finding, collaboration and custom cards. Commercial sorters (Roca, PhyzBatch, CardMill) stop at "sort + CSV export", with deck syncing only planned by CardMill.

My honest take: don't rebuild all of ManaBox. The deck simulator, rules reader, EDHREC and polished mobile UX are years of work and ManaBox already does them well, and it's your main app. Build the parts that only your machine can do and make them sync:

Phase 1 (small): a collection web app on the sorter itself, reachable from your phone on your network: search and filter what you own, see which bin / box / binder each card is in, value, tags, token inventory. The inventory database for this already exists on the machine.
Phase 2: phone scanning into the same collection. A web page that opens the phone camera, sends the photo to the same recognizer, and adds the card, with the same review and flip screens. Caveat: phone browsers only allow the camera on secure (HTTPS) pages, so this needs a small setup step.
Phase 3: binders, wishlists and deck lists (plain lists with "owned / missing" and where the cards are), plus two-way CSV with ManaBox and Moxfield (export every session now; import your existing ManaBox collection so the machine knows what you own).
Skip or link out: deck simulator and playtester (use Moxfield), rules reader (link the Comprehensive Rules; a searchable local copy is possible but low value), life counter (see B15).

Tell me which phase, if any, you want first.
