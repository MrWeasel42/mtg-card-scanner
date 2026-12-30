-- Which finish of the printing is in the deck. Empty = not said: normal, or foil when the printing only comes in foil.
alter table public.deck_cards add column if not exists finish text;
comment on column public.deck_cards.finish is 'nonfoil, foil or etched; empty when not said';
