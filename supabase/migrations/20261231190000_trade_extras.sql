-- Extra copies up for trade by themselves. The settings are the owner's row in logs (kind 'traderule'; its fields are explained at RULE0 in app/js/ui.js), and the
-- extra copies are worked out here each time a friend looks, so nothing is ever written on the cards. Tests: tools/app-check/trade_extras.sql.
create index if not exists logs_traderule on public.logs (user_id) where kind = 'traderule';

/** A number from the settings: 0 to a million, or null when it isn't one. */
create or replace function public.trade_rule_num(j jsonb) returns numeric language sql immutable set search_path to '' as $$
  select case when jsonb_typeof(j) = 'number' then least(greatest((j #>> '{}')::numeric, 0), 1000000) end
$$;
/** The lines of someone's library with extra copies, and how many. The same sums as extraCopies in app/js/ui.js: change the two together.
    names: only these cards. Anything odd in the settings counts as not set. */
create or replace function public.friend_trade_auto(owner uuid, names text[] default null) returns table (id uuid, n integer) language sql stable security definer set search_path to '' as $$
  with r as materialized (select l.data as d, l.data -> 'all' = 'true' as every, coalesce(public.trade_rule_num(l.data -> 'keep'), 4)::integer as keep, l.data ->> 'per' is not distinct from 'print' as print, coalesce(public.trade_rule_num(l.data -> 'min'), 0) as least,
      l.data ->> 'go' is not distinct from 'pricey' as pricey, l.data -> 'hold' is distinct from 'false' as hold, l.data -> 'binders' is not distinct from 'true' as binders, case when jsonb_typeof(l.data -> 'cards') = 'object' then l.data -> 'cards' else '{}' end as cards
    from public.logs l where l.user_id = owner and l.kind = 'traderule' and not l.deleted order by l.updated_at desc limit 1),
  need as materialized (select c.name, sum(c.qty - least(c.qty, coalesce(c.proxies, 0))) as q from r join public.decks k on k.user_id = owner and not k.deleted and not coalesce(k.built, false)
    join public.deck_cards c on c.deck_id = k.id and not c.deleted and c.board is distinct from 'maybe' where r.hold and (names is null or c.name = any (names)) group by 1),
  a as (select i.id, i.name, i.card_id, i.qty, coalesce(i.price, 0) as price, coalesce(i.for_trade, false) or f.kind is not distinct from 'trade' as hand, r.cards -> i.name as own, r.keep, r.print, r.least, r.pricey,
      not (coalesce(i.signed, false) or coalesce(i.altered, false) or coalesce(i.misprint, false) or jsonb_typeof(i.grade) is not distinct from 'object') and (f.kind is distinct from 'binder' or r.binders) as loose,
      i.name ~ '^(Plains|Island|Swamp|Mountain|Forest|Wastes|Snow-Covered (Plains|Island|Swamp|Mountain|Forest))$' or coalesce(i.type_line, '') ~ 'Basic Land|\mToken\M|^Emblem|^Dungeon' as plain
    from r join public.items i on i.user_id = owner left join public.folders f on f.id = i.folder_id and not f.deleted
    where not i.deleted and i.qty > 0 and (r.every or r.cards ? i.name) and (names is null or i.name = any (names)) and (f.kind is null or f.kind not in ('wishlist', 'list', 'deckbox'))),
  b as (select a.*, not hand and loose as can, case when case when own is null then print else jsonb_typeof(own -> 'prints') is not distinct from 'object' end then coalesce(card_id, '') else '' end as part,
      case when own is null then case when not plain then keep end when jsonb_typeof(own -> 'prints') = 'object' then public.trade_rule_num(own -> 'prints' -> card_id) else public.trade_rule_num(own -> 'keep') end as stay,
      row_number() over (partition by name order by case when pricey then -price else price end, a.id) as k from a),
  c as (select b.*, case when can and stay is not null then least(qty, greatest(0, sum(case when hand then 0 else qty end) over (partition by name, part) - stay
      - (sum(case when can then qty else 0 end) over (partition by name, part order by k) - qty))) else 0 end as x from b),
  e as (select c.*, least(x, greatest(0, sum(case when hand then 0 else qty end) over (partition by name) - coalesce((select q from need where need.name = c.name), 0) - (sum(x) over (partition by name order by k) - x))) as y from c)
  select e.id, e.y::integer from e where e.y > 0 and (e.own is not null or e.price >= e.least)
$$;

/** How many copies of a line a friend may see, with what they may see (open), the kind of place it's in and how many of it are extras (n). The rule of friend_shows,
    with the extras. No search_path on this one (it only uses built-in things): that way it's worked into the query, which is ten times faster on a whole library. */
create or replace function public.friend_count(i public.items, kind text, open text, n integer) returns integer language sql immutable as $$
  select case when open is null or i.deleted or i.qty <= 0 or kind in ('wishlist', 'list') then 0 when open in ('library', 'both') or i.for_trade or kind = 'trade' then i.qty else least(i.qty, coalesce(n, 0)) end
$$;
/** friend_card, with the extras: only those copies when the trade list is all they see (never how many more there are), else tn = how many of them are for trade. */
create or replace function public.friend_card(i public.items, kind text, open text, n integer) returns jsonb language sql stable set search_path to '' as $$
  select public.friend_card(i, kind, open) || case when coalesce(n, 0) <= 0 or open = 'library' or coalesce(i.for_trade, false) or kind is not distinct from 'trade' then '{}'::jsonb
    when open = 'trades' then jsonb_build_object('tr', true, 'qty', least(n, i.qty)) else jsonb_build_object('tr', true, 'tn', least(n, i.qty)) end
$$;
create or replace function public.friend_items(friend uuid) returns setof public.items language sql stable security definer set search_path to '' as $$
  select i.* from (select public.friend_open(friend) as o offset 0) a join public.items i on i.user_id = friend left join public.folders d on d.id = i.folder_id and not d.deleted
    left join public.friend_trade_auto(friend) au on au.id = i.id where a.o is not null and public.friend_count(i, d.kind, a.o, au.n) > 0
$$;
create or replace function public.friend_library(friend uuid, after uuid default null) returns jsonb language sql stable security definer set search_path to '' as $$
  with a as materialized (select public.friend_open(friend) as o), au as materialized (select u.* from a, public.friend_trade_auto(friend) u where a.o <> 'library')
  select case when a.o is not null then jsonb_build_object('open', a.o,
    'wanted', case when after is null then (select coalesce(jsonb_agg(w.item_id), '[]'::jsonb) from public.friend_wants w where w.user_id = (select auth.uid()) and w.owner_id = friend) end,
    'items', (select coalesce(jsonb_agg(public.friend_card(x.i, x.kind, a.o, x.n) order by x.id), '[]'::jsonb) from (
      select i.id, i, d.kind, au.n from public.items i left join public.folders d on d.id = i.folder_id and not d.deleted left join au on au.id = i.id
      where i.user_id = friend and public.friend_count(i, d.kind, (select a.o from a), au.n) > 0 and (after is null or i.id > after) order by i.id limit 2000) x)) end
  from a
$$;

-- friend_matches and friend_trade_send as in 20261231171000_friend_trades.sql, with the extras.
create or replace function public.friend_matches() returns jsonb language sql stable security definer set search_path to '' as $$
  with me as materialized (select auth.uid() as id),
  pals as materialized (select f.friend_id as id from public.friends f, me where f.user_id = me.id),
  tells as materialized (select a.id from (select id from pals union select id from me) a left join public.friend_names n on n.user_id = a.id where a.id = (select id from me) or coalesce(n.wish_tell, true)),
  wish as materialized (select w.user_id as who, w.name, array_agg(distinct w.card_id) as prints from tells t join public.folders d on d.user_id = t.id and d.kind = 'wishlist' and not d.deleted
    join public.items w on w.folder_id = d.id and w.user_id = t.id and not w.deleted and w.qty > 0 group by 1, 2),
  near as materialized (select p.id as owner, me.id as who, public.friend_open_to(p.id, me.id) as open from pals p, me union all select me.id, p.id, public.friend_open_to(me.id, p.id) from pals p, me),
  auto as materialized (select a.* from (select id from pals union select id from me) o cross join lateral public.friend_trade_auto(o.id, (select array_agg(x.name) from (select name from wish
    union select i.name from public.friend_wants m join public.items i on i.id = m.item_id where m.owner_id = (select id from me) or m.user_id = (select id from me)) x)) a),
  hits as materialized (
    select n.owner, n.who, 'wish' as why, i.id, i.name, public.friend_card(i, d.kind, n.open, au.n) as card, i.card_id = any (w.prints) as same, i.price
      from near n join wish w on w.who = n.who join public.items i on i.user_id = n.owner and i.name = w.name and not i.deleted left join public.folders d on d.id = i.folder_id and not d.deleted left join auto au on au.id = i.id
      where n.open is not null and public.friend_count(i, d.kind, n.open, au.n) > 0
    union all
    select n.owner, n.who, 'mark', i.id, i.name, public.friend_card(i, d.kind, n.open, au.n), true, i.price
      from near n join public.friend_wants m on m.owner_id = n.owner and m.user_id = n.who join public.items i on i.id = m.item_id and i.user_id = n.owner left join public.folders d on d.id = i.folder_id and not d.deleted left join auto au on au.id = i.id
      where n.open is not null and public.friend_count(i, d.kind, n.open, au.n) > 0),
  far as materialized (select f.user_id as owner, f.friend_id as who, public.friend_open_to(f.user_id, f.friend_id) as open, public.friend_open_to(f.user_id, me.id) as mine from public.friends f, me
    where f.user_id in (select who from hits where owner = me.id) and f.friend_id in (select owner from hits where who = me.id)),
  every as (select * from hits union all
    select n.owner, n.who, 'wish', i.id, i.name, public.friend_card(i, d.kind, case when n.open = n.mine then n.open when 'trades' in (n.open, n.mine) then 'trades' else 'library' end, au.n), i.card_id = any (w.prints), i.price
      from far n join wish w on w.who = n.who join public.items i on i.user_id = n.owner and i.name = w.name and not i.deleted left join public.folders d on d.id = i.folder_id and not d.deleted left join auto au on au.id = i.id
      where public.friend_count(i, d.kind, n.open, au.n) > 0 and public.friend_count(i, d.kind, n.mine, au.n) > 0),
  one as (select distinct on (owner, who, id) * from every order by owner, who, id, why),
  ranked as (select *, row_number() over (partition by owner, who, name order by why, (card ? 'tr') desc, (card ? 'dk'), same desc, price nulls last, id) as k, dense_rank() over (partition by owner, who order by name) as n from one)
  select jsonb_build_object('tell', coalesce((select f.wish_tell from public.friend_names f, me where f.user_id = me.id), true),
    'hits', coalesce((select jsonb_agg(jsonb_build_object('from', owner, 'to', who, 'why', why, 'card', card) order by owner, who, name, k) from ranked where k <= 4 and n <= 200), '[]'::jsonb))
$$;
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
    left join (select u.* from unnest(people) p cross join lateral public.friend_trade_auto(p, (select array_agg(y.name) from jsonb_to_recordset(items) as z (id uuid) join public.items y on y.id = z.id and y.user_id = p)) u where p <> me) au on au.id = i.id
    where i.id is null or i.qty < a.need or not public.friend_shows(i, d.kind, 'library') or not (a."from" = me
      or (public.friend_count(i, d.kind, public.friend_open_to(a."from", me), au.n) >= a.need and (a."to" = me or public.friend_count(i, d.kind, public.friend_open_to(a."from", a."to"), au.n) >= a.need))
      or (was.id is not null and was.lines @> jsonb_build_array(jsonb_build_object('from', a."from", 'to', a."to", 'card', jsonb_build_object('id', a.id)))));
  if bad is not null then return jsonb_build_object('bad', 'gone', 'ids', bad); end if;
  select jsonb_agg(jsonb_build_object('from', a."from", 'to', a."to", 'qty', a.qty, 'card', public.friend_card(i, null, 'library')) order by a.k) into lines_ from rows from (jsonb_to_recordset(items) as ("from" uuid, "to" uuid, id uuid, qty integer)) with ordinality as a ("from", "to", id, qty, k) join public.items i on i.id = a.id;
  insert into public.friend_trades (maker, lines, cash, note) values (me, lines_, cash_, left(btrim(coalesce(note, '')), 500)) returning id into made;
  insert into public.friend_trade_people (trade_id, user_id, name, yes) select made, p, coalesce(n.name, 'Friend'), case when p = me then true end from unnest(people) p left join public.friend_names n on n.user_id = p;
  if old is not null then update public.friend_trades set status = 'changed', updated_at = now() where id = old; end if;
  return jsonb_build_object('id', made);
end $$;

revoke all on function public.trade_rule_num(jsonb), public.friend_trade_auto(uuid, text[]), public.friend_count(public.items, text, text, integer), public.friend_card(public.items, text, text, integer), public.friend_items(uuid) from public, anon, authenticated;
