-- How a card was acquired, and the trade or the opened pack / box it came from (a row in logs, kind trade or opened).
alter table public.items add column if not exists acquired_how text check (acquired_how in ('bought', 'traded', 'opened', 'gift'));
alter table public.items add column if not exists acquired_ref uuid;
alter table public.items add column if not exists acquired_value numeric;
comment on column public.items.acquired_how is 'bought, traded, opened or gift; empty when not known';
comment on column public.items.acquired_ref is 'The logs row it came from: a trade or an opened pack / box. No foreign key: the log can be deleted and the card stays';
comment on column public.items.acquired_value is 'Opened cards: market price of one copy the day it came out of the pack (purchase_price is its share of what the pack cost)';
