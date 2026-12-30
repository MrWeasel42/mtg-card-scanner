-- Binders like real ones: cards in a chosen pocket, several to a pocket, and how each binder is laid out.
alter table public.items add column if not exists pocket text, add column if not exists pocket_pos real;
alter table public.folders add column if not exists page_opts jsonb;
comment on column public.items.pocket is 'The binder pocket this card was put in, "folder id:pocket number from 0" (app/js/binder.js); empty = the binder''s layout decides. Ignored once the card is in another folder.';
comment on column public.items.pocket_pos is 'Order inside the pocket, lowest in front; empty = 0, foils first';
comment on column public.folders.page_opts is '{layout: set|sort|hand, set, sort, dir, split}: how a page binder is laid out (app/js/binder.js)';
