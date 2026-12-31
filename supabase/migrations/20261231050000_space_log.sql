-- One row a day with how big the database is, so there's warning before the free plan's 500 MB fills up (Eric, Dec 31 2026).
-- A daily check outside the database adds down_bytes (estimated from the request logs, which only go back a day) and warns him.
create table if not exists public.space_log (
  day        date primary key,
  db_bytes   bigint not null,            -- every database on the server, which is what Supabase counts
  items      bigint not null,            -- collection lines, deleted ones included
  users      integer not null,
  down_bytes bigint                      -- sent to the apps that day (UTC), estimated
);
-- No policies on purpose: nobody can read it through the API.
alter table public.space_log enable row level security;
revoke all on public.space_log from anon, authenticated;

create or replace function public.log_space() returns void language sql security definer set search_path = '' as $$
  insert into public.space_log (day, db_bytes, items, users)
  select (now() at time zone 'utc')::date, (select sum(pg_database_size(datname)) from pg_database),
         (select count(*) from public.items), (select count(*) from auth.users)
  on conflict (day) do update set db_bytes = excluded.db_bytes, items = excluded.items, users = excluded.users
$$;
revoke all on function public.log_space() from public, anon, authenticated;
select cron.schedule('log-space', '27 9 * * *', $$select public.log_space()$$);
