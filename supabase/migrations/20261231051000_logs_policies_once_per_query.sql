-- Look the signed-in user up once per query, not once per row (same rule as before)
alter policy "logs own select" on public.logs using ((select auth.uid()) = user_id);
alter policy "logs own insert" on public.logs with check ((select auth.uid()) = user_id);
alter policy "logs own update" on public.logs using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "logs own delete" on public.logs using ((select auth.uid()) = user_id);
