-- Every change to a class register or a result rebuilt the whole accountability report on the spot.
-- Saving a class of 40 meant 40 rebuilds, and some saves ran out of time without a word.
-- A change now only counts itself. The report is rebuilt once, when somebody opens it and something has changed.
create sequence if not exists public.accountability_changes;
create sequence if not exists public.accountability_seen;
revoke all on sequence public.accountability_changes, public.accountability_seen from public, anon, authenticated;

create or replace function public.trigger_refresh_accountability() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  perform nextval('public.accountability_changes');
  return null;
end $$;

create or replace function public.freshen_accountability_cache() returns boolean
language plpgsql security definer set search_path to 'public' as $$
declare v_now bigint; v_seen bigint;
begin
  select last_value into v_now from public.accountability_changes;
  select last_value into v_seen from public.accountability_seen;
  if v_now = v_seen then return false; end if;
  -- Somebody else opening the page is already rebuilding it.
  if not pg_try_advisory_xact_lock(hashtext('accountability_cache')) then return false; end if;
  perform public.refresh_accountability_cache();
  perform setval('public.accountability_seen', v_now);
  return true;
end $$;
revoke all on function public.freshen_accountability_cache() from public, anon, authenticated;
grant execute on function public.freshen_accountability_cache() to service_role;
select nextval('public.accountability_changes'), nextval('public.accountability_changes');
