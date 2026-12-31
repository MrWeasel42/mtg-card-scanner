-- Wishlist matches and trades between friends.
-- Matches: a card on one friend's wishlist that another one has and shares with them (full library, or up for trade). Both are told. The owner
-- learns of a wish only through a card they share with that friend, and not at all when the friend turned wish_tell off.
-- Trades: 2 or 3 people who are all friends with each other. One sends it, it's on once everyone said yes. The cloud never moves a card:
-- each person's own app updates their collection when they say the cards changed hands (friend_trade_done lets that happen once).
-- As with the other friends tables: no grants, no policies, only these functions. Tests: tools/app-check/friend_trades.sql.
alter table public.friend_names add column if not exists wish_tell boolean not null default true;
create index if not exists items_owner_name on public.items (user_id, name) where not deleted;

create table if not exists public.friend_trades (
  id uuid primary key default gen_random_uuid(),
  maker uuid not null references auth.users (id) on delete cascade,
  lines jsonb not null,                            -- [{from, to, qty, card}], card = as in friend_library, copied when it was sent
  cash jsonb not null default '{}',                -- {who: dollars they add}, only between two people
  note text not null default '' check (length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'agreed', 'declined', 'cancelled', 'changed')),      -- changed: someone sent another version
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists friend_trades_maker on public.friend_trades (maker);
create table if not exists public.friend_trade_people (
  trade_id uuid not null references public.friend_trades (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,                              -- as it was then: they may not be friends anymore
  yes boolean,                                     -- null: hasn't answered. false: the one who said no or called it off
  done boolean not null default false,             -- their collection has been updated
  primary key (trade_id, user_id)
);
create index if not exists friend_trade_people_user on public.friend_trade_people (user_id);
alter table public.friend_trades enable row level security;
alter table public.friend_trade_people enable row level security;
revoke all on public.friend_trades, public.friend_trade_people from anon, authenticated;

/** What one person may see of another's cards: 'library', 'trades', 'both' or nothing (null). friend_open and friend_items are this for whoever asks. */
create or replace function public.friend_open_to(owner uuid, viewer uuid) returns text language sql stable security definer set search_path to '' as $$
  select case when x.lib and x.tr then 'both' when x.lib then 'library' when x.tr then 'trades' end from (
    select n.library = 'all' or (n.library = 'some' and f.library) as lib, n.trades = 'all' or (n.trades = 'some' and f.trades) as tr
    from public.friends f join public.friend_names n on n.user_id = f.user_id where f.user_id = owner and f.friend_id = viewer) x
$$;
create or replace function public.friend_open(owner uuid) returns text language sql stable security definer set search_path to '' as $$
  select public.friend_open_to(owner, (select auth.uid()))
$$;
/** Is this line one a friend may see, with what they may see (open) and the kind of place it's in? The rule of friend_items. */
create or replace function public.friend_shows(i public.items, kind text, open text) returns boolean language sql immutable set search_path to '' as $$
  select open is not null and not i.deleted and i.qty > 0 and (kind is null or kind not in ('wishlist', 'list')) and (open in ('library', 'both') or coalesce(i.for_trade, false) or kind is not distinct from 'trade')
$$;
create or replace function public.friend_items(friend uuid) returns setof public.items language sql stable security definer set search_path to '' as $$
  select i.* from public.items i left join public.folders d on d.id = i.folder_id and not d.deleted, (select public.friend_open(friend) as o offset 0) a
  where a.o is not null and i.user_id = friend and public.friend_shows(i, d.kind, a.o)
$$;
/** A card the way a friend gets to see it: the fields of friend_library, nothing private. */
create or replace function public.friend_card(i public.items, kind text, open text) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', i.id, 'card_id', i.card_id, 'name', i.name, 'set_code', i.set_code, 'set_name', i.set_name, 'number', i.number,
    'rarity', i.rarity, 'type_line', i.type_line, 'mana_value', i.mana_value, 'colors', i.colors, 'finish', i.finish, 'condition', i.condition, 'lang', i.lang, 'qty', i.qty,
    'price', case when jsonb_typeof(i.grade -> 'my') = 'number' then null else i.price end,
    'signed', nullif(i.signed, false), 'altered', nullif(i.altered, false), 'misprint', nullif(i.misprint, false),
    'grade', case when jsonb_typeof(i.grade) = 'object' then jsonb_build_object('co', i.grade -> 'co', 'g', i.grade -> 'g', 'tier', i.grade -> 'tier') end,
    'tr', case when open <> 'library' and (coalesce(i.for_trade, false) or kind = 'trade') then true end, 'dk', case when open <> 'trades' and kind = 'deckbox' then true end))
