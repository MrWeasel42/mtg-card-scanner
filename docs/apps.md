# One app, two screens

The Windows app and the sorter's touchscreen (also at **http://sorter.local:8080** on any phone or PC) are the same
app on two kinds of screen. They share the recognition engine, the card catalog, the bin rules, the review answers
and the export files. Each has the same features, laid out for its screen: a mouse and a big monitor on the PC,
fingers on the 7″ touchscreen.

| Feature | Windows app | Machine screen / its web page |
|---|---|---|
| Start a session: name, Catalog or Sort, bins | Card sorter page for the machine (tokens and set lock too), Start a session for photos. One bin setup for both, also in Settings | Start sorting |
| Set lock (only these sets; with The List locked, List reprints of other sets count) | ✓ | ✓ (one per mode: Catalog, Sort only, Tokens) |
| Continue an unfinished session | Continue session | Start sorting → Or continue a session; Sessions → ⏯ Keep scanning |
| Bin editor: 7 rule kinds, presets | ✓ | ✓ |
| Saved bin setups (★ Save these bins as…) | ✓ Bin setup dropdown, with the presets; picking one applies it, with an Undo (also offered on the machine as "★ name (PC)") | ✓ |
| Identify photos (drop / pick photos, no machine) | Scan page | 🖼 Identify photos (web page) |
| Review tabs: to check / pinned / reviewed, search | ✓ | ✓ |
| ✓ Correct · ≈ printing not listed · ✗ wrong · pick another printing | ✓ | ✓ |
| Every printing of the card, search a name (or the alternate name printed on it, like Barrow-Downs) | ✓ | ✓ |
| Finish, condition, Altered, Misprint, Signed (+ who signed it), note | ✓ | ✓ |
| Proxy: a scanned copy that isn't the real card goes to My proxies (`app/js/proxies.js`, `proxy_added` in `supabase/migrations`) and never in the collection, and fills its spot in a deck. In the web and phone scan list: tap the card, Proxy? | ✓ | ✓ |
| Identify again / turned around (F) | ✓ | ✓ |
| Big side-by-side compare, bottoms only (Z) | ✓ | ✓ (tap the photo) |
| Last card (Backspace), Skip (S), Enter = correct | ✓ | ✓ (keyboard on the web page) |
| Mark all pinned correct | ✓ | ✓ |
| Undo the last answer (U), shortcut list (?) | ✓ | ✓ |
| Rules text and rulings (R on the PC) | ✓ | ✓ |
| Condition hint (worn edges, a hint and not a grade) | ✓ | ✓ |
| "Looks signed?" hint: pen marks the clean print doesn't have; the card waits in the review and only you tick Signed (SignatureHint.cs = engine/signature.py) | ✓ | ✓ |
| Card names and card types suggested while typing | ✓ | ✓ |
| Export: ManaBox, Moxfield, Deckbox, TCGplayer, ROCA, General | ✓ | ✓ (exports.py, same columns) |
| Export formats picked in Settings | ✓ | ✓ |
| Rename / delete a session | Home → Recent sessions, Session history (🗑 goes to the Recycle Bin) | Sessions → a session |
| Run options (scan only, missing price, price by condition, default condition, beep above $, watch list) | Start a session / Settings → Run options | Start sorting → Run options |
| Alerts: beeps, phone push (ntfy), email | Settings → Alerts | Settings → Alerts |
| Saved card lists | Settings → Saved card lists | Settings → Saved card lists |
| A deck from the Decks page as a bin's list or the watch list, whole or only what's missing; stays up to date (`Inventory.Decks.cs` = `deck_list` in `inventory.py`) | Bin editor, Run options | Bin editor, Run options |
| Collection (search with the closest name first, filter, bulk edit, export) | Collection (hidden until switched on in Settings; the Library has the same cards) | Collection |
| Cheap basic lands stay out of the collection's list, count and value, and aren't added from a session, except into a deck's box: normal ones worth $0.50 or less, and full arts worth their own amount or less (starts at $0, none). The amounts are set in the web app's Settings and sync (`logs` row, kind `basicsrule`). `BasicLands.cs` = `basics.py` = `offBasic` in `app/js/views_library.js`; which printings are normal: `app/js/basics_list.js` | ✓ | ✓ |
| Hover labels: rest the mouse on a button to see what it does (`app/js/tips.js` = `machine/sorter/ui/tips.js`, change together) | ✓ | ✓ (web page, with a mouse) |
| Cloud sync of the collection (Schmidt TCG account) | Settings → Account and sync (`CloudSync.cs`) | Settings → Account (`cloud.py`) |
| Graded cards (slabs): added, edited and priced in the web app (`graded.js`). No sales of a grade: an estimate from the rest of the graded market (`gradeEst`), marked as one. The others show the grade (★ TAG 10 #cert), filter and search on it, never add a plain copy to a slab, never change its price and keep it out of packs. They only read the grade, never send it | ✓ Special: graded | ✓ Special: graded |
| A session's cards came out of a pack or box you opened: "Came from" when adding to the collection (`Inventory.Opened.cs` = `opened` in `inventory.py`). Started, priced and split on the web app's Opened packs and boxes page (`app/js/opened.js`) | Session history → Add to collection | A session → Add to collection |
| A binder or box per bin | Its cards go to (bin editor) | Start sorting → a bin |
| Tokens (two passes, front and back paired) | Home → Tokens (`Tokens.cs`) | Tokens mode (`tokens.py`) |
| Scan for a friend | Start a session, then Session history → Send (`FriendSend.cs`) | Start sorting, then the session (`guest.py`) |
| Prices by condition for LP / MP / HP / DMG copies (JustTCG, up to 20 cards a request, at least every 28 days; else a share of the market price). Looked up by the web app (`condRefresh` in `app/js/views_library.js`, `supabase/functions/condition-prices`) and synced as the line's price | Library, Trade (web pages) | Arrives with the sync; the daily price refresh leaves played copies alone |
| Price sources (TCGplayer, Card Kingdom, Cardmarket, Mana Pool, average) | Settings → Prices (`PriceBook.cs`) | Settings → Prices (`pricing.py`) |
| Selling exports (TCGplayer seller, Card Kingdom, sale list) | ✓ | ✓ |
| A–Z sort planner | Home, or a session in Session history (`SortPlanner.cs`) | A session (`planner.py`) |
| Box labels with a QR code | Session history → a session | A session |
| Packs & lots (random packs as a pick list CSV) | Collection → 🎁 Packs & lots | 🎁 Packs & lots |
| Remove a scanned card (undo, "Twice in a row" tab), open a saved session's cards again (`IdentifyViewModel.Reopen.cs`) | Identify page → 🗑 Remove; 🕘 Past sessions → 🔍 Open its cards | |
| A big scan session 100 cards at a time; only the cards on the screen are built and have their pictures in memory (`ResultItemViewModel.Pictures.cs`) | Identify page, every tab | |
| Combine sessions, take them apart again (`IdentifyViewModel.Combine.cs`) | Session history → tick two or more → 🔗 Combine | |
| Keep scanning into a stopped or saved session | Scan page → ▶ Keep scanning; Session history → ▶ Keep scanning into it; Home → Continue session (newest one, not finished) | see Continue |
| History: filters, run again, mark pinned up to a price, add to collection | Session history | Sessions |
| Systems check | Systems check (this PC, plus the machine's own check) | Systems check |
| Assume non-foil when the photo can't tell | ✓ | ✓ |
| Look: Dark / Light / System | ✓ | ✓ |
| The machine's run, pause / stop / emergency stop, empty a bin, scan more, finish later | Card sorter page | ✓ |
| Reviewing a machine session, token pairs | Card sorter page: the machine's own screens inside the app (`MachinePages.cs`, needs WebView2) | ✓ |
| Machine tools (home, doors, levels, tower, feed, motors off, lights) | Card sorter page | Tools |
| Identify on (PC / machine), price while sorting, updates, shut down | Card sorter page | Settings |

Only on one side:

* **Windows only:** the web app's own pages (library, decks, adding a deck list to the collection, card search, trade, rules), shown live inside the app with
  WebView2 (`WebPages.cs`; the web app hides its menu and life counter when `WINAPP` is set), phone link and firewall, the data folders, the card database download (the machine keeps its
  own copy up to date), the compare-view layout.
* **Machine only, because of the hardware:** the live camera view and lens calibration (they need the checkerboard under the camera), screen
  sleep and brightness, the on-screen keyboard.

The sorter only gets what helps scanning and sorting: deck lists, trade tools and the like live in the phone/web app (`app/`),
which has Packs & lots too (`buildPacks` in `views_extra.js`). Its three versions work the same way: change them together.

When you add a feature to one side, add it to the other (or to the list just above, with the reason).

## Rules, run options, collection, alerts

These started in the machine's touchscreen/web app (Python) and are in both apps now, with the same setup JSON and the
same results. In the Windows app: `src/CardScanner.Core/Sorting` (`BinSorter.cs`, `RunOptions.cs`), `Collection`
(`Inventory.cs`, `SessionCards.cs`) and `Alerts/Messenger.cs`. `BinRuleFeatureTests.cs` and `CollectionTests.cs` mirror
`machine/sorter/test_features.py`: change both sides together. The Windows app keeps each session's cards in `cards.json`
in the session's folder; sessions from before that can't be added to the collection.

**Bin rules.** Besides Price, Color, Letters, Rarity, Set, Type and Deck, a bin can now match Mana value, Finish (foil/etched), Release year, Set type, Format legality, Reserved List, Language, Game Changers, Banned, Treatment / frame, Rotating soon, Duplicates (copy N of the same printing or name), a saved Card list, Overflow, or Everything. Under "More" on a bin you can add AND conditions, OR groups, invert a rule (NOT), make it a priority bin (tried first), and set a lot size (the bin takes N cards, then spills to the next fitting bin, then an Overflow bin, then the end bin). "Emptied" on the sorting screen restarts a bin's count.

**Presets.** By mana value, By finish, and "Sift, then sort" (pull out cards worth at least $X, then sort the rest by any key).

**Run options.** Scan only (identify and record, don't sort), price to use when a card has none, price by condition (multipliers per condition), default condition, beep above $X, and a watch list.

**Collection.** A persistent inventory (inventory.sqlite in the data folder). "Add to collection" on a Catalog session stores its cards with store, location and tags (once per card, safe to repeat). Search, filter, sort, bulk edit/delete, and export to ManaBox, Moxfield, Deckbox or TCGplayer.

**History.** Filter sessions by name, mode, state and date; "Run again with these settings"; "Mark pinned correct" with an optional price ceiling.

**Phone camera for the PC.** The phone's scan screen has a Phone / PC switch. On PC (`PcSender.kt`), the phone reads nothing: it takes a picture as soon as a card lies still and looks different from the last one (`CardLook.kt`), and the picture goes to the Windows app's phone link (`PhoneLink.cs`, `AddPhoneScanAsync`), which reads it and lists it for review on the Identify page. It waits while fingers reach over the card (`Fingers.kt`: skin across the edge), at most 6 seconds; a tap takes it anyway. An outline lying on its side has to stay longer before it's taken, as half a card looks like that. The PC also holds a repeat when either of the two pictures left it unsure of the printing and both show the same print (`SameCard.cs` compares the photos; the "Twice in a row" tab uses it too). A copy asked for on the phone (`same=add`) never shows in that tab; the session keeps it (`SessionCard.Copy`). A repeat of the last card is held (`same=hold`) until "another copy" is asked for. Each extra copy is a new picture. Phone scans have no bins, whatever the bin setup says; only the sorter's own do. The picture arrives with the card laid flat and 8% around it, so the PC starts from those corners (`PhoneCorners`) and only searches for the edges itself when that doesn't settle the card. Photos with no card go to "No card found" in that day's folder. The next picture goes out while the PC is still reading the last (`scan-queue`).

**Scanning on the phone itself.** The name is read from the card (`NameIndex.kt`). When the small print can't be read, the card is compared with Scryfall's pictures of its printings (`PrintingLook.kt`), while the next card is scanned.

**A scan session into a deck.** "Finish and put in a deck" (Scan page) and "Put in a deck" (Session history) hand the cards to the web app's own Add to deck sheet (`IdentifyViewModel.Deck.cs` → `#fromscan/…` → `scanFrom` in `scan_deck.js`). When they also go in the collection there, the page tells the Windows app, so it doesn't add them twice. The phone finds the PC by itself: the Windows app saves its address to the account (`DeviceShare.cs`, table `devices`), else the phone looks around the Wi-Fi (`PcLink.find`), also past a VPN where that VPN allows it.

**Friends and sharing** (its own button in every side or bottom menu; web pages, so also the phone app and the Windows app's web pages; not the sorter). A friend is added with a one-time link. Two switches, each off, all friends, or chosen friends: the full library, and what's up for trade (copies marked `items.for_trade`, plus everything in a trade binder). Friends look through it in `app/js/friends.js` and mark what they want. The Windows app and the sorter don't show the list, but they keep it right: a newly scanned copy never joins a line that's up for trade (`AddOne` in `Inventory.cs`, `_add` in `inventory.py`), and a copy split off one stays on the list. Friends always see each other's earned badges (sent up after a sync by `flairSend`) and their title. A few accounts were given one of their own (`friend_flair.title`, no screen can set it); everyone else can turn on a title for what their collection is worth (off to start with, `RANKS` in `friends.js` = `friend_rank` in Supabase, which adds up the value itself). Who may see what is decided by the `friend_*` functions in Supabase (checked by `tools/app-check/friends.sql`).

**Friends' decks** (web pages, `app/js/friend_decks.js`; not the sorter). The third switch on the Friends page: off, all friends, or chosen friends, and then which decks, apart for built decks and ideas: none, all (later ones too), or chosen ones. A deck's own menu has Share with friends. A friend sees them on `#fdecks/<friend>`, always as they are now, and can save a copy. Access is decided in Supabase by `friend_decks_open`; notes, proxies, stand-ins and what the owner has never leave it. Checked by `tools/app-check/friend_decks.sql` and `friend_decks.test.js`.

**Extra copies up for trade** (web pages, `#extras`, so all apps but the sorter). Off to start with. Keep so many of each card, or of each printing, and the rest is on the Up for trade list by itself; a card can have its own number, for any printing or only one. Copies in deck boxes don't count. The settings are one `logs` row (kind `traderule`, explained at `RULE0` in `app/js/ui.js`) and nothing is written on the cards: what's extra is worked out by `extraCopies` in the app and by `friend_trade_auto` in Supabase for what friends see. Change the two together (checked by `tools/app-check/trade_extras.test.js` and `trade_extras.sql`).

**Trades with friends** (web pages too, `app/js/friend_trades.js`, page `#ftrades`; opened from Home, Trade, Friends and a wishlist). When a card on someone's wishlist is in a friend's shared library or trade list, both hear about it (any printing counts; anyone can turn that off for their own wishlist). From those matches come suggested trades, between two people or around three who are all friends. Anyone can also put a trade together by hand, with cash between two people, and send it; the others accept, say no or send it back changed. Once everyone said yes and the cards changed hands, each person's own app updates their own collection and trade history. The rules are in the `friend_trade_*` and `friend_matches` functions in Supabase (checked by `tools/app-check/friend_trades.sql`). News shows while an app is open; nothing is sent to a closed app.

**Wishlist and added cards** (`app/js/wish_got.js`). Every copy that's really added, by hand, from a scan, an import, a deck, an opened box or a trade, takes one copy of the same printing (set, number, finish and language) off the wishlist by itself. The same card in another printing asks first: a message on top of the page, or one list (`#wishcheck`) when there are several, which stays until it's answered. Moving, editing or syncing a card takes nothing off, and undoing an add puts the wishlist back. The questions are rows of the synced `logs` table (`wishask`), so any device can answer them. The Windows app and the sorter don't have the wishlist: they send what a session added to `wish_added` in Supabase, which has the same rules (checked by `tools/app-check/wish_added.sql`).

**Systems check.** One screen testing software, storage, Pi temperature, card reader, PC link, motor board, servo and beam boards, level sensors, camera and lights (hardware is skipped while sorting).

**Alerts.** Beeps and toasts for stoppages, valuable cards, watch-list hits, completed lots and finished sessions, plus optional phone push (ntfy topic) and email (SMTP) for the same events.
