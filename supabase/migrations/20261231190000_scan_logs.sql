-- Every card scanned with the camera in a phone's browser: what the scanner read, a small picture of the card, and what the
-- person made of it, so the scanner can be improved (Eric, Dec 31 2026). Written and read only by the edge function scan-log.
create table if not exists public.scan_logs (
  id         uuid primary key,
  user_id    uuid references auth.users(id) on delete set null,
  at         timestamptz not null default now(),
  guess      jsonb not null,             -- { id, name, set, number, finish, sure }
  read       jsonb,                      -- what the text reader saw: { alt, off, sets, numbers, tries }
  device     text,                       -- "iPhone 2x"
  final      jsonb,                      -- the card on the scan list in the end, same shape as guess
  outcome    text,                       -- added, fixed (changed, not added yet), removed, undone, cleared (the whole list)
  ended_at   timestamptz,
  pic_bytes  integer,                    -- null: no picture (never came, or cleared to save space)
  -- another printing or card than the scanner said, or taken off. Not the finish: the scanner doesn't read that.
  wrong      boolean generated always as (coalesce(outcome in ('removed', 'undone') or final->>'id' <> guess->>'id', false)) stored
);
create index if not exists scan_logs_at on public.scan_logs (at desc);
create index if not exists scan_logs_user on public.scan_logs (user_id, at desc);
-- No policies on purpose: nobody can read other people's scans through the API.
alter table public.scan_logs enable row level security;
revoke all on public.scan_logs from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scan-pics', 'scan-pics', false, 200000, array['image/jpeg']) on conflict (id) do nothing;

/** The oldest pictures past the space they may take together. The edge function deletes those files. */
create or replace function public.scan_pics_over(max_bytes bigint, most integer default 100) returns table (id uuid)
language sql stable security definer set search_path = '' as $$
  select s.id from (select l.id, l.at, sum(l.pic_bytes) over (order by l.at desc, l.id) as total from public.scan_logs l where l.pic_bytes is not null) s
  where s.total > max_bytes order by s.at limit most
$$;
revoke all on function public.scan_pics_over(bigint, integer) from public, anon, authenticated;
grant execute on function public.scan_pics_over(bigint, integer) to service_role;

/** Eric's account, the only one that may look at the scans. */
create or replace function public.scan_log_owner(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets o where o.name = 'justtcg_owner' and o.decrypted_secret = uid::text)
$$;
revoke all on function public.scan_log_owner(uuid) from public, anon, authenticated;
grant execute on function public.scan_log_owner(uuid) to service_role;

-- The text takes little room, but not forever: a year (pictures are gone long before, or go with the next clean-up).
select cron.schedule('purge-scan-logs', '37 9 * * *', $$delete from public.scan_logs where at < now() - interval '1 year' and pic_bytes is null$$);
