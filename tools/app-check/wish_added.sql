-- Checks wish_added (cards added on the PC or the sorter go off the wishlist). On an empty local Postgres (never the live project):
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/wish_added.sql        (from the repository's folder)
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
create table folders (id uuid primary key, user_id uuid, kind text, deleted boolean default false);
create table items (id uuid primary key default gen_random_uuid(), user_id uuid, folder_id uuid, name text, set_code text, number text, finish text default 'nonfoil', lang text default 'en', qty int default 1 check (qty >= 0), added_at timestamptz default now(), deleted boolean default false);
create table logs (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, day date, data jsonb default '{}', deleted boolean default false);
\i supabase/migrations/20261231230000_wish_added.sql
do $$ declare t text; begin foreach t in array '{folders,items,logs}'::text[] loop execute format('alter table %I enable row level security; create policy own on %1$I using (user_id = auth.uid()) with check (user_id = auth.uid()); grant all on %1$I to authenticated', t); end loop; end $$;
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function u(who text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || who)::uuid $$;
create function wl(n text) returns text language sql as $$ select coalesce(string_agg(set_code || ' ' || finish || ' ' || qty, ', ' order by set_code, finish), '') from items where name = n and not deleted and folder_id is not null $$;
insert into folders values (u('1'), u('a'), 'wishlist'), (u('2'), u('b'), 'wishlist'), (u('3'), u('a'), 'list');
insert into items (user_id, folder_id, name, set_code, number, finish, qty) values (u('a'), u('1'), 'Sol Ring', 'CMM', '396', 'nonfoil', 3), (u('a'), u('1'), 'Opt', 'XLN', '65', 'nonfoil', 1), (u('a'), u('1'), 'Bolt', 'LEA', '161', 'nonfoil', 1), (u('a'), u('1'), 'Bolt', 'CLU', '141', 'foil', 1),
  (u('a'), u('3'), 'Cube card', 'M10', '1', 'nonfoil', 1), (u('b'), u('2'), 'Sol Ring', 'CMM', '396', 'nonfoil', 3), (u('a'), u('1'), 'Pair', 'AAA', '1', 'nonfoil', 1);
set role authenticated; select set_config('test.uid', u('a')::text, false);
create temp table r as select wish_added(u('9'), '[{"name":"Sol Ring","set_code":"cmm","number":"396","finish":"nonfoil","lang":"en","qty":1},{"name":"Opt","set_code":"DOM","number":"60","qty":1},{"name":"Bolt","set_code":"clu","number":"141","finish":"foil","qty":1},
  {"name":"Cube card","set_code":"m10","number":"1","qty":1},{"name":"Pair","set_code":"ZZZ","number":"2","qty":1},{"name":"Pair","set_code":"aaa","number":"1","qty":1},{"name":"Nothing","set_code":"x","number":"1","qty":4}]') a;
select ok('two taken + Pair, one question', (select a from r) = '{"ask": 1, "taken": 3}'), ok('1 of 3 comes off', wl('Sol Ring') = 'CMM nonfoil 2'), ok('another printing stays', wl('Opt') = 'XLN nonfoil 1');
select ok('the right one of two printings', wl('Bolt') = 'LEA nonfoil 1'), ok('other lists stay', wl('Cube card') = 'M10 nonfoil 1'), ok('gone when it was the last one', wl('Pair') = '');
select ok('the question', (select data #>> '{cards,0,name}' from logs) = 'Opt' and (select data #>> '{cards,0,w,0}' from logs) = (select id::text from items where name = 'Opt') and (select kind = 'wishask' and not deleted from logs));
select ok('sent again: the same answer, nothing changes', wish_added(u('9'), '[{"name":"Sol Ring","set_code":"cmm","number":"396","qty":1}]') = '{"ask": 1, "taken": 3}'); select ok('still 2', wl('Sol Ring') = 'CMM nonfoil 2');
select ok('nothing to ask: no question left', wish_added(u('8'), '[{"name":"Sol Ring","set_code":"cmm","number":"396","qty":5}]') = '{"ask": 0, "taken": 2}');
select ok('and it''s closed', (select deleted from logs where id = u('8')) and wl('Sol Ring') = '');
select ok('another finish is asked', wish_added(u('7'), '[{"name":"Bolt","set_code":"LEA","number":"161","finish":"foil","qty":1}]') = '{"ask": 1, "taken": 0}');
select set_config('test.uid', u('b')::text, false); select ok('someone else''s wishlist is untouched', wl('Sol Ring') = 'CMM nonfoil 3');
select set_config('test.uid', '', false);
do $$ begin perform wish_added(gen_random_uuid(), '[]'); raise exception 'FAILED: signed out'; exception when others then if sqlerrm <> 'Not signed in' then raise; end if; end $$;
set role anon; do $$ begin perform wish_added(gen_random_uuid(), '[]'); raise exception 'FAILED: anon'; exception when insufficient_privilege then null; end $$;