$$;

/** Cards one person has that another one wants, as [{from, to, why, card}]: why 'wish' = the card is on their wishlist (any printing), 'mark' = they
    marked this very copy. Between me and each friend, and, for 3-way trades, from friend B to friend C when I have something for B and C has
    something for me, all three are friends, and B shows the card to C and to me. At most 4 lines of a card, 200 cards from one person to another. */
create or replace function public.friend_matches() returns jsonb language sql stable security definer set search_path to '' as $$
  with me as materialized (select auth.uid() as id),
  pals as materialized (select f.friend_id as id from public.friends f, me where f.user_id = me.id),
  tells as materialized (select a.id from (select id from pals union select id from me) a left join public.friend_names n on n.user_id = a.id where a.id = (select id from me) or coalesce(n.wish_tell, true)),
  wish as materialized (select w.user_id as who, w.name, array_agg(distinct w.card_id) as prints from tells t join public.folders d on d.user_id = t.id and d.kind = 'wishlist' and not d.deleted
    join public.items w on w.folder_id = d.id and w.user_id = t.id and not w.deleted and w.qty > 0 group by 1, 2),
  near as materialized (select p.id as owner, me.id as who, public.friend_open_to(p.id, me.id) as open from pals p, me union all select me.id, p.id, public.friend_open_to(me.id, p.id) from pals p, me),
  hits as materialized (
    select n.owner, n.who, 'wish' as why, i.id, i.name, public.friend_card(i, d.kind, n.open) as card, i.card_id = any (w.prints) as same, i.price
      from near n join wish w on w.who = n.who join public.items i on i.user_id = n.owner and i.name = w.name and not i.deleted left join public.folders d on d.id = i.folder_id and not d.deleted
      where n.open is not null and public.friend_shows(i, d.kind, n.open)
    union all
    select n.owner, n.who, 'mark', i.id, i.name, public.friend_card(i, d.kind, n.open), true, i.price
      from near n join public.friend_wants m on m.owner_id = n.owner and m.user_id = n.who join public.items i on i.id = m.item_id and i.user_id = n.owner left join public.folders d on d.id = i.folder_id and not d.deleted
      where n.open is not null and public.friend_shows(i, d.kind, n.open)),
  far as materialized (select f.user_id as owner, f.friend_id as who, public.friend_open_to(f.user_id, f.friend_id) as open, public.friend_open_to(f.user_id, me.id) as mine from public.friends f, me
    where f.user_id in (select who from hits where owner = me.id) and f.friend_id in (select owner from hits where who = me.id)),
  every as (select * from hits union all
    select n.owner, n.who, 'wish', i.id, i.name, public.friend_card(i, d.kind, case when n.open = n.mine then n.open when 'trades' in (n.open, n.mine) then 'trades' else 'library' end), i.card_id = any (w.prints), i.price
      from far n join wish w on w.who = n.who join public.items i on i.user_id = n.owner and i.name = w.name and not i.deleted left join public.folders d on d.id = i.folder_id and not d.deleted
      where public.friend_shows(i, d.kind, n.open) and public.friend_shows(i, d.kind, n.mine)),
  one as (select distinct on (owner, who, id) * from every order by owner, who, id, why),
  ranked as (select *, row_number() over (partition by owner, who, name order by why, (card ? 'tr') desc, (card ? 'dk'), same desc, price nulls last, id) as k, dense_rank() over (partition by owner, who order by name) as n from one)
  select jsonb_build_object('tell', coalesce((select f.wish_tell from public.friend_names f, me where f.user_id = me.id), true),
    'hits', coalesce((select jsonb_agg(jsonb_build_object('from', owner, 'to', who, 'why', why, 'card', card) order by owner, who, name, k) from ranked where k <= 4 and n <= 200), '[]'::jsonb))
