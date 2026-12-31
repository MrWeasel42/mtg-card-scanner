-- What friends show off to each other: the set badges they've earned, and a title for the few people who were given one.
-- Badges are worked out on the person's own device (app/js/badges.js) and sent up when they change; every friend sees them, with or
-- without the library switched on. A title is only ever typed into this table by the owner of the project. No function sets one, on
-- purpose, so nobody can give themselves one. As with the other friends tables: no grants, no policies.
create table if not exists public.friend_flair (
  user_id uuid primary key references auth.users (id) on delete cascade,
  title text check (length(btrim(title)) between 1 and 60),
  badges text[] not null default '{}'            -- 'LTR~mainf': set code and badge, best first
);
alter table public.friend_flair enable row level security;
revoke all on public.friend_flair from anon, authenticated;

/** My earned badges, all of them each time. */
create or replace function public.friend_badges_set(list text[]) returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if list is null or cardinality(list) > 8000 or exists (select 1 from unnest(list) b where b is null or b !~ '^[A-Z0-9_]{1,10}~(main|mainf|art|artf|show|special|serial)$') then raise exception 'bad badges'; end if;
  insert into public.friend_flair (user_id, badges) values (auth.uid(), list) on conflict (user_id) do update set badges = excluded.badges;
end $$;

/** As before, plus my title, and each friend's title and badges. */
create or replace function public.friend_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object('name', n.name, 'library', n.library, 'trades', n.trades) from public.friend_names n where n.user_id = (select auth.uid())), '{}'::jsonb)
    || jsonb_build_object('title', (select l.title from public.friend_flair l where l.user_id = (select auth.uid())),
      'friends', coalesce((select jsonb_agg(jsonb_build_object('id', f.friend_id, 'name', n.name, 'library', f.library, 'trades', f.trades, 'open', public.friend_open(f.friend_id),
        'title', l.title, 'badges', coalesce(to_jsonb(l.badges), '[]'::jsonb),
        'wants', (select count(*) from public.friend_wants w join public.items i on i.id = w.item_id and not i.deleted where w.owner_id = f.user_id and w.user_id = f.friend_id)) order by lower(n.name))
      from public.friends f left join public.friend_names n on n.user_id = f.friend_id left join public.friend_flair l on l.user_id = f.friend_id where f.user_id = (select auth.uid())), '[]'::jsonb))
$$;
revoke all on function public.friend_badges_set(text[]) from public, anon, authenticated;
grant execute on function public.friend_badges_set(text[]) to authenticated;
