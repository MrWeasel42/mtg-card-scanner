-- Checks proxy_added (proxies scanned on the PC or the sorter go on the list of proxies). On an empty local Postgres (never the live project):
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/proxy_added.sql        (from the repository's folder)
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
create table decks (id uuid primary key, user_id uuid, deleted boolean default false);
create table deck_cards (id uuid primary key default gen_random_uuid(), user_id uuid, deck_id uuid, name text, qty int, proxies int, deleted boolean default false);
create table logs (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, day date, data jsonb default '{}', deleted boolean default false);
\i supabase/migrations/20270101193000_proxy_added.sql
do $$ declare t text; begin foreach t in array '{decks,deck_cards,logs}'::text[] loop execute format('alter table %I enable row level security; create policy own on %1$I using (user_id = auth.uid()) with check (user_id = auth.uid()); grant all on %1$I to authenticated', t); end loop; end $$;
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function u(who text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || who)::uuid $$;
create function px(n text) returns text language sql as $$ select coalesce(string_agg(data ->> 'qty', ',' order by data ->> 'qty'), '') from logs where kind = 'proxy' and not deleted and data ->> 'name' = n $$;
insert into decks values (u('1'), u('a'), false), (u('2'), u('a'), true);
insert into deck_cards (user_id, deck_id, name, qty, proxies) values (u('a'), u('1'), 'Mox', 1, 1), (u('a'), u('2'), 'Mox', 1, 1), (u('a'), u('1'), 'Opt', 4, null);
insert into logs (user_id, kind, data) values (u('a'), 'proxy', '{"name":"Ring","card_id":"r","qty":2}'), (u('b'), 'proxy', '{"name":"Ring","card_id":"r","qty":7}');
set role authenticated; select set_config('test.uid', u('a')::text, false);
select ok('three added', proxy_added(u('9'), '[{"name":"Ring","card_id":"x","qty":1},{"name":"Mox","card_id":"m","qty":1},{"name":"Opt","card_id":"o","qty":1},{"name":"","qty":3},{"name":"None","qty":0}]') = '{"added": 3}');
select ok('on the line that was there, its printing kept', px('Ring') = '3' and (select data ->> 'card_id' from logs where data ->> 'name' = 'Ring') = 'r'), ok('the one in a deck counts, a deleted deck doesn''t', px('Mox') = '2'), ok('a new line', px('Opt') = '1');
select ok('sent again: nothing changes', proxy_added(u('9'), '[{"name":"Ring","qty":1}]') = '{"added": 0}' and px('Ring') = '3'), ok('its mark is hidden', (select deleted from logs where id = u('9')));
select ok('the same card twice', proxy_added(u('8'), '[{"name":"New","card_id":"n","qty":1},{"name":"New","card_id":"n2","qty":2}]') = '{"added": 3}' and px('New') = '3');
select set_config('test.uid', u('b')::text, false); select ok('someone else''s list is untouched', px('Ring') = '7');
select set_config('test.uid', '', false);
do $$ begin perform proxy_added(gen_random_uuid(), '[]'); raise exception 'FAILED: signed out'; exception when others then if sqlerrm <> 'Not signed in' then raise; end if; end $$;
set role anon; do $$ begin perform proxy_added(gen_random_uuid(), '[]'); raise exception 'FAILED: anon'; exception when insufficient_privilege then null; end $$;
