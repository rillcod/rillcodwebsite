-- The app now works out who needs help in src/lib/analytics/needs-help.ts.
-- This older function runs with full rights and could be called by anyone, even without signing in,
-- and it returned the names of learners. Only the server may call it.
do $$
declare fn regprocedure;
begin
  for fn in select oid::regprocedure from pg_proc where proname = 'get_at_risk_students' and pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;
