-- What the user says the deck is about (Suggest tab): main and sub themes, themes ruled out, what to work on.
alter table public.decks add column if not exists goals jsonb;
comment on column public.decks.goals is '{main,sub,off,fix,skip,note}: theme picks from the Suggest tab (app/js/deckgoals.js); empty = automatic';