$$;
/** Whether friends are told when they have a card on my wishlist. */
create or replace function public.friend_wish_tell(turn boolean) returns void language plpgsql security definer set search_path to '' as $$
begin
  update public.friend_names set wish_tell = turn where user_id = auth.uid(); if not found then raise exception 'name first'; end if;
end $$;

/** The lines of a trade (counted from 0) whose owner doesn't have that many of the card anymore. Looked up by what the card is, not by its line in
    the library: copies change lines all the time. Whoever already swapped is skipped. */
create or replace function public.friend_trade_gone(trade uuid) returns integer[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(l.k order by l.k), '{}') from (
    select (x.k - 1)::integer as k, (x.j ->> 'from')::uuid as owner, x.j -> 'card' as c, sum((x.j ->> 'qty')::integer) over (partition by x.j ->> 'from', coalesce(x.j #>> '{card,card_id}', x.j #>> '{card,name}'), x.j #>> '{card,finish}', x.j #>> '{card,condition}', x.j #> '{card,grade}') as need
    from public.friend_trades t, jsonb_array_elements(t.lines) with ordinality x (j, k) where t.id = trade) l
  join public.friend_trade_people p on p.trade_id = trade and p.user_id = l.owner and not p.done
  where l.need > (select coalesce(sum(i.qty), 0) from public.items i left join public.folders d on d.id = i.folder_id and not d.deleted
    where i.user_id = l.owner and i.name = l.c ->> 'name' and not i.deleted and (d.kind is null or d.kind not in ('wishlist', 'list')) and i.card_id is not distinct from l.c ->> 'card_id'
      and i.finish is not distinct from l.c ->> 'finish' and i.condition is not distinct from l.c ->> 'condition'
      and (public.friend_card(i, null, 'library') -> 'grade') is not distinct from l.c -> 'grade')
$$;

/** Send a trade. others: the 1 or 2 friends; items: [{from, to, id (a line of from's library), qty}]; old: the open trade this one replaces.
    I can offer any card I own, and ask for one its owner shows to me and to whoever would get it (or that was in the old one already).
    Returns {id}, or {bad} with why not: 'friends', 'old' (it was answered meanwhile), 'gone' (with ids), 'many'. */
create or replace function public.friend_trade_send(others uuid[], items jsonb, cash jsonb default '{}', note text default '', old uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  me uuid := auth.uid(); people uuid[]; was public.friend_trades; bad jsonb; made uuid; lines_ jsonb; cash_ jsonb;
begin
  if me is null then raise exception 'not signed in'; end if;
  select array_agg(distinct x) into people from unnest(others || me) x where x is not null;
  if coalesce(cardinality(people), 0) not in (2, 3) or cardinality(others) <> cardinality(people) - 1 then raise exception 'who?'; end if;
  if exists (select 1 from unnest(people) a, unnest(people) b where a <> b and not exists (select 1 from public.friends f where f.user_id = a and f.friend_id = b)) then return '{"bad":"friends"}'; end if;
  if old is not null then
    select * into was from public.friend_trades t where t.id = old and t.status = 'open' for update;
    if was.id is null or (select array_agg(p.user_id order by p.user_id) from public.friend_trade_people p where p.trade_id = old) is distinct from people then return '{"bad":"old"}'; end if;
  end if;
  if (select count(*) from public.friend_trades t where t.maker = me and t.status = 'open') >= 50 then return '{"bad":"many"}'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 200 then raise exception 'which cards?'; end if;
  if exists (select 1 from jsonb_to_recordset(items) as a ("from" uuid, "to" uuid, id uuid, qty integer) where a.id is null or a.qty is null or a.qty not between 1 and 999 or a."from" is null or a."to" is null or a."from" = a."to" or a."from" <> all (people) or a."to" <> all (people))
    or exists (select 1 from unnest(people) p where not exists (select 1 from jsonb_to_recordset(items) as a ("from" uuid, "to" uuid, id uuid, qty integer) where p in (a."from", a."to"))) then raise exception 'which cards?'; end if;
  if jsonb_typeof(coalesce(cash, '{}')) <> 'object' or exists (select 1 from jsonb_each(cash) c where c.key <> all (people::text[]) or jsonb_typeof(c.value) <> 'number' or (c.value)::numeric not between 0 and 100000)
    or (cardinality(people) = 3 and exists (select 1 from jsonb_each(cash))) then raise exception 'how much?'; end if;
  select coalesce(jsonb_object_agg(c.key, round((c.value)::numeric, 2)), '{}') into cash_ from jsonb_each(cash) c where (c.value)::numeric > 0;
  select jsonb_agg(distinct a.id) into bad from (select *, sum(b.qty) over (partition by b.id) as need from jsonb_to_recordset(items) as b ("from" uuid, "to" uuid, id uuid, qty integer)) a
    left join public.items i on i.id = a.id and i.user_id = a."from" left join public.folders d on d.id = i.folder_id and not d.deleted
    where i.id is null or i.qty < a.need or not public.friend_shows(i, d.kind, 'library') or not (a."from" = me
      or (public.friend_shows(i, d.kind, public.friend_open_to(a."from", me)) and (a."to" = me or public.friend_shows(i, d.kind, public.friend_open_to(a."from", a."to"))))
      or (was.id is not null and was.lines @> jsonb_build_array(jsonb_build_object('from', a."from", 'to', a."to", 'card', jsonb_build_object('id', a.id)))));
  if bad is not null then return jsonb_build_object('bad', 'gone', 'ids', bad); end if;
  select jsonb_agg(jsonb_build_object('from', a."from", 'to', a."to", 'qty', a.qty, 'card', public.friend_card(i, null, 'library')) order by a.k) into lines_ from rows from (jsonb_to_recordset(items) as ("from" uuid, "to" uuid, id uuid, qty integer)) with ordinality as a ("from", "to", id, qty, k) join public.items i on i.id = a.id;
  insert into public.friend_trades (maker, lines, cash, note) values (me, lines_, cash_, left(btrim(coalesce(note, '')), 500)) returning id into made;
  insert into public.friend_trade_people (trade_id, user_id, name, yes) select made, p, coalesce(n.name, 'Friend'), case when p = me then true end from unnest(people) p left join public.friend_names n on n.user_id = p;
  if old is not null then update public.friend_trades set status = 'changed', updated_at = now() where id = old; end if;
  return jsonb_build_object('id', made);
end $$;

/** My trades: the open and agreed ones, and what ended in the last 30 days. gone: lines whose owner doesn't have them anymore. */
create or replace function public.friend_trades_mine() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'maker', t.maker, 'status', t.status, 'at', t.created_at, 'upd', t.updated_at, 'note', t.note, 'cash', t.cash, 'lines', t.lines,
    'people', (select jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.name, 'yes', p.yes, 'done', p.done) order by p.user_id) from public.friend_trade_people p where p.trade_id = t.id),
    'gone', case when t.status in ('open', 'agreed') then to_jsonb(public.friend_trade_gone(t.id)) else '[]' end) order by t.updated_at desc), '[]'::jsonb)
  from (select x.* from public.friend_trades x join public.friend_trade_people m on m.trade_id = x.id and m.user_id = (select auth.uid())
    where (x.status = 'open' or (x.status = 'agreed' and not m.done) or x.updated_at > now() - interval '30 days') and x.status <> 'changed'
    order by (x.status = 'open' or (x.status = 'agreed' and not m.done)) desc, x.updated_at desc limit 100) t
