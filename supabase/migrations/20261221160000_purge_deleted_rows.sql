-- Permanently removes rows that were soft-deleted (deleted = true) more than 30 days ago, once a day.
-- Every app deletes by setting deleted = true so other devices see the delete when they sync. After 30 days every
-- device that still syncs has seen it, so the row can go. A device that hasn't synced in 30 days does a full re-sync
-- (app/js/core.js, machine/sorter/cloud.py) so it can't bring purged rows back.
-- Uses pg_cron only (no pg_net): the job runs as plain SQL inside the database.

create extension if not exists pg_cron;

create or replace function public.purge_deleted_rows(keep_days integer default 30)
returns table (tbl text, purged bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff timestamptz := now() - make_interval(days => greatest(keep_days, 30));   -- never less than 30 days
  n bigint;
begin
  -- children first: deck lines, then decks, collection lines, then folders (live rows pointing at a purged folder
  -- get folder_id = null through the existing ON DELETE SET NULL keys).
  delete from public.deck_cards where deleted and updated_at < cutoff; get diagnostics n = row_count; tbl := 'deck_cards'; purged := n; return next;
  delete from public.decks      where deleted and updated_at < cutoff; get diagnostics n = row_count; tbl := 'decks';      purged := n; return next;
  delete from public.items      where deleted and updated_at < cutoff; get diagnostics n = row_count; tbl := 'items';      purged := n; return next;
  delete from public.folders    where deleted and updated_at < cutoff; get diagnostics n = row_count; tbl := 'folders';    purged := n; return next;
end
$$;

-- Only the scheduler (and the dashboard) may run it; signed-in app users can't call it through the API.
revoke all on function public.purge_deleted_rows(integer) from public, anon, authenticated;

-- Daily at 09:17 UTC (4:17 AM Eastern). Re-running this migration just replaces the job.
select cron.schedule('purge-deleted-rows', '17 9 * * *', $$select public.purge_deleted_rows(30)$$);
