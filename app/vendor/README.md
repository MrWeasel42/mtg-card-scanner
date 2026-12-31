# Bundled icon fonts (work offline)

- **Mana** by Andrew Gioia (mana-font 1.18.0, MIT; font under SIL OFL 1.1): mana and card-type symbols. https://github.com/andrewgioia/mana
  Cut down to the symbols the apps draw (tools/shrink_mana.py).
- **Keyrune** by Andrew Gioia (keyrune 3.19.0, font under SIL OFL 1.1, CSS GPL-3.0; see LICENSE-keyrune.md): set symbols. https://github.com/andrewgioia/keyrune
- `keyrune-codes.js` lists the set codes Keyrune has, so unknown codes fall back to their parent set.

# Text reader for scanning in the browser (`ocr/`)

Loaded only when someone scans on a phone or tablet in a browser; reading happens on the device.

- `lib.js`, `tesseract-core*.wasm`: tesseract-wasm 0.11.0 by Robert Knight (BSD-2-Clause, see ocr/LICENSE-tesseract-wasm.md),
  which contains Tesseract OCR and Leptonica. https://github.com/robertknight/tesseract-wasm
- `eng-small.traineddata`: English from tessdata_fast (Apache 2.0) with its dictionaries taken out: 409 KB instead of 4.1 MB, and
  card names read just as well (31 of 40 real photos either way). https://github.com/tesseract-ocr/tessdata_fast

Mana and set symbols are © Wizards of the Coast.
