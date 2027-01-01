-- The owned card standing in for a deck line until the real one is bought. The deck list itself doesn't change.
alter table public.deck_cards add column if not exists standin jsonb;
comment on column public.deck_cards.standin is 'owned card in this line''s place for now: {"id": card id, "name": card name}; empty = none';
