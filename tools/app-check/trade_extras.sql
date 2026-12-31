-- Checks extra copies that go up for trade by themselves, as friends see them. The sums themselves: trade_extras.test.js has the same cases. On an empty local Postgres (never the live project):
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/trade_extras.sql        (from the repository's folder)
create role anon; create role authenticated; create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
create table folders (id uuid primary key, user_id uuid, kind text, deleted boolean default false);
create table items (id uuid primary key default gen_random_uuid(), user_id uuid, folder_id uuid, card_id text, name text, set_code text, set_name text, number text, rarity text, type_line text, mana_value real, colors text,
  finish text default 'nonfoil', condition text default 'Near Mint', lang text, qty int default 1, price numeric, purchase_price numeric, tags text[], note text, location text, altered boolean default false, misprint boolean default false,
  signed boolean default false, grade jsonb, deleted boolean default false);
\i supabase/migrations/20261231050000_friends.sql
\i supabase/migrations/20261231153000_friend_titles_badges.sql
\i supabase/migrations/20261231160000_friend_rank_titles.sql
\i supabase/migrations/20261231171000_friend_trades.sql
create table decks (id uuid primary key default gen_random_uuid(), user_id uuid, built boolean, box_id uuid, deleted boolean default false);
create table deck_cards (id uuid primary key default gen_random_uuid(), user_id uuid, deck_id uuid, card_id text, name text, qty int default 1, board text default 'main', proxies int, deleted boolean default false);
create table logs (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, day date, data jsonb default '{}', updated_at timestamptz default now(), deleted boolean default false);
\i supabase/migrations/20261231190000_trade_extras.sql
\set A '\'00000000-0000-4000-8000-00000000000a\''
\set B '\'00000000-0000-4000-8000-00000000000b\''
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function be(who text) returns void language sql as $$ select set_config('test.uid', case when who = '' then '' else '00000000-0000-4000-8000-00000000000' || who end, false) $$;
create function fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function rule(d jsonb) returns void language sql security definer as $$ delete from logs; insert into logs (user_id, kind, data) values ('00000000-0000-4000-8000-00000000000a', 'traderule', d) $$;
/** What the friend sees as up for trade: 'set count' of each line. */
create function sees(card text) returns text language sql as $$ select coalesce(string_agg((i ->> 'set_code') || ' ' || (i ->> 'qty') || coalesce('/' || (i ->> 'tn'), ''), ', ' order by i ->> 'set_code', i ->> 'finish', (i ->> 'qty')::int), '')
  from jsonb_array_elements(friend_library('00000000-0000-4000-8000-00000000000a') -> 'items') i where i ->> 'name' = card and i ? 'tr' $$;
insert into auth.users values (:A), (:B);
insert into friend_names (user_id, name, trades) values (:A, 'Ann', 'all'), (:B, 'Bob', 'all'); insert into friends (user_id, friend_id) values (:A, :B), (:B, :A);
insert into folders (id, user_id, kind) values ('00000000-0000-4000-8000-0000000000f1', :A, 'box'), ('00000000-0000-4000-8000-0000000000f2', :A, 'deckbox'), ('00000000-0000-4000-8000-0000000000f3', :A, 'binder'), ('00000000-0000-4000-8000-0000000000f4', :B, 'wishlist');
insert into items (user_id, folder_id, card_id, name, set_code, finish, qty, price) values
  (:A, '00000000-0000-4000-8000-0000000000f1', 'f9', 'Fear', '9ED', 'nonfoil', 1, 0.21), (:A, '00000000-0000-4000-8000-0000000000f1', 'fi', 'Fear', 'ICE', 'nonfoil', 2, 0.17), (:A, '00000000-0000-4000-8000-0000000000f1', 'f6', 'Fear', '6ED', 'nonfoil', 6, 0.06),
  (:A, '00000000-0000-4000-8000-0000000000f1', 'b', 'Bilbo''s Deadly Slice', 'HOB', 'nonfoil', 14, 0.16), (:A, '00000000-0000-4000-8000-0000000000f1', 'b', 'Bilbo''s Deadly Slice', 'HOB', 'foil', 2, 0.22), (:A, '00000000-0000-4000-8000-0000000000f2', 'b', 'Bilbo''s Deadly Slice', 'HOB', 'nonfoil', 1, 0.16),
  (:A, null, 's', 'Swamp', 'LEA', 'nonfoil', 50, 1), (:B, '00000000-0000-4000-8000-0000000000f4', 'x', 'Fear', 'M10', 'nonfoil', 1, 1);
set role authenticated; set client_min_messages = notice; select be('b');
select ok('nothing by itself', sees('Fear') = '' and friend_matches() -> 'hits' = '[]');
select rule('{"all":true,"keep":4}'); select ok('any printing: 5 of 9 Fears, the best 4 stay', sees('Fear') = '6ED 5');
select ok('the deck''s copy isn''t counted: 12 of 16', sees('Bilbo''s Deadly Slice') = 'HOB 12' and sees('Swamp') = '');
select rule('{"all":true,"keep":4,"per":"print"}'); select ok('each printing: 2 of the 6th Edition ones', sees('Fear') = '6ED 2');
select rule('{"all":false,"cards":{"Fear":{"prints":{"f6":4}}}}'); select ok('only that printing, nothing else', sees('Fear') = '6ED 2' and jsonb_array_length(friend_library(:A) -> 'items') = 1);
select rule('{"all":true,"keep":4,"cards":{"Fear":{"never":true}}}'); select ok('never', sees('Fear') = '' and sees('Bilbo''s Deadly Slice') = 'HOB 12');
select rule('{"all":true,"keep":"x","min":[],"cards":7}'); select ok('odd settings break nothing', sees('Fear') = '6ED 5'); select rule('[]'); select ok('nor do these', sees('Fear') = '');
select rule('{"all":true,"keep":4}'); select ok('a wish of Bob''s is a match, with only the extras in it', friend_matches() -> 'hits' @> '[{"why":"wish","card":{"set_code":"6ED","qty":5}}]' and friend_matches()::text !~ '9ED|ICE');
select (friend_library(:A) #>> '{items,0,id}') as id0 \gset
reset role; select id as fear from items where set_code = '6ED' \gset
select id as ice from items where set_code = 'ICE' \gset
insert into items (id, user_id, name, card_id, qty) values ('00000000-0000-4000-8000-0000000000b1', :B, 'Mine', 'm', 1); set role authenticated;
create function pg_temp.offer(item uuid, n int) returns jsonb language sql as $$ select friend_trade_send(array['00000000-0000-4000-8000-00000000000a']::uuid[], jsonb_build_array(jsonb_build_object('from', '00000000-0000-4000-8000-00000000000a', 'to', auth.uid(), 'id', item, 'qty', n), jsonb_build_object('from', auth.uid(), 'to', '00000000-0000-4000-8000-00000000000a', 'id', '00000000-0000-4000-8000-0000000000b1', 'qty', 1))) $$;
select ok('Bob can ask for the 5, not for the 6th, nor for a line that isn''t listed', pg_temp.offer(:'fear', 5) ? 'id' and pg_temp.offer(:'fear', 6) ->> 'bad' = 'gone' and pg_temp.offer(:'ice', 1) ->> 'bad' = 'gone');
select ok('marking works on what''s listed only', friend_want(:A, :'fear', true) and friend_want(:A, :'ice', true) is null);
select be('a'); select friend_share('library', 'all'); select be('b'); select ok('with the full library: all 6, 5 for trade', sees('Fear') = '6ED 6/5' and jsonb_array_length(friend_library(:A) -> 'items') = 7);
select be('a'); select friend_share('trades', 'off'); select be('b'); select ok('library only: nothing says what''s for trade', friend_library(:A)::text !~ '"tr"|"tn"');
select ok('the settings and sums are out of reach', fails($$select * from friend_trade_auto('00000000-0000-4000-8000-00000000000a')$$) and friend_library(:A)::text !~ 'keep|traderule');
select be('a'); select friend_share('library', 'off'); select be('b'); select ok('off means off', friend_library(:A) is null and friend_matches() -> 'hits' = '[]');
\echo speed
reset role; insert into items (user_id, card_id, name, qty, price) select :A, 'k' || n, 'Bulk ' || (n % 6000), 3, n % 7 from generate_series(1, 18000) n; analyze; update friend_names set trades = 'all'; set role authenticated;
\timing on
select jsonb_array_length(friend_library(:A) -> 'items'); select length(friend_matches()::text);
