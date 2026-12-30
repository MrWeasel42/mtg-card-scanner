-- A deleted line stays deleted. A device that hadn't heard of a delete yet could refresh that line's price and send the whole
-- line back with deleted = false: on Dec 22-24 2026 that brought 6,538 deleted cards back. Now a deleted line only comes back
-- when the app says so by setting restored_at (Undo). Any other write to it is ignored, and the line gets a new updated_at so
-- the device that sent it hears about the delete on its next pull.
-- Not on folders: the sorter and the Windows app bring a deleted box back on purpose when cards go into a location of that name.
alter table public.items      add column if not exists restored_at timestamptz;
alter table public.decks      add column if not exists restored_at timestamptz;
alter table public.deck_cards add column if not exists restored_at timestamptz;
comment on column public.items.restored_at is 'Set by Undo: the only way a deleted line comes back (trigger keep_deleted)';

create or replace function public.keep_deleted() returns trigger language plpgsql set search_path to '' as $$
begin
  if old.deleted and not new.deleted and new.restored_at is not distinct from old.restored_at then
    -- another card under the same id (a sorter that was set up from scratch counts from 1 again) is a new line, not an old one
    if tg_table_name = 'items' and (to_jsonb(new) ->> 'card_id') is distinct from (to_jsonb(old) ->> 'card_id') then return new; end if;
    new := old;
    new.updated_at := now();
  end if;
  return new;
end $$;

create or replace trigger keep_deleted before update on public.items      for each row execute function public.keep_deleted();
create or replace trigger keep_deleted before update on public.decks      for each row execute function public.keep_deleted();
create or replace trigger keep_deleted before update on public.deck_cards for each row execute function public.keep_deleted();
