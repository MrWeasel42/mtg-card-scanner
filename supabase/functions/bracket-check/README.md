# bracket-check (Supabase Edge Function)

Deployed to the schmidt-tcg Supabase project. The app sends `{ main: [names], commanders: [names] }`; the function asks
Commander Spellbook's bracket estimator (https://backend.commanderspellbook.com/estimate-bracket/) and returns which
cards are Game Changers / mass land denial / extra turns and the deck's combos (two-card or not, speed, land denial,
locks). The app applies Wizards' bracket rules (app/js/bracket.js) to that data.

The deployed source is in the Supabase dashboard (Edge Functions > bracket-check).
