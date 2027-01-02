# bracket-check (Supabase Edge Function)

Deployed to the schmidt-tcg Supabase project. The app sends `{ main: [names], commanders: [names] }`; the function asks
Commander Spellbook's bracket estimator (https://backend.commanderspellbook.com/estimate-bracket/) and returns which
cards are mass land denial / extra turns and the deck's combos (two-card or not, land denial, locks, what they need). The
estimator answers with `reasons` (a rule, and the cards or combo ids that trigger it); Find My Combos has the combos
themselves. If the answer has no `reasons`, the function returns an error, so a format change can't read as "no combos". The app applies Wizards' bracket rules (app/js/bracket.js) to that data.

Combos that need more than their named cards ("a permanent castable for {C}") also get `lacks`: the needs that nothing else
in the deck fills, looked up on Scryfall. The app doesn't count those combos.

The deployed source is in the Supabase dashboard (Edge Functions > bracket-check).
