-- Cards added on the PC or the sorter go off the wishlist (the apps' own adds: app/js/wish_got.js, the same rules, change them together).
-- The PC and the sorter don't have the wishlist, so after adding a session they send what was added, once: batch is that session's own id, and sending it
-- again changes nothing and gives the same answer. cards: [{ name, card_id, set_code, set_name, number, finish, lang, qty }], only cards that are really new.
-- The same printing (set, number, finish, language) comes off right away. The same card in another printing becomes a question in the apps (logs, "wishask").
-- Runs as the person signed in, so it only ever sees and changes their own rows. Returns { taken: copies that came off, ask: questions }.
create or replace function public.wish_added(batch uuid, cards jsonb) returns jsonb language plpgsql security invoker set search_path to '' as $$
declare me uuid := auth.uid(); c record; w record; left_ int; n int; taken int := 0; ids jsonb; ask jsonb := '[]'; was jsonb;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if jsonb_typeof(cards) is distinct from 'array' or jsonb_array_length(cards) > 20000 then raise exception 'Bad list of cards'; end if;
  insert into public.logs (id, user_id, kind, day, data) values (batch, me, 'wishask', current_date, '{}') on conflict (id) do nothing;
  if not found then
    select l.data into was from public.logs l where l.id = batch and l.user_id = me;
    return jsonb_build_object('taken', coalesce((was ->> 'taken')::int, 0), 'ask', coalesce(jsonb_array_length(was -> 'cards'), 0));
  end if;
  for c in select x.name, min(x.card_id) card_id, upper(coalesce(x.set_code, '')) set_code, min(x.set_name) set_name, coalesce(x.number, '') number, coalesce(nullif(x.finish, ''), 'nonfoil') finish, coalesce(nullif(x.lang, ''), 'en') lang, sum(x.qty)::int qty
      from jsonb_to_recordset(cards) x (name text, card_id text, set_code text, set_name text, number text, finish text, lang text, qty int) where x.qty > 0 group by 1, 3, 5, 6, 7 order by 1, 3, 5, 6, 7 loop
    left_ := c.qty; ids := '[]';
    for w in select i.id, i.qty, upper(coalesce(i.set_code, '')) = c.set_code and coalesce(i.number, '') = c.number and i.finish = c.finish and i.lang = c.lang as same
        from public.items i join public.folders f on f.id = i.folder_id where i.user_id = me and i.name = c.name and not i.deleted and i.qty > 0 and f.kind = 'wishlist' and not f.deleted order by i.added_at, i.id for update of i loop
      if not w.same then ids := ids || to_jsonb(w.id);
      elsif left_ > 0 then
        n := least(left_, w.qty); left_ := left_ - n; taken := taken + n;
        update public.items set qty = case when n < w.qty then w.qty - n else w.qty end, deleted = n >= w.qty where id = w.id;
      end if;
    end loop;
    if left_ > 0 and ids <> '[]' then
      ask := ask || jsonb_build_object('name', c.name, 'card_id', c.card_id, 'set_code', c.set_code, 'set_name', c.set_name, 'number', c.number, 'finish', c.finish, 'lang', c.lang, 'qty', left_, 'w', ids);
    end if;
  end loop;
  -- a wishlist line that came off for a later card in the same list isn't asked about
  select coalesce(jsonb_agg(a.v order by a.k), '[]') into ask from jsonb_array_elements(ask) with ordinality a (v, k)
    where exists (select 1 from public.items i where i.user_id = me and not i.deleted and i.id in (select x::uuid from jsonb_array_elements_text(a.v -> 'w') x));
  update public.logs set data = jsonb_build_object('cards', ask, 'taken', taken), deleted = ask = '[]' where id = batch;
  return jsonb_build_object('taken', taken, 'ask', jsonb_array_length(ask));
end $$;
revoke all on function public.wish_added(uuid, jsonb) from public, anon;
grant execute on function public.wish_added(uuid, jsonb) to authenticated;
