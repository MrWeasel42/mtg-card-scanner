-- Friends and library sharing. Becoming friends takes both people: one makes an invite link, the other opens it and accepts. Each
-- person then shares two things, each on its own: their full library, and only what's up for trade. Each is off (to start with), on for
-- all their friends, or on for the friends they choose. Someone who may only see the trade list can't reach any other card.
-- The apps never touch these tables: no grants, no policies, everything goes through the functions below, and each one works out who
-- is asking from auth.uid(). What a friend can read of a library is decided in friend_library alone: never what was paid, how or
-- when a card was got, notes, tags, places, binder names, price alerts, certificate numbers or email, and nothing on a wishlist or list.
-- copies put up for trade, wherever they're kept (cards in a trade binder count too)
alter table public.items add column if not exists for_trade boolean default false;

-- the name friends see, and who gets what: 'off', 'all' friends, or 'some' (friends.library / friends.trades on the row for that friend)
create table if not exists public.friend_names (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  library text not null default 'off' check (library in ('off', 'all', 'some')),
  trades text not null default 'off' check (trades in ('off', 'all', 'some'))
);
create table if not exists public.friend_invites (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists friend_invites_user on public.friend_invites (user_id);
create table if not exists public.friends (
  user_id uuid not null references auth.users (id) on delete cascade,
  friend_id uuid not null references auth.users (id) on delete cascade,
  library boolean not null default false,          -- user_id chose friend_id to see their full library (counts when it's set to 'some')
  trades boolean not null default false,           -- the same for what they have up for trade
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id), check (user_id <> friend_id)
);
create index if not exists friends_friend on public.friends (friend_id);
-- cards someone marked "I want this" in a friend's library
create table if not exists public.friend_wants (
  user_id uuid not null references auth.users (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
create index if not exists friend_wants_owner on public.friend_wants (owner_id, user_id);
create index if not exists friend_wants_item on public.friend_wants (item_id);
alter table public.friend_names enable row level security;
alter table public.friend_invites enable row level security;
alter table public.friends enable row level security;
alter table public.friend_wants enable row level security;
revoke all on public.friend_names, public.friend_invites, public.friends, public.friend_wants from anon, authenticated;

/** What the one asking may see of this person right now: 'library', 'trades', 'both' or nothing (null). */
create or replace function public.friend_open(owner uuid) returns text language sql stable security definer set search_path to '' as $$
  select case when x.lib and x.tr then 'both' when x.lib then 'library' when x.tr then 'trades' end from (
    select n.library = 'all' or (n.library = 'some' and f.library) as lib, n.trades = 'all' or (n.trades = 'some' and f.trades) as tr
    from public.friends f join public.friend_names n on n.user_id = f.user_id where f.user_id = owner and f.friend_id = (select auth.uid())) x
$$;

/** Everything the Friends page shows. library, trades: who I share each with; per friend: whether I chose them for it, what they
    share with me (open), and how many cards of mine they marked (wants). */
create or replace function public.friend_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object('name', n.name, 'library', n.library, 'trades', n.trades) from public.friend_names n where n.user_id = (select auth.uid())), '{}'::jsonb)
    || jsonb_build_object('friends', coalesce((select jsonb_agg(jsonb_build_object('id', f.friend_id, 'name', n.name, 'library', f.library, 'trades', f.trades, 'open', public.friend_open(f.friend_id),
        'wants', (select count(*) from public.friend_wants w join public.items i on i.id = w.item_id and not i.deleted where w.owner_id = f.user_id and w.user_id = f.friend_id)) order by lower(n.name))
      from public.friends f left join public.friend_names n on n.user_id = f.friend_id where f.user_id = (select auth.uid())), '[]'::jsonb))
$$;

create or replace function public.friend_name_set(new_name text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.friend_names (user_id, name) values (auth.uid(), btrim(new_name)) on conflict (user_id) do update set name = excluded.name;
end $$;

/** A new invite: good for one person, for 7 days. Only the newest 20 are kept. */
create or replace function public.friend_invite() returns text language plpgsql security definer set search_path to '' as $$
declare code text;
begin
  if not exists (select 1 from public.friend_names where user_id = auth.uid()) then raise exception 'name first'; end if;
  delete from public.friend_invites where user_id = auth.uid() and (created_at < now() - interval '7 days'
    or id in (select id from public.friend_invites where user_id = auth.uid() order by created_at desc offset 19));
  insert into public.friend_invites (user_id) values (auth.uid()) returning id into code;
  return code;
end $$;

/** Who an invite is from (signed in or not). Null when it was used, is too old or never was. */
create or replace function public.friend_invite_from(code text) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('name', n.name, 'mine', v.user_id is not distinct from (select auth.uid()),
    'already', exists (select 1 from public.friends f where f.user_id = (select auth.uid()) and f.friend_id = v.user_id))
  from public.friend_invites v join public.friend_names n on n.user_id = v.user_id
  where v.id = code and v.created_at > now() - interval '7 days'
$$;

create or replace function public.friend_accept(code text) returns uuid language plpgsql security definer set search_path to '' as $$
declare other uuid;
begin
  if not exists (select 1 from public.friend_names where user_id = auth.uid()) then raise exception 'name first'; end if;
  delete from public.friend_invites where id = code and user_id <> auth.uid() and created_at > now() - interval '7 days' returning user_id into other;
  if other is null then return null; end if;
  insert into public.friends (user_id, friend_id) values (auth.uid(), other), (other, auth.uid()) on conflict do nothing;
  return other;
end $$;

/** Who sees a thing of mine ('library' or 'trades'): 'off', 'all' or 'some'. */
create or replace function public.friend_share(what text, who text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if what = 'library' then update public.friend_names set library = who where user_id = auth.uid();
  elsif what = 'trades' then update public.friend_names set trades = who where user_id = auth.uid();
  else raise exception 'share what?'; end if;
  if not found then raise exception 'name first'; end if;
end $$;
/** Choose a friend for it, or not. */
create or replace function public.friend_share_with(what text, friend uuid, chosen boolean) returns void language plpgsql security definer set search_path to '' as $$
begin
  if what = 'library' then update public.friends set library = chosen where user_id = auth.uid() and friend_id = friend;
  elsif what = 'trades' then update public.friends set trades = chosen where user_id = auth.uid() and friend_id = friend;
  else raise exception 'share what?'; end if;
end $$;

/** Ends it for both, with both switches and everything either one marked. */
create or replace function public.friend_remove(friend uuid) returns void language plpgsql security definer set search_path to '' as $$
begin
  delete from public.friends where (user_id = auth.uid() and friend_id = friend) or (user_id = friend and friend_id = auth.uid());
  delete from public.friend_wants where (user_id = auth.uid() and owner_id = friend) or (user_id = friend and owner_id = auth.uid());
end $$;

/** The lines of someone's library the one asking may see: owned, live, and only what's up for trade if that's all they share. */
create or replace function public.friend_items(friend uuid) returns setof public.items language sql stable security definer set search_path to '' as $$
  select i.* from public.items i left join public.folders d on d.id = i.folder_id and not d.deleted, (select public.friend_open(friend) as o offset 0) a
  where a.o is not null and i.user_id = friend and not i.deleted and i.qty > 0 and (d.kind is null or d.kind not in ('wishlist', 'list'))
    and (a.o in ('library', 'both') or coalesce(i.for_trade, false) or d.kind = 'trade')
$$;

/** A friend's library or trade list, 2000 lines at a time (after = the last id of the page before). Null when they share neither.
    tr: up for trade (only when they share that); dk: in a deck's box. A graded card's price is left out when the owner typed it in. */
create or replace function public.friend_library(friend uuid, after uuid default null) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when a.o is not null then jsonb_build_object('open', a.o,
    'wanted', case when after is null then (select coalesce(jsonb_agg(w.item_id), '[]'::jsonb) from public.friend_wants w where w.user_id = (select auth.uid()) and w.owner_id = friend) end,
    'items', (select coalesce(jsonb_agg(x.j order by x.id), '[]'::jsonb) from (
      select i.id, jsonb_strip_nulls(jsonb_build_object('id', i.id, 'card_id', i.card_id, 'name', i.name, 'set_code', i.set_code, 'set_name', i.set_name, 'number', i.number,
        'rarity', i.rarity, 'type_line', i.type_line, 'mana_value', i.mana_value, 'colors', i.colors, 'finish', i.finish, 'condition', i.condition, 'lang', i.lang, 'qty', i.qty,
        'price', case when jsonb_typeof(i.grade -> 'my') = 'number' then null else i.price end,
        'signed', nullif(i.signed, false), 'altered', nullif(i.altered, false), 'misprint', nullif(i.misprint, false),
        'grade', case when jsonb_typeof(i.grade) = 'object' then jsonb_build_object('co', i.grade -> 'co', 'g', i.grade -> 'g', 'tier', i.grade -> 'tier') end,
        'tr', case when a.o <> 'library' and (coalesce(i.for_trade, false) or d.kind = 'trade') then true end, 'dk', case when a.o <> 'trades' and d.kind = 'deckbox' then true end)) as j
      from public.friend_items(friend) i left join public.folders d on d.id = i.folder_id and not d.deleted
      where after is null or i.id > after order by i.id limit 2000) x)) end
  from (select public.friend_open(friend) as o) a
$$;

/** Mark (or unmark) a card of a friend's. Only one they're showing you. */
create or replace function public.friend_want(friend uuid, item uuid, want boolean) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not want then delete from public.friend_wants where user_id = auth.uid() and item_id = item; return false; end if;
  if not exists (select 1 from public.friend_items(friend) i where i.id = item) then return null; end if;
  insert into public.friend_wants (user_id, owner_id, item_id) values (auth.uid(), friend, item) on conflict do nothing;
  return true;
end $$;

/** The ids of my cards a friend marked. */
create or replace function public.friend_wants_of(friend uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(w.item_id order by w.created_at desc), '[]'::jsonb) from public.friend_wants w where w.owner_id = (select auth.uid()) and w.user_id = friend
$$;
/** Take one of my cards (or all, with no item) off a friend's list. */
create or replace function public.friend_wants_clear(friend uuid, item uuid default null) returns void language sql security definer set search_path to '' as $$
  delete from public.friend_wants w where w.owner_id = (select auth.uid()) and w.user_id = friend and (item is null or w.item_id = item)
$$;

revoke all on function public.friend_open(uuid), public.friend_items(uuid), public.friend_list(), public.friend_name_set(text), public.friend_invite(), public.friend_invite_from(text),
  public.friend_accept(text), public.friend_share(text, text), public.friend_share_with(text, uuid, boolean), public.friend_remove(uuid), public.friend_library(uuid, uuid),
  public.friend_want(uuid, uuid, boolean), public.friend_wants_of(uuid), public.friend_wants_clear(uuid, uuid) from public, anon, authenticated;
grant execute on function public.friend_list(), public.friend_name_set(text), public.friend_invite(), public.friend_invite_from(text), public.friend_accept(text),
  public.friend_share(text, text), public.friend_share_with(text, uuid, boolean), public.friend_remove(uuid), public.friend_library(uuid, uuid),
  public.friend_want(uuid, uuid, boolean), public.friend_wants_of(uuid), public.friend_wants_clear(uuid, uuid) to authenticated;
grant execute on function public.friend_invite_from(text) to anon;
