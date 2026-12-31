-- How many copies of a deck line are proxies: a stand-in is physically in the deck, but it's not in the collection.
alter table public.deck_cards add column if not exists proxies integer;
comment on column public.deck_cards.proxies is 'copies of this line that are proxies (0 to qty); empty = none';
