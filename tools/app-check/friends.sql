-- Checks the friends functions the way the apps use them. On an empty local Postgres (never the live project):
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/friends.sql        (from the repository's folder)
create role anon; create role authenticated; create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
create table folders (id uuid primary key, kind text, deleted boolean default false, user_id uuid);
create table items (id uuid primary key, user_id uuid, folder_id uuid, card_id text, name text, set_code text, set_name text, number text, rarity text, type_line text, mana_value real, colors text,
  finish text, condition text, lang text, qty int default 1, price numeric, purchase_price numeric, tags text[], note text, location text, altered boolean default false, misprint boolean default false,
  signed boolean default false, grade jsonb, deleted boolean default false);
\i supabase/migrations/20261231050000_friends.sql
\i supabase/migrations/20261231153000_friend_titles_badges.sql
\i supabase/migrations/20261231160000_friend_rank_titles.sql
\i supabase/migrations/20261231171000_friend_trades.sql
create table decks (id uuid primary key default gen_random_uuid(), user_id uuid, built boolean, box_id uuid, deleted boolean default false);
create table deck_cards (id uuid primary key default gen_random_uuid(), user_id uuid, deck_id uuid, card_id text, name text, qty int default 1, board text default 'main', proxies int, deleted boolean default false);
create table logs (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, day date, data jsonb default '{}', updated_at timestamptz default now(), deleted boolean default false);
\i supabase/migrations/20261231190000_trade_extras.sql
insert into auth.users values ('00000000-0000-4000-8000-00000000000a'), ('00000000-0000-4000-8000-00000000000b'), ('00000000-0000-4000-8000-00000000000c');
insert into folders (id, kind, deleted) values ('00000000-0000-4000-8000-0000000000f1', 'wishlist', false), ('00000000-0000-4000-8000-0000000000f2', 'trade', false), ('00000000-0000-4000-8000-0000000000f3', 'deckbox', false), ('00000000-0000-4000-8000-0000000000f4', 'list', true);
insert into items (id, user_id, folder_id, name, price, purchase_price, note, location, tags, grade, deleted) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000000a', null, 'Sol Ring', 2, 987.65, 'SECRET', 'SECRET', '{SECRET}', null, false),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f1', 'Wished', 2, null, null, null, null, null, false),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f2', 'Trader', 2, null, null, null, null, '{"co":"PSA","g":"9","my":987.65,"cert":"SECRET"}', false),
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-00000000000a', null, 'Gone', 2, null, null, null, null, null, true),
  ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f4', 'Loose', 2, null, null, null, null, null, false),
  ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000f3', 'Listed', 2, null, null, null, null, null, false);
