-- Deck links: "Share" on a deck makes a link anyone can open to see that deck list and save their own copy.
-- A share is a copy of the list taken when Share was tapped (cards: [{id, n: name, q: qty, b: board, f: finish, c: tags, mv, t: type line,
-- ci: colors}]), so nothing else of the owner's (collection, prices paid, places, notes, email) is ever in it. One link per deck: sharing
-- again puts the current list behind the same link. The id is random and can't be guessed or listed.
create table if not exists public.deck_shares (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  deck_id uuid not null,
  name text not null check (length(name) <= 300),
  format text not null default 'commander' check (length(format) <= 40),
  cover_card_id text check (length(cover_card_id) <= 60),
  cards jsonb not null check (jsonb_typeof(cards) = 'array' and length(cards::text) <= 400000),
  updated_at timestamptz not null default now(),
  unique (user_id, deck_id)
);
alter table public.deck_shares enable row level security;
create policy own_select on public.deck_shares for select to authenticated using ((select auth.uid()) = user_id);
create policy own_insert on public.deck_shares for insert to authenticated with check ((select auth.uid()) = user_id);
create policy own_update on public.deck_shares for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy own_delete on public.deck_shares for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.deck_shares from anon;
-- the link's id is always the random one made here, never one the app sends
revoke all on public.deck_shares from authenticated;
grant select, delete on public.deck_shares to authenticated;
grant insert (deck_id, name, format, cover_card_id, cards), update (deck_id, name, format, cover_card_id, cards) on public.deck_shares to authenticated;
create or replace trigger touch_updated_at before update on public.deck_shares for each row execute function public.touch_updated_at();

/** The one way to read someone else's share: with its exact id. Signed in or not. A deleted deck's link stops working.
    mine = the deck's id, only for its owner. */
create or replace function public.shared_deck(share_id text) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('name', s.name, 'format', s.format, 'cover', s.cover_card_id, 'cards', s.cards, 'at', s.updated_at,
    'mine', case when s.user_id = (select auth.uid()) then s.deck_id end)
  from public.deck_shares s
  where s.id = share_id and exists (select 1 from public.decks d where d.id = s.deck_id and d.user_id = s.user_id and not d.deleted)
$$;
revoke all on function public.shared_deck(text) from public;
grant execute on function public.shared_deck(text) to anon, authenticated;
