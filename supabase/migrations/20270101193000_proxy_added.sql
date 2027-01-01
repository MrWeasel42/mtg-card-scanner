-- Proxies scanned on the PC or the sorter go on the list of proxies, never into the collection (the web app's own list: app/js/proxies.js, the same rules:
-- rows of logs, kind 'proxy', data { name, card_id, qty }, one for each card; qty is every proxy of it, also the ones in decks (deck_cards.proxies)).
-- cards: [{ name, card_id, qty }]. batch is that send's own id: sending it again changes nothing. The mark for that is a row that's already deleted,
-- so no app shows it and the monthly cleanup takes it. Runs as the person signed in. Returns { added: copies }.
create or replace function public.proxy_added(batch uuid, cards jsonb) returns jsonb language plpgsql security invoker set search_path to '' as $$
declare me uuid := auth.uid(); c record; row_ uuid; has int; added int := 0;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if jsonb_typeof(cards) is distinct from 'array' or jsonb_array_length(cards) > 20000 then raise exception 'Bad list of cards'; end if;
  insert into public.logs (id, user_id, kind, day, data, deleted) values (batch, me, 'proxyadd', current_date, '{}', true) on conflict (id) do nothing;
  if not found then return jsonb_build_object('added', 0); end if;
  for c in select x.name, min(x.card_id) card_id, sum(x.qty)::int qty from jsonb_to_recordset(cards) x (name text, card_id text, qty int) where x.qty > 0 and coalesce(x.name, '') <> '' group by 1 order by 1 loop
    row_ := null; has := 0;
    select l.id, (l.data ->> 'qty')::int into row_, has from public.logs l where l.user_id = me and l.kind = 'proxy' and not l.deleted and l.data ->> 'name' = c.name order by (l.data ->> 'qty')::int desc, l.id limit 1 for update;
    has := greatest(coalesce(has, 0), coalesce((select sum(least(k.proxies, k.qty)) from public.deck_cards k join public.decks d on d.id = k.deck_id
      where k.user_id = me and k.name = c.name and not k.deleted and k.proxies > 0 and not d.deleted), 0));
    if row_ is null then
      insert into public.logs (id, user_id, kind, day, data) values (gen_random_uuid(), me, 'proxy', current_date, jsonb_build_object('name', c.name, 'card_id', c.card_id, 'qty', has + c.qty));
    else
      update public.logs l set data = l.data || jsonb_build_object('qty', has + c.qty) where l.id = row_;
    end if;
    added := added + c.qty;
  end loop;
  return jsonb_build_object('added', added);
end $$;
revoke all on function public.proxy_added(uuid, jsonb) from public, anon;
grant execute on function public.proxy_added(uuid, jsonb) to authenticated;
