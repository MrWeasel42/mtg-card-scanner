-- Everyone without a title of their own can show one for what their collection is worth. Off until they turn it on.
-- The cloud adds up the value itself (as Home does: everything owned, no wishlist or lists) and only ever tells friends the title.
alter table public.friend_flair add column if not exists show_rank boolean not null default false, add column if not exists rank text;

/** The title for a collection's value. The same list is RANKS in app/js/friends.js, change together (friends.test.js compares them). */
create or replace function public.friend_rank(v numeric) returns text language sql immutable set search_path to '' as $$
  select case when v >= 1000000 then 'God-Pharaoh of Cardboard' when v >= 500000 then 'Eldrazi Titan' when v >= 250000 then 'Elder Dragon' when v >= 100000 then 'Planeswalker'
    when v >= 50000 then 'Dragonlord' when v >= 25000 then 'Archmage' when v >= 10000 then 'Guildmaster' when v >= 5000 then 'Knight' when v >= 2500 then 'Merchant'
    when v >= 1000 then 'Squire' when v >= 500 then 'Peasant' else 'Filthy Peasant' end
$$;

/** Turn my value title on or off; with nothing, only work it out again (if it's on). */
create or replace function public.friend_rank_set(turn boolean default null) returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if turn is not null then insert into public.friend_flair (user_id, show_rank) values (auth.uid(), turn) on conflict (user_id) do update set show_rank = excluded.show_rank; end if;
  update public.friend_flair set rank = case when show_rank then public.friend_rank((select coalesce(sum(i.price * i.qty), 0)::numeric from public.items i left join public.folders d on d.id = i.folder_id and not d.deleted
    where i.user_id = auth.uid() and not i.deleted and (d.kind is null or d.kind not in ('wishlist', 'list')))) end
  where user_id = auth.uid() and (show_rank or rank is not null);
end $$;

/** As before; a title someone was given (given) always wins over the one for their collection's value. */
create or replace function public.friend_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object('name', n.name, 'library', n.library, 'trades', n.trades) from public.friend_names n where n.user_id = (select auth.uid())), '{}'::jsonb)
    || coalesce((select jsonb_build_object('title', coalesce(l.title, case when l.show_rank then l.rank end), 'given', l.title is not null, 'ranked', l.show_rank) from public.friend_flair l where l.user_id = (select auth.uid())), '{}'::jsonb)
    || jsonb_build_object('friends', coalesce((select jsonb_agg(jsonb_build_object('id', f.friend_id, 'name', n.name, 'library', f.library, 'trades', f.trades, 'open', public.friend_open(f.friend_id),
        'title', coalesce(l.title, case when l.show_rank then l.rank end), 'given', l.title is not null, 'badges', coalesce(to_jsonb(l.badges), '[]'::jsonb),
        'wants', (select count(*) from public.friend_wants w join public.items i on i.id = w.item_id and not i.deleted where w.owner_id = f.user_id and w.user_id = f.friend_id)) order by lower(n.name))
      from public.friends f left join public.friend_names n on n.user_id = f.friend_id left join public.friend_flair l on l.user_id = f.friend_id where f.user_id = (select auth.uid())), '[]'::jsonb))
$$;
revoke all on function public.friend_rank(numeric), public.friend_rank_set(boolean) from public, anon, authenticated;
grant execute on function public.friend_rank_set(boolean) to authenticated;