insert into items (id, user_id, name) select gen_random_uuid(), '00000000-0000-4000-8000-00000000000b', 'Bulk ' || n from generate_series(1, 4500) n;
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function be(who text) returns void language sql as $$ select set_config('test.uid', case when who = '' then '' else '00000000-0000-4000-8000-00000000000' || who end, false) $$;
create function fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
\set C '\'00000000-0000-4000-8000-00000000000c\''
\set ring '\'00000000-0000-4000-8000-000000000001\''
\set listed '\'00000000-0000-4000-8000-000000000006\''
\set A '\'00000000-0000-4000-8000-00000000000a\''
\set B '\'00000000-0000-4000-8000-00000000000b\''
set role authenticated; set client_min_messages = notice;
select be('a'); select ok('an invite needs a name', fails('select friend_invite()'));
select friend_name_set(' Eric '); select ok('empty names refused', fails($$select friend_name_set('  ')$$)); select friend_invite() as code \gset
select ok('you can''t accept your own', friend_accept(:'code') is null);
select be(''); set role anon; select ok('signed out: the name only', friend_invite_from(:'code') = '{"name":"Eric","mine":false,"already":false}');
select ok('signed out: nothing else', fails('select friend_list()') and fails($$select friend_library('00000000-0000-4000-8000-00000000000a')$$) and fails($$select friend_accept('x')$$));
set role authenticated; select be('b');
select ok('strangers see nothing', friend_library(:A) is null and friend_want(:A, :ring, true) is null);
select friend_name_set('Cooper'); select ok('accepting works', friend_accept(:'code') = :A); select be('c'); select friend_name_set('Eve'); select ok('an invite works once', friend_accept(:'code') is null and friend_invite_from(:'code') is null);
select be('b'); select ok('friends, nothing shared: nothing', friend_library(:A) is null and friend_want(:A, :ring, true) is null and friend_list() #> '{friends,0,open}' = 'null');
select friend_share('library', 'all'); select friend_share_with('library', :A, true); select ok('nobody can turn on someone else''s switch', friend_library(:A) is null);
select ok('tables are closed', fails('select * from friends') and fails($$update friend_names set library = 'all'$$) and fails('select * from friend_invites') and fails('select * from friend_wants') and fails('select * from friend_names')
  and fails('select friend_open(null)') and fails('select * from friend_items(null)') and fails($$select friend_share('library', 'everyone')$$) and fails($$select friend_share('x', 'all')$$));
select be('a'); select ok('B''s switch opened B to A', jsonb_array_length(friend_library(:B) -> 'items') = 2000);
select ok('every page, no repeats', (with recursive p as (select friend_library(:B) j union all select friend_library(:B, (j -> 'items' -> -1 ->> 'id')::uuid) from p where jsonb_array_length(j -> 'items') = 2000)
  select count(distinct x ->> 'id') = 4500 and count(*) = 4500 from p, jsonb_array_elements(j -> 'items') x));
reset role; create function names(j jsonb) returns text language sql as $$ select string_agg(x ->> 'name', ',' order by x ->> 'name') from jsonb_array_elements(j -> 'items') x $$;
insert into friends (user_id, friend_id) values (:A, :C), (:C, :A); update items set for_trade = true where name in ('Listed', 'Wished', 'Gone'); set role authenticated;
\echo trade list only
select be('a'); select friend_share('trades', 'some'); select friend_share_with('trades', :B, true);
select be('b'); select friend_library(:A) as lib \gset
select ok('only the trade list, trade binders included', names(:'lib') = 'Listed,Trader' and :'lib'::jsonb ->> 'open' = 'trades');
select ok('the rest can''t be reached', friend_want(:A, :ring, true) is null and friend_library(:A, '00000000-0000-4000-8000-000000000000')::text !~ 'Sol Ring|Loose|"dk"' and friend_want(:A, :listed, true));
select be('c'); select ok('a friend who wasn''t chosen sees nothing', friend_library(:A) is null and friend_want(:A, :listed, true) is null);
select be('a'); select friend_share('trades', 'all'); select be('c'); select ok('all friends: now they do', names(friend_library(:A)) = 'Listed,Trader');
\echo full library
select be('a'); select friend_share('library', 'some'); select friend_share_with('library', :B, true);
select be('c'); select ok('still only the trade list for the other friend', names(friend_library(:A)) = 'Listed,Trader');
select be('b'); select friend_library(:A) as lib \gset
select ok('every owned live card', names(:'lib') = 'Listed,Loose,Sol Ring,Trader' and :'lib'::jsonb ->> 'open' = 'both');
select ok('nothing private', :'lib' !~ 'SECRET|987|purchase|note|cert|user_id|folder|location|tags'); select ok('up for trade marked', :'lib'::jsonb @> '{"items":[{"name":"Trader","tr":true},{"name":"Listed","tr":true}]}');
select ok('want works, not on wished or deleted cards', friend_want(:A, :ring, true) and friend_want(:A, '00000000-0000-4000-8000-000000000002', true) is null and friend_want(:A, '00000000-0000-4000-8000-000000000004', true) is null);
select be('a'); select ok('the owner sees what they want', friend_wants_of(:B) @> to_jsonb(array[:ring, :listed]) and friend_list() -> 'friends' @> '[{"name":"Cooper","wants":2}]');
select friend_share('trades', 'off'); select be('b'); select ok('library only: nothing says what''s up for trade', friend_library(:A) ->> 'open' = 'library' and friend_library(:A)::text !~ '"tr"');
\echo off
reset role; insert into friend_flair (user_id, title) values (:A, 'Founder'); set role authenticated;
select be('a'); select friend_badges_set('{LTR~serial,LTR~main}'); select ok('sending badges leaves the title alone', friend_list() ->> 'title' = 'Founder');
select ok('made-up badges refused', fails($$select friend_badges_set('{"<b>~main"}')$$) and fails($$select friend_badges_set(array[null]::text[])$$) and fails('select friend_badges_set(null)'));
select ok('nobody can give themselves a title', fails($$update friend_flair set title = 'King'$$) and fails($$insert into friend_flair (user_id, title) values (auth.uid(), 'King')$$) and fails('select * from friend_flair'));
select be('b'); select ok('a friend sees title and badges, and has no title', friend_list() -> 'friends' @> '[{"name":"Eric","title":"Founder","badges":["LTR~serial","LTR~main"]}]' and friend_list() ->> 'title' is null);
select ok('no value title until turned on', friend_list() ->> 'ranked' is null); select friend_rank_set(); select ok('working it out again doesn''t turn it on', friend_list() ->> 'ranked' is null);
reset role; update items set price = 600 where name = 'Bulk 1' and user_id = :B; set role authenticated; select friend_rank_set(true); select ok('on: from the value', friend_list() ->> 'title' = 'Peasant' and friend_list() ->> 'given' = 'false');
select be('a'); select ok('friends see it', friend_list() -> 'friends' @> '[{"name":"Cooper","title":"Peasant","given":false}]'); select friend_rank_set(true); select ok('a given title wins', friend_list() ->> 'title' = 'Founder' and friend_list() ->> 'given' = 'true');
select friend_rank_set(false); select be('b'); select friend_rank_set(false); select ok('off: gone', friend_list() ->> 'title' is null);
reset role; select ok('steps', (select string_agg(friend_rank(v), ',' order by v) from unnest('{0,499.99,500,999.99,1000,999999.99,1000000}'::numeric[]) v) = 'Filthy Peasant,Filthy Peasant,Peasant,Peasant,Squire,Eldrazi Titan,God-Pharaoh of Cardboard'); set role authenticated;
select be(''); select ok('signed out: no title switch', fails('select friend_rank_set(true)')); select ok('signed out: no badges set', fails($$select friend_badges_set('{}')$$));
select be('a'); select friend_share('library', 'off'); select be('b'); select ok('off means off at once, chosen or not', friend_library(:A) is null and friend_library(:A, :ring) is null and friend_want(:A, :listed, true) is null);
select be('a'); select friend_share('library', 'all'); select friend_remove(:B); select ok('removed', friend_list() -> 'friends' @> '[{"name":"Eve"}]' and jsonb_array_length(friend_list() -> 'friends') = 1 and friend_library(:B) is null and friend_wants_of(:B) = '[]');
select be('b'); select ok('removed for the other too, even with all friends on', friend_list() -> 'friends' = '[]' and friend_library(:A) is null);
