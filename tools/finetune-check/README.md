# Fine tune check

Runs the app's synergy / Fine tune analysis (app/js/bracket.js, power.js, synergy.js, playstyles.js, deckgoals.js, finetune.js, winplan.js, swaps.js) on deck lists
outside the app, to check results across many decks.

- `pre.js`: stand-ins for the app globals the analysis needs (Scryfall lookups, the combo check, color identity).
- `drv.js`: `__analyze(deck)` → a one-line summary (bracket, power, balance, payoffs, top picks, swaps, cuts, combos).
- `nodetest.js decks.json [name]`: runs it in Node (set `NODE_USE_ENV_PROXY=1` behind a proxy). Each deck is
  `{ id, name, b, cmd: [names], main: [[name, qty], ...] }`.
