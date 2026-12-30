-- Prices by condition (LP / MP / HP / DMG) from JustTCG, kept so a card is only looked up again when its price is old.
-- Filled by the condition-prices edge function. The JustTCG key is NOT here: it's in Supabase Vault as "justtcg_key",
-- with "justtcg_owner" = the user it belongs to (the free plan is for personal use, so only that account may use it).

create table if not exists public.condition_prices (
  card_id    text primary key,                       -- Scryfall id
  prices     jsonb not null default '{}'::jsonb,     -- {"nonfoil": {"LP": [12.5, <unix time of the price>]}, "foil": {…}}
  found      boolean not null default false,         -- false: JustTCG doesn't know this printing
  checked_at timestamptz not null default now()
);
-- One row per request sent to JustTCG, to stay inside the plan (1,000 a month, 100 a day)
create table if not exists public.condition_lookups (
  id    bigint generated always as identity primary key,
  at    timestamptz not null default now(),
  cards integer not null,
  kind  text not null default '',
  note  text not null default ''
);
-- No policies on purpose: only the edge function (service role) reads and writes these.
alter table public.condition_prices enable row level security;
alter table public.condition_lookups enable row level security;
revoke all on public.condition_prices, public.condition_lookups from anon, authenticated;

/** The JustTCG key, but only for the account it belongs to. */
create or replace function public.condition_price_key(uid uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select k.decrypted_secret from vault.decrypted_secrets k
  where k.name = 'justtcg_key'
    and exists (select 1 from vault.decrypted_secrets o where o.name = 'justtcg_owner' and o.decrypted_secret = uid::text)
$$;
revoke all on function public.condition_price_key(uuid) from public, anon, authenticated;
grant execute on function public.condition_price_key(uuid) to service_role;
