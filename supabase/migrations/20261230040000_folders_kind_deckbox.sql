-- Building a deck makes a "deckbox" folder, which the old check refused: that one row stopped all syncing on the device.
alter table public.folders drop constraint folders_kind_check, add constraint folders_kind_check
  check (kind = any (array['binder','list','wishlist','box','deckfolder','trade','deckbox']));
