-- The Windows app saves where it is on the home network, so the phone finds it without typing an address.
-- Rows are already locked to their owner (own_select / own_insert / own_update / own_delete). '' = Phone link is off.
alter table public.devices add column if not exists address text not null default '';
