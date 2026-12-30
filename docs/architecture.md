# Schmidt TCG: the four parts and how they fit

1. **Physical scanner/sorter.** The 10-bin machine (`hardware/`).
2. **Sorter software.** The Raspberry Pi app (`machine/sorter`) with its touchscreen and web UI: it identifies cards, sorts them into bins, keeps the machine's collection, and exports. The Windows app (`src/`) is the PC companion.
3. **Phone app (Android).** Built from `android/` with its screens in `app/`. It covers your library (collection, binders, wishlist, decks) plus game night: the phone scanner, card search and prices, rules search with on-phone AI answers, the life counter and the trade calculator. It works offline at the LGS.
4. **Web app.** The same screens in `app/`, served as a web site, for desktop work: inventory, binders and lists, deck building, import and export. Game-night screens (scanner, life, rules, trade) only appear in the phone app.

## Sync

```
 sorter (Pi) ──push──►                       ◄──two-way──  phone app (offline copy on the phone)
                      Supabase "schmidt-tcg"
                      folders / items / decks / deck_cards
                      (each row locked to its owner)
                                             ◄──two-way──  web app (browser copy)
```

- **Account.** One email and password works on all three. The sorter signs in once under Settings → Account and keeps only a refresh token.
- **Phone and web.** Both keep a full copy of the library on the device (IndexedDB). Changes save locally first and sync when there is signal: push dirty rows, then pull everything changed since the last sync. The newest change wins, and deletes are soft (`deleted = true`), so other devices learn about them.
- **Sorter.** It pushes its collection lines with fixed ids, so sending again updates a line instead of adding a copy. Each location becomes a Box, and deletes are sent too. It doesn't pull edits back.
- **Purging deletes.** A daily `pg_cron` job (`public.purge_deleted_rows`, migration `supabase/migrations/20261221160000_purge_deleted_rows.sql`) permanently removes items, folders, decks and deck lines that were deleted more than 30 days ago. Any device (phone, web, sorter) whose last sync is over 29 days old does a full re-sync first: it re-downloads everything and keeps only its own unsent changes from the last 30 days, so purged rows never get pushed back. Devices also drop their own local copies of deletes older than 30 days. The Windows app doesn't sync with the cloud, so it isn't affected.
- **Card data.** Cards aren't stored in Supabase.
  - The phone downloads the sorter's `catalog.sqlite` from the `catalog-latest` release (rebuilt from Scryfall). That gives offline search, prices, rules text, rulings and token links.
  - The web app uses Scryfall's API.
  - The web app's pages inside the Windows app search the card database on that PC (`PcCatalog`, answered by `CatalogQuery.cs`). Scryfall is asked only for cards newer than the database, searches it can't do, the set list, and the collection's daily prices.
  - Library rows keep a small copy of each card's name, set, type and price, so lists show without a lookup.

## Phone-app internals

The app is a WebView serving the bundled `app/` from `https://appassets.androidplatform.net`, plus a `NativeBridge` that provides:

- **Offline catalog:** download, weekly refresh on Wi-Fi, and SQL queries.
- **Scanner:** `ScanActivity`. CameraX feeds on-device ML Kit text recognition, and `CardMatcher` matches the result. The card name picks the card; the collector line (set + number) picks the printing.
- **Rules:** downloaded straight from magic.wizards.com/rules.
- **Gemini Nano:** ML Kit Prompt API on supported phones. It answers only from the rule sections the search found and cites their numbers.
- **File sharing** for exports, and the old **PC-link scanner**.

## Releases

- **Phone APK:** `.github/workflows/android.yml` builds on every push to `android/` or `app/`. Download it at `releases/download/phone-app/SchmidtTCG.apk`.
- **Catalog:** `.github/workflows/catalog.yml` publishes to the `catalog-latest` release.
- **Web app:** Vercel project with `app/` as the root directory. This needs the Vercel GitHub app installed on the repo.
