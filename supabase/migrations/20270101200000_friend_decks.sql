-- Friends' decks: a third thing to share, next to the library and the trade list (20261231050000_friends.sql). Who sees them is off, all
-- friends, or chosen friends (friends.decks). Which ones is set apart for built decks and for ideas: none, all (later ones too), or the
-- chosen ones (friend_decks). Friends read the deck as it is now, not a copy, and only through friend_decks_list and friend_deck: never
-- notes, proxies, stand-ins, which cards the owner has, places, folders or goals.
alter table public.friend_names add column if not exists decks text not null default 'off' check (decks in ('off', 'all', 'some')),
  add column if not exists decks_built text not null default 'off' check (decks_built in ('off', 'all', 'some')),
  add column if not exists decks_ideas text not null default 'off' check (decks_ideas in ('off', 'all', 'some'));
alter table public.friends add column if not exists decks boolean not null default false;      -- user_id chose friend_id to see their decks (counts when it's set to 'some')
create table if not exists public.friend_decks (
  deck_id uuid primary key references public.decks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade
);
create index if not exists friend_decks_user on public.friend_decks (user_id);
alter table public.friend_decks enable row level security;
revoke all on public.friend_decks from anon, authenticated;

/** The decks of someone's that the one asking may see right now. */
create or replace function public.friend_decks_open(owner uuid) returns setof public.decks language sql stable security definer set search_path to '' as $$
  select d.* from public.friends f join public.friend_names n on n.user_id = f.user_id join public.decks d on d.user_id = f.user_id and not coalesce(d.deleted, false)
  where f.user_id = owner and f.friend_id = (select auth.uid()) and (n.decks = 'all' or (n.decks = 'some' and f.decks))
    and case case when coalesce(d.built, false) then n.decks_built else n.decks_ideas end when 'all' then true when 'some' then exists (select 1 from public.friend_decks c where c.deck_id = d.id and c.user_id = owner) else false end
$$;

/** What the page with a friend's decks shows: one line a deck, with its picture, colors, commander and number of cards (as deckInfo in views_decks.js). */
create or replace function public.friend_decks_list(friend uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'format', d.format, 'built', coalesce(d.built, false), 'n', c.n, 'cmd', c.cmd,
    'art', coalesce(nullif(d.cover_card_id, ''), c.art), 'ci', case when c.cmd is null then c.ci else c.cci end, 'at', greatest(d.updated_at, c.at)) order by lower(d.name), d.id), '[]'::jsonb)
  from public.friend_decks_open(friend) d cross join lateral (
    select coalesce(sum(x.qty) filter (where x.board in ('commander', 'main') and not x.deleted), 0) as n, max(x.updated_at) as at,
      string_agg(x.name, ' + ' order by x.name) filter (where x.board = 'commander' and not x.deleted) as cmd,
      (array_agg(x.card_id order by x.board = 'commander' desc, x.mana_value desc nulls last, x.id) filter (where x.board in ('commander', 'main') and not x.deleted))[1] as art,
      string_agg(distinct x.colors, '') filter (where x.board = 'commander' and not x.deleted) as cci, string_agg(distinct x.colors, '') filter (where x.board = 'main' and not x.deleted) as ci
    from public.deck_cards x where x.deck_id = d.id and x.user_id = friend) c
$$;

/** One deck of a friend's, in the form of a deck link (sharePack in deck_share.js). Null when it isn't shared. */
create or replace function public.friend_deck(friend uuid, deck uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('name', d.name, 'format', d.format, 'cover', d.cover_card_id, 'built', coalesce(d.built, false),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('id', x.card_id, 'n', x.name, 'q', x.qty, 'b', x.board, 'f', x.finish, 'c', x.category, 'mv', x.mana_value, 't', x.type_line, 'ci', x.colors) order by x.name, x.id), '[]'::jsonb)
      from public.deck_cards x where x.deck_id = d.id and x.user_id = friend and not x.deleted))
  from public.friend_decks_open(friend) d where d.id = deck
