-- Cards the browser scanner couldn't recognize are logged too, without a guess (Eric, Dec 31 2026). Outcome "later": read after all.
alter table public.scan_logs alter column guess drop not null;

-- For the evening look at the day's scans: passes made here by hand (select scan_log_pass()), good for an hour, that only let the
-- edge function scan-log show scans. Only their hash is kept.
create table if not exists public.scan_log_passes (hash text primary key, until timestamptz not null);
alter table public.scan_log_passes enable row level security;
revoke all on public.scan_log_passes from anon, authenticated;

create or replace function public.scan_log_pass() returns text language plpgsql security definer set search_path = '' as $$
declare pass text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.scan_log_passes where until < now();
  insert into public.scan_log_passes values (encode(extensions.digest(pass, 'sha256'), 'hex'), now() + interval '1 hour');
  return pass;
end $$;
revoke all on function public.scan_log_pass() from public, anon, authenticated, service_role;

create or replace function public.scan_log_pass_ok(pass text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.scan_log_passes p where p.hash = encode(extensions.digest(pass, 'sha256'), 'hex') and p.until > now())
$$;
revoke all on function public.scan_log_pass_ok(text) from public, anon, authenticated;
grant execute on function public.scan_log_pass_ok(text) to service_role;