$$;

/** Yes or no to a trade. Everyone said yes: it's on. No ends it, also for the one who sent it, and for a trade that's on while nobody swapped yet.
    Returns the status it has now, 'gone' when a card isn't there anymore (nothing changed), or null when it can't be answered now. */
create or replace function public.friend_trade_answer(trade uuid, say boolean) returns text language plpgsql security definer set search_path to '' as $$
declare t public.friend_trades; now_ text;
begin
  select * into t from public.friend_trades x where x.id = trade and exists (select 1 from public.friend_trade_people p where p.trade_id = x.id and p.user_id = auth.uid()) for update;
  if t.id is null or say is null or t.status not in ('open', 'agreed') then return null; end if;
  if say then
    if t.status = 'agreed' then return 'agreed'; end if;
    if cardinality(public.friend_trade_gone(trade)) > 0 then return 'gone'; end if;
  elsif exists (select 1 from public.friend_trade_people p where p.trade_id = trade and p.done) then return null; end if;
  update public.friend_trade_people set yes = say where trade_id = trade and user_id = auth.uid();
  now_ := case when say then case when exists (select 1 from public.friend_trade_people p where p.trade_id = trade and p.yes is not true) then 'open' else 'agreed' end
    when t.maker = auth.uid() or t.status = 'agreed' then 'cancelled' else 'declined' end;
  update public.friend_trades set status = now_, updated_at = now() where id = trade;
  return now_;
