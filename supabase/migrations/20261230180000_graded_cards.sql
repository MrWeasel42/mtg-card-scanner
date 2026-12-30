-- Graded cards (slabs): PSA, BGS, CGC, SGC, TAG and others.
-- items.grade: {co: "TAG", g: "10", tier: "", cert: "Y6304908", v: 412.5, n: 4, from: "2026-10-03", to: "2026-12-12", at: when it was
-- looked up, my: a value typed in by hand}. Empty = not graded. v = the average of the latest sales of that exact grade.
alter table public.items add column if not exists grade jsonb;
comment on column public.items.grade is 'Graded copy: {co, g, tier, cert, v, n, from, to, at, my} (app/js/graded.js); empty = not graded';

/** A slab is worth what that grade sells for. The sorter and Windows apps refresh prices daily from the ungraded market price, and
    versions from before this don't know about grades: whatever they send, the line keeps its graded price. */
create or replace function public.graded_price() returns trigger language plpgsql set search_path to '' as $$
declare p numeric;
begin
  if jsonb_typeof(new.grade) = 'object' then
    p := coalesce(case when jsonb_typeof(new.grade -> 'my') = 'number' then (new.grade ->> 'my')::numeric end,
                  case when jsonb_typeof(new.grade -> 'v') = 'number' then (new.grade ->> 'v')::numeric end);
    if p is not null then new.price := p; end if;
  end if;
  return new;
end $$;
create or replace trigger graded_price before insert or update on public.items for each row execute function public.graded_price();

-- Sales by grade from CardSight, filled by the graded-cards edge function. One answer has every company and grade of a printing.
create table if not exists public.graded_prices (
  card_id    text not null,                          -- Scryfall id
  finish     text not null default 'nonfoil',
  source_id  text,                                   -- CardSight's id for the card, so it's only searched for once
  sales      jsonb not null default '{}'::jsonb,     -- {"TAG|10|": {v, n, from, to, last: [[price, day, title]]}}
  checked_at timestamptz not null default now(),
  primary key (card_id, finish)
);
-- One row per request sent to CardSight, to stay inside the free plan (750 a month)
create table if not exists public.graded_lookups (
  id   bigint generated always as identity primary key,
  at   timestamptz not null default now(),
  kind text not null default '',
  note text not null default ''
);
-- No policies on purpose: only the edge function (service role) reads and writes these.
alter table public.graded_prices enable row level security;
alter table public.graded_lookups enable row level security;
revoke all on public.graded_prices, public.graded_lookups from anon, authenticated;

/** The CardSight key ("cardsight_key" in Supabase Vault), only for the account that saved it ("cardsight_owner"). */
create or replace function public.graded_key(uid uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select k.decrypted_secret from vault.decrypted_secrets k
  where k.name = 'cardsight_key'
    and exists (select 1 from vault.decrypted_secrets o where o.name = 'cardsight_owner' and o.decrypted_secret = uid::text)
$$;
/** Saves the key typed into Settings. Only the owner of this app (the account the JustTCG key belongs to) can. */
create or replace function public.graded_key_save(uid uuid, k text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare s uuid;
begin
  if not exists (select 1 from vault.decrypted_secrets o where o.name = 'justtcg_owner' and o.decrypted_secret = uid::text) then return false; end if;
  select id into s from vault.secrets where name = 'cardsight_key';
  if s is null then perform vault.create_secret(k, 'cardsight_key'); else perform vault.update_secret(s, k); end if;
  select id into s from vault.secrets where name = 'cardsight_owner';
  if s is null then perform vault.create_secret(uid::text, 'cardsight_owner'); else perform vault.update_secret(s, uid::text); end if;
  return true;
end $$;
revoke all on function public.graded_key(uuid) from public, anon, authenticated;
revoke all on function public.graded_key_save(uuid, text) from public, anon, authenticated;
grant execute on function public.graded_key(uuid) to service_role;
grant execute on function public.graded_key_save(uuid, text) to service_role;
