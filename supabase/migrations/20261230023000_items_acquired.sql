-- The day a card really came home, which is not the day it was typed or scanned in (added_at).
alter table public.items add column if not exists acquired_at date;
comment on column public.items.acquired_at is 'The day the owner got this card, empty when not known';