end $$;

/** The cards changed hands. True the first time I say so, and only then does my app touch my collection. */
create or replace function public.friend_trade_done(trade uuid) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  perform 1 from public.friend_trades t where t.id = trade and t.status = 'agreed' for update; if not found then return false; end if;
  update public.friend_trade_people set done = true where trade_id = trade and user_id = auth.uid() and not done; return found;
end $$;

/** Ends it for both, with both switches, everything either one marked, and the trades they're both in that nobody swapped yet. */
create or replace function public.friend_remove(friend uuid) returns void language plpgsql security definer set search_path to '' as $$
begin
  delete from public.friends where (user_id = auth.uid() and friend_id = friend) or (user_id = friend and friend_id = auth.uid());
  delete from public.friend_wants where (user_id = auth.uid() and owner_id = friend) or (user_id = friend and owner_id = auth.uid());
  update public.friend_trades t set status = 'cancelled', updated_at = now() where t.status in ('open', 'agreed') and (select count(*) from public.friend_trade_people p where p.trade_id = t.id and p.user_id in (auth.uid(), friend)) = 2
    and not exists (select 1 from public.friend_trade_people p where p.trade_id = t.id and p.done);
end $$;

revoke all on function public.friend_open_to(uuid, uuid), public.friend_open(uuid), public.friend_items(uuid), public.friend_shows(public.items, text, text), public.friend_card(public.items, text, text), public.friend_matches(),
  public.friend_wish_tell(boolean), public.friend_trade_gone(uuid), public.friend_trade_send(uuid[], jsonb, jsonb, text, uuid), public.friend_trades_mine(), public.friend_trade_answer(uuid, boolean),
  public.friend_trade_done(uuid), public.friend_remove(uuid) from public, anon, authenticated;
grant execute on function public.friend_matches(), public.friend_wish_tell(boolean), public.friend_trade_send(uuid[], jsonb, jsonb, text, uuid), public.friend_trades_mine(), public.friend_trade_answer(uuid, boolean),
  public.friend_trade_done(uuid), public.friend_remove(uuid) to authenticated;
