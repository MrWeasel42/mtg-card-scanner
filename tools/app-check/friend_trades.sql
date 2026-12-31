-- Checks wishlist matches and trades between friends the way the apps use them. On an empty local Postgres (never the live project):
--   psql -v ON_ERROR_STOP=1 -f tools/app-check/friend_trades.sql        (from the repository's folder)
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
\set C '\'00000000-0000-4000-8000-00000000000c\''
\set D '\'00000000-0000-4000-8000-00000000000d\''
create function ok(what text, yes boolean) returns void language plpgsql as $$ begin if yes is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function be(who text) returns void language sql as $$ select set_config('test.uid', case when who = '' then '' else '00000000-0000-4000-8000-00000000000' || who end, false) $$;
create function fails(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function u(who text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || who)::uuid $$;
create function it(who text, card text) returns uuid language sql security definer as $$ select id from items where user_id = u(who) and name = card and qty > 0 and not deleted and folder_id is distinct from ('00000000-0000-4000-8000-0000000000f' || who)::uuid $$;
/** Who has what for whom: 'a>b Card'. */
create function hits() returns text language sql as $$ select coalesce(string_agg(distinct right(h ->> 'from', 1) || '>' || right(h ->> 'to', 1) || ' ' || (h #>> '{card,name}'), ', ' order by right(h ->> 'from', 1) || '>' || right(h ->> 'to', 1) || ' ' || (h #>> '{card,name}')), '') from jsonb_array_elements(friend_matches() -> 'hits') h $$;
create function ln(a text, b text, card text, n int default 1) returns jsonb language sql as $$ select jsonb_build_object('from', u(a), 'to', u(b), 'id', it(a, card), 'qty', n) $$;
create function mine(t uuid) returns jsonb language sql as $$ select x from jsonb_array_elements(friend_trades_mine()) x where x ->> 'id' = t::text $$;
insert into auth.users values (:A), (:B), (:C), (:D);
insert into friend_names (user_id, name) values (:A, 'Ann'), (:B, 'Bob'), (:C, 'Cat'), (:D, 'Dan');
insert into friends (user_id, friend_id) select u(x), u(y) from unnest('{a,b,c}'::text[]) x, unnest('{a,b,c}'::text[]) y where x <> y;
insert into friends (user_id, friend_id) values (:A, :D), (:D, :A);                    -- Dan knows only Ann
insert into folders select ('00000000-0000-4000-8000-0000000000f' || x)::uuid, u(x), 'wishlist' from unnest('{a,b,c,d}'::text[]) x;
insert into items (user_id, folder_id, card_id, name) select u(x), ('00000000-0000-4000-8000-0000000000f' || x)::uuid, 'other', c from (values ('a', 'Zcard'), ('b', 'Xcard'), ('c', 'Ycard'), ('d', 'Xcard'), ('b', 'Nobody has it')) v (x, c);
insert into items (user_id, card_id, name, qty, price, purchase_price, note, location) values (:A, 'x1', 'Xcard', 2, 10, 987.65, 'SECRET', 'SECRET'), (:B, 'y1', 'Ycard', 1, 11, 987.65, 'SECRET', 'SECRET'), (:C, 'z1', 'Zcard', 1, 12, 987.65, 'SECRET', 'SECRET'), (:A, 'p1', 'Private', 1, 5, null, 'SECRET', null), (:B, 'q1', 'Other', 1, 5, null, null, null);
set role authenticated; set client_min_messages = notice;
\echo matches
select be('a'); select ok('nothing shared: no matches, no 3-way', hits() = '');
select be('c'); select friend_share('library', 'all'); select ok('sharing my library: I hear who wants my cards', hits() = 'c>a Zcard');
select be('a'); select ok('and Ann hears who has hers', hits() = 'c>a Zcard'); select friend_share('library', 'all'); select ok('both ways, Dan too', hits() = 'a>b Xcard, a>d Xcard, c>a Zcard');
select be('b'); select ok('not what goes on between two others', hits() = 'a>b Xcard'); select friend_share('library', 'all');
select be('a'); select ok('the circle closes: Bob has something for Cat', hits() = 'a>b Xcard, a>d Xcard, b>c Ycard, c>a Zcard');
select be('c'); select ok('Cat sees the same circle, not Dan', hits() = 'a>b Xcard, b>c Ycard, c>a Zcard'); select be('d'); select ok('Dan sees only his own', hits() = 'a>d Xcard');
select ok('nothing private', friend_matches()::text !~ 'SECRET|987|purchase|note|location|Nobody|Private');
select be('b'); select friend_share('library', 'some'); select friend_share_with('library', :C, true); select be('a'); select ok('Bob shows Ycard to Cat only: Ann hears nothing of it', hits() !~ 'Ycard'); select be('b'); select friend_share('library', 'all');
select friend_wish_tell(false); select be('a'); select ok('wish_tell off: nobody hears what Bob wants', hits() !~ 'a>b'); select be('b'); select ok('Bob still hears who has it', hits() ~ 'a>b Xcard'); select friend_wish_tell(true);
reset role; update items set for_trade = true where name = 'Xcard' and card_id = 'x1'; set role authenticated;
select be('a'); select friend_share('library', 'off'); select friend_share('trades', 'all'); select be('b'); select ok('up for trade is enough', hits() ~ 'a>b Xcard' and friend_matches()::text ~ '"tr": true');
select ok('marked cards count', friend_want(:C, it('c', 'Zcard'), true) and hits() ~ 'c>b Zcard'); select friend_want(:C, it('c', 'Zcard'), false);
select ok('tables and inner functions are closed', fails('select * from friend_trades') and fails('select * from friend_trade_people') and fails('select friend_open_to(null, null)') and fails('select friend_trade_gone(null)') and fails('update friend_trades set status = ''agreed'''));
\echo a trade between two
select be('b'); select friend_trade_send(array[:A]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard', 2), ln('b', 'a', 'Other')), jsonb_build_object(:B, 4.5), ' hi ') ->> 'id' as t \gset
select ok('sent: Bob said yes, Ann hasn''t', mine(:'t') @> '{"status":"open","note":"hi","gone":[],"people":[{"name":"Ann","yes":null},{"name":"Bob","yes":true}]}' and mine(:'t') #>> '{lines,0,card,name}' = 'Xcard' and mine(:'t') ->> 'cash' ~ '4.5');
select ok('nothing private in it', friend_trades_mine()::text !~ 'SECRET|987|purchase|location');
select ok('a card Ann doesn''t show can''t be asked for', friend_trade_send(array[:A]::uuid[], jsonb_build_array(jsonb_build_object('from', :A::uuid, 'to', :B::uuid, 'id', it('a', 'Private'), 'qty', 1))) ->> 'bad' = 'gone');
select ok('nor more than there are', friend_trade_send(array[:A]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard', 2), ln('a', 'b', 'Xcard'))) ->> 'bad' = 'gone');
select ok('nor someone''s card as if it was mine', friend_trade_send(array[:A]::uuid[], jsonb_build_array(jsonb_build_object('from', :B::uuid, 'to', :A::uuid, 'id', it('a', 'Xcard'), 'qty', 1))) ->> 'bad' = 'gone');
select ok('nonsense refused', fails($$select friend_trade_send(array[u('a')], '[]')$$) and fails($$select friend_trade_send(array[u('a')], jsonb_build_array(ln('a', 'b', 'Xcard', -1)))$$) and fails($$select friend_trade_send(array[u('b')], jsonb_build_array(ln('a', 'b', 'Xcard')))$$) and fails($$select friend_trade_send(array[u('a')], jsonb_build_array(ln('a', 'c', 'Xcard')))$$)
  and fails($$select friend_trade_send(array[u('a')], jsonb_build_array(ln('a', 'b', 'Xcard')), jsonb_build_object(u('b'), -5))$$) and fails($$select friend_trade_send(array[u('a')], jsonb_build_array(ln('a', 'b', 'Xcard')), jsonb_build_object(u('c'), 5))$$) and fails($$select friend_trade_send(array[u('a')], jsonb_build_array(ln('a', 'b', 'Xcard')), jsonb_build_object(u('b'), 'x'))$$));
select ok('not with a stranger', friend_trade_send(array[:D]::uuid[], jsonb_build_array(jsonb_build_object('from', :B::uuid, 'to', :D::uuid, 'id', it('b', 'Other'), 'qty', 1))) ->> 'bad' = 'friends');
select be('c'); select ok('nobody else sees it or can touch it', mine(:'t') is null and friend_trade_answer(:'t', true) is null and friend_trade_answer(:'t', false) is null and not friend_trade_done(:'t'));
select be('a'); select ok('not done before it''s agreed', not friend_trade_done(:'t'));
-- Ann sends it back changed, with a card Bob can't see otherwise. Bob can keep that card in when he changes it again
select friend_trade_send(array[:B]::uuid[], jsonb_build_array(ln('a', 'b', 'Private'), ln('b', 'a', 'Other')), '{}', '', :'t') ->> 'id' as t2 \gset
select ok('the old one is over', mine(:'t') is null and friend_trade_answer(:'t', true) is null and friend_trade_send(array[:B]::uuid[], jsonb_build_array(ln('b', 'a', 'Other')), '{}', '', :'t') ->> 'bad' = 'old');
select be('b'); select friend_trade_send(array[:A]::uuid[], jsonb_build_array(jsonb_build_object('from', :A::uuid, 'to', :B::uuid, 'id', it('a', 'Private'), 'qty', 1), ln('b', 'a', 'Other'), ln('b', 'a', 'Ycard')), '{}', '', :'t2') ->> 'id' as t3 \gset
select ok('changed again', mine(:'t3') @> '{"status":"open"}');
reset role; update items set qty = 0 where name = 'Ycard' and user_id = :B; set role authenticated;
select be('a'); select ok('Bob doesn''t have Ycard now: said, and no yes to it', mine(:'t3') -> 'gone' = '[2]' and friend_trade_answer(:'t3', true) = 'gone' and mine(:'t3') @> '{"status":"open"}');
reset role; insert into items (user_id, card_id, name) values (:B, 'y1', 'Ycard'); set role authenticated;
select ok('it''s back, on another line: fine', mine(:'t3') -> 'gone' = '[]' and friend_trade_answer(:'t3', true) = 'agreed'); select ok('done counts once', friend_trade_done(:'t3') and not friend_trade_done(:'t3'));
select be('b'); select ok('too late to call it off', friend_trade_answer(:'t3', false) is null and mine(:'t3') @> '{"status":"agreed","people":[{"name":"Ann","done":true},{"name":"Bob","done":false}]}'); select ok('Bob''s turn', friend_trade_done(:'t3'));
select friend_trade_send(array[:A]::uuid[], jsonb_build_array(ln('b', 'a', 'Other'))) ->> 'id' as t \gset
select be('a'); select ok('no', friend_trade_answer(:'t', false) = 'declined' and friend_trade_answer(:'t', true) is null and mine(:'t') @> '{"people":[{"name":"Ann","yes":false}]}');
\echo between three
select be('a'); select friend_trade_send(array[:B, :C]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard'), ln('b', 'c', 'Ycard'), ln('c', 'a', 'Zcard'))) ->> 'id' as t \gset
select ok('everyone needs a part, and no cash', fails($$select friend_trade_send(array[u('b'), u('c')], jsonb_build_array(ln('a', 'b', 'Xcard')))$$) and fails($$select friend_trade_send(array[u('b'), u('c')], jsonb_build_array(ln('a', 'b', 'Xcard'), ln('c', 'a', 'Zcard')), jsonb_build_object(u('a'), 5))$$));
select ok('all three have to be friends', friend_trade_send(array[:B, :D]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard'), ln('a', 'd', 'Xcard'))) ->> 'bad' = 'friends');
select be('b'); select ok('one yes isn''t enough', friend_trade_answer(:'t', true) = 'open'); select be('c'); select ok('the last yes is', friend_trade_answer(:'t', true) = 'agreed');
select be('b'); select ok('called off before anyone swapped', friend_trade_answer(:'t', false) = 'cancelled');
select friend_share('library', 'some'); select friend_share_with('library', :A, true); select friend_share_with('library', :C, false);
select be('a'); select ok('Bob doesn''t show it to Cat, so Ann can''t offer it to her', friend_trade_send(array[:B, :C]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard'), ln('b', 'c', 'Ycard'), ln('c', 'a', 'Zcard'))) ->> 'bad' = 'gone');
select friend_trade_send(array[:B]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard'))) ->> 'id' as t \gset
select friend_remove(:B); select ok('not friends anymore: the trade is off, no matches', mine(:'t') @> '{"status":"cancelled"}' and hits() !~ 'b'); select ok('and no new one', friend_trade_send(array[:B]::uuid[], jsonb_build_array(ln('a', 'b', 'Xcard'))) ->> 'bad' = 'friends');
select be(''); select ok('signed out: nothing', friend_trades_mine() = '[]' and hits() = '' and fails('select friend_trade_send(array[u(''a'')], ''[]'')')); set role anon; select ok('anon: closed', fails('select friend_matches()') and fails('select friend_trades_mine()'));
\echo speed
reset role; insert into items (user_id, card_id, name, price) select u(x), 'b' || n, 'Bulk ' || n, 1 from unnest('{a,b,c}'::text[]) x, generate_series(1, 10000) n; insert into items (user_id, folder_id, card_id, name) select u(x), ('00000000-0000-4000-8000-0000000000f' || x)::uuid, 'w', 'Bulk ' || n * 7 from unnest('{a,b,c}'::text[]) x, generate_series(1, 300) n;
insert into friends (user_id, friend_id) values (:A, :B), (:B, :A); update friend_names set library = 'all'; analyze; set role authenticated;
select be('a'); \timing on
select length(friend_matches()::text), jsonb_array_length(friend_matches() -> 'hits');
