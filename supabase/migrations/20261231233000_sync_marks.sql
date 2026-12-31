-- The newest change in each of your tables, so an app that's open can ask once a minute if there's anything new
-- instead of asking every table (five requests).
create or replace function public.sync_marks() returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'folders', (select max(updated_at) from public.folders where user_id = (select auth.uid())),
    'items', (select max(updated_at) from public.items where user_id = (select auth.uid())),
    'decks', (select max(updated_at) from public.decks where user_id = (select auth.uid())),
    'deck_cards', (select max(updated_at) from public.deck_cards where user_id = (select auth.uid())),
    'logs', (select max(updated_at) from public.logs where user_id = (select auth.uid())))
$$;
revoke all on function public.sync_marks() from public, anon;
grant execute on function public.sync_marks() to authenticated;