$$;

/** Choose decks of mine, or not. How many of them the cloud knows: a deck made a moment ago may not be there yet. */
create or replace function public.friend_decks_choose(ids uuid[], chosen boolean) returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
  select count(*) into n from public.decks d where d.id = any (ids) and d.user_id = auth.uid();
  if chosen then insert into public.friend_decks (deck_id, user_id) select d.id, d.user_id from public.decks d where d.id = any (ids) and d.user_id = auth.uid() on conflict do nothing;
  else delete from public.friend_decks where deck_id = any (ids) and user_id = auth.uid(); end if;
  return n;
end $$;

/** As before, with 'decks' (who sees them), 'decks_built' and 'decks_ideas' (which ones). */
create or replace function public.friend_share(what text, who text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if what = 'library' then update public.friend_names set library = who where user_id = auth.uid();
  elsif what = 'trades' then update public.friend_names set trades = who where user_id = auth.uid();
  elsif what = 'decks' then update public.friend_names set decks = who where user_id = auth.uid();
  elsif what = 'decks_built' then update public.friend_names set decks_built = who where user_id = auth.uid();
  elsif what = 'decks_ideas' then update public.friend_names set decks_ideas = who where user_id = auth.uid();
  else raise exception 'share what?'; end if;
  if not found then raise exception 'name first'; end if;
end $$;
create or replace function public.friend_share_with(what text, friend uuid, chosen boolean) returns void language plpgsql security definer set search_path to '' as $$
begin
  if what = 'library' then update public.friends set library = chosen where user_id = auth.uid() and friend_id = friend;
  elsif what = 'trades' then update public.friends set trades = chosen where user_id = auth.uid() and friend_id = friend;
  elsif what = 'decks' then update public.friends set decks = chosen where user_id = auth.uid() and friend_id = friend;
  else raise exception 'share what?'; end if;
end $$;

/** As before, with my deck switches and chosen decks (deck_ids), and per friend whether I chose them for decks and how many they show me (decks_open). */
create or replace function public.friend_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object('name', n.name, 'library', n.library, 'trades', n.trades, 'decks', n.decks, 'decks_built', n.decks_built, 'decks_ideas', n.decks_ideas) from public.friend_names n where n.user_id = (select auth.uid())), '{}'::jsonb)
    || coalesce((select jsonb_build_object('title', coalesce(l.title, case when l.show_rank then l.rank end), 'given', l.title is not null, 'ranked', l.show_rank) from public.friend_flair l where l.user_id = (select auth.uid())), '{}'::jsonb)
    || jsonb_build_object('deck_ids', coalesce((select jsonb_agg(c.deck_id) from public.friend_decks c where c.user_id = (select auth.uid())), '[]'::jsonb))
    || jsonb_build_object('friends', coalesce((select jsonb_agg(jsonb_build_object('id', f.friend_id, 'name', n.name, 'library', f.library, 'trades', f.trades, 'decks', f.decks, 'open', public.friend_open(f.friend_id),
        'decks_open', (select count(*) from public.friend_decks_open(f.friend_id)),
        'title', coalesce(l.title, case when l.show_rank then l.rank end), 'given', l.title is not null, 'badges', coalesce(to_jsonb(l.badges), '[]'::jsonb),
        'wants', (select count(*) from public.friend_wants w join public.items i on i.id = w.item_id and not i.deleted where w.owner_id = f.user_id and w.user_id = f.friend_id)) order by lower(n.name))
      from public.friends f left join public.friend_names n on n.user_id = f.friend_id left join public.friend_flair l on l.user_id = f.friend_id where f.user_id = (select auth.uid())), '[]'::jsonb))
$$;

revoke all on function public.friend_decks_open(uuid), public.friend_decks_list(uuid), public.friend_deck(uuid, uuid), public.friend_decks_choose(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.friend_decks_list(uuid), public.friend_deck(uuid, uuid), public.friend_decks_choose(uuid[], boolean) to authenticated;
