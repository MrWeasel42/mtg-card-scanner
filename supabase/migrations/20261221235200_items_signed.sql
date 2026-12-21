-- Signed copies: a flag next to altered and misprint, plus who signed it (the artist or anyone else).
-- Nullable like altered and misprint, because a batch upload can mix rows with and without the new fields.
alter table public.items add column if not exists signed boolean default false, add column if not exists signed_by text default '';
comment on column public.items.signed is 'Somebody signed this copy (the artist or anyone else)';
comment on column public.items.signed_by is 'Who signed it, empty when not known';
