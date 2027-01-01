-- Checks who can see which decks. On an empty local Postgres (never the live project), from the repository's folder:
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/friend_decks.sql
create role anon; create role authenticated; create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
create table folders (id uuid primary key, kind text, deleted boolean default false, user_id uuid);
create table items (id uuid primary key, user_id uuid, folder_id uuid, card_id text, name text, set_code text, set_name text, number text, rarity text, type_line text, mana_value real, colors text,
  finish text, condition text, lang text, qty int default 1, price numeric, altered boolean, misprint boolean, signed boolean, grade jsonb, deleted boolean default false);
create table decks (id uuid primary key, user_id uuid, folder_id uuid, name text, format text, description text, cover_card_id text, updated_at timestamptz default now(), deleted boolean default false, built boolean, box_id uuid, goals jsonb);
create table deck_cards (id uuid primary key default gen_random_uuid(), user_id uuid, deck_id uuid, card_id text, name text, qty int default 1, board text default 'main', category text, mana_value real, type_line text, colors text,
  updated_at timestamptz default now(), deleted boolean default false, finish text, proxies int, standin jsonb);
\i supabase/migrations/20261231050000_friends.sql
\i supabase/migrations/20261231153000_friend_titles_badges.sql
\i supabase/migrations/20261231160000_friend_rank_titles.sql
\i supabase/migrations/20270101200000_friend_decks.sql
\set A '\'00000000-0000-4000-8000-00000000000a\''
\set B '\'00000000-0000-4000-8000-00000000000b\''
\set C '\'00000000-0000-4000-8000-00000000000c\''
\set b1 '\'00000000-0000-4000-8000-0000000000b1\''
\set b2 '\'00000000-0000-4000-8000-0000000000b2\''
\set i1 '\'00000000-0000-4000-8000-0000000000c1\''
\set i2 '\'00000000-0000-4000-8000-0000000000c2\''
insert into auth.users values (:A), (:B), (:C);
insert into friend_names (user_id, name) values (:A, 'Eric'), (:B, 'Cooper'), (:C, 'Eve');
insert into friends (user_id, friend_id) values (:A, :B), (:B, :A), (:A, :C), (:C, :A);
insert into decks (id, user_id, name, format, description, built, goals, deleted) values (:b1, :A, 'B1', 'commander', 'SECRET', true, '{"x":"SECRET"}', false), (:b2, :A, 'B2', 'commander', null, true, null, false), (:i1, :A, 'I1', 'modern', null, null, null, false), (:i2, :A, 'I2', 'modern', null, false, null, false),
  (gen_random_uuid(), :A, 'Gone', 'modern', null, true, null, true);
insert into deck_cards (user_id, deck_id, card_id, name, qty, board, colors, mana_value, proxies, standin, deleted) values (:A, :b1, 'c1', 'Eluge', 1, 'commander', 'U', 4, null, null, false), (:A, :b1, 'c2', 'Island', 30, 'main', '', 0, 7, '{"id":"x","name":"SECRET"}', false),
  (:A, :b1, 'c3', 'Cut', 1, 'main', 'R', 9, null, null, true), (:A, :b1, 'c4', 'Maybe', 1, 'maybe', 'G', 9, null, null, false), (:A, :i1, 'c5', 'Opt', 4, 'main', 'U', 1, null, null, false), (:A, :i1, 'c6', 'Bolt', 4, 'main', 'R', 2, null, null, false);
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function be(who text) returns void language sql as $$ select set_config('test.uid', case when who = '' then '' else '00000000-0000-4000-8000-00000000000' || who end, false) $$;
create function fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function names(j jsonb) returns text language sql as $$ select string_agg(x ->> 'name', ',' order by x ->> 'name') from jsonb_array_elements(j) x $$;
set role authenticated;
select be('b'); select ok('nothing shared at first', friend_decks_list(:A) = '[]' and friend_deck(:A, :b1) is null and (friend_list() #>> '{friends,0,decks_open}')::int = 0);
select be('a'); select friend_share('decks', 'all'); select be('b'); select ok('who alone opens nothing', friend_decks_list(:A) = '[]');
select be('a'); select friend_share('decks_built', 'all'); select be('b');
select ok('all built, no ideas, nothing deleted', names(friend_decks_list(:A)) = 'B1,B2' and friend_deck(:A, :i1) is null and (friend_list() #>> '{friends,0,decks_open}')::int = 2);
select friend_decks_list(:A) as l, friend_deck(:A, :b1) as d \gset
select ok('the line', :'l'::jsonb -> 0 @> '{"n":31,"cmd":"Eluge","art":"c1","ci":"U","built":true}'); select ok('the cards, without the one taken out', jsonb_array_length(:'d'::jsonb -> 'cards') = 3);
select ok('nothing private', (:'l' || :'d') !~ 'SECRET|standin|prox|goals|descr|user_id|box|folder');
select be('a'); select friend_share('decks_built', 'some'); select friend_share('decks_ideas', 'some'); select ok('chosen ones are counted', friend_decks_choose(array[:b2, :i1]::uuid[], true) = 2); select ok('and listed', jsonb_array_length(friend_list() -> 'deck_ids') = 2);
select be('b'); select ok('only the chosen ones, of both', names(friend_decks_list(:A)) = 'B2,I1' and friend_deck(:A, :b1) is null); select ok('colors and picture without a commander', friend_decks_list(:A) -> 1 @> '{"art":"c6","ci":"RU","cmd":null,"built":false}');
select ok('nobody chooses someone else''s deck, or turns it off', friend_decks_choose(array[:b1]::uuid[], true) = 0 and friend_decks_choose(array[:b2]::uuid[], false) = 0 and names(friend_decks_list(:A)) = 'B2,I1');
select be('a'); select friend_share('decks', 'some'); select friend_share_with('decks', :B, true); select be('b'); select ok('chosen friend', names(friend_decks_list(:A)) = 'B2,I1');
select be('c'); select ok('the other friend: nothing', friend_decks_list(:A) = '[]' and friend_deck(:A, :b2) is null); select ok('sharing decks opens no cards', friend_library(:A) is null);
select be('a'); select friend_decks_choose(array[:b2]::uuid[], false); select friend_share('decks_ideas', 'all'); select be('b'); select ok('all ideas, no built one chosen', names(friend_decks_list(:A)) = 'I1,I2');
select ok('closed doors', fails('select * from friend_decks') and fails($$insert into friend_decks select id, user_id from decks$$) and fails('select * from friend_decks_open(null)') and fails($$select friend_share('decks', 'everyone')$$) and fails($$select friend_share('decks_built', 'x')$$));
select be(''); set role anon; select ok('signed out: nothing', fails($$select friend_decks_list('00000000-0000-4000-8000-00000000000a')$$) and fails($$select friend_deck('00000000-0000-4000-8000-00000000000a', null)$$));
set role authenticated; select be('a'); select friend_share('decks', 'off'); select be('b'); select ok('off is off at once', friend_decks_list(:A) = '[]' and friend_deck(:A, :i1) is null);
select be('a'); select friend_share('decks', 'all'); select friend_remove(:B); select be('b'); select ok('not friends anymore', friend_decks_list(:A) = '[]');
reset role; delete from decks; select ok('a purged deck takes its choice with it', not exists (select 1 from friend_decks));
