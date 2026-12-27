-- People cannot raise their own access.
--
-- Three doors let someone outside give themselves access the office never gave:
--   1. Signing up from outside carries a role the visitor typed. It was believed, and an
--      administrator made that way was switched on at once.
--   2. A signed-in person could edit any part of their own record, role and school included.
--   3. Learners could write their own exam marks, and anybody attached to a school could
--      read and change that school's invoices.
--   4. The database functions that make invoices, settle payments and change results could
--      be called by anybody at all, signed in or not.
-- The server routes work with the service key, so nothing they do is affected.

-- 1. A new login never decides its own role.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role text := lower(coalesce(new.raw_user_meta_data->>'role', 'student'));
  v_school_id uuid;
  v_enrollment_type text;
begin
  -- Staff accounts are made by the office, which writes the record itself right after the
  -- login. Google only proves an email: it signs known parents in and never makes a person.
  if v_role not in ('student', 'parent')
     or coalesce(new.raw_app_meta_data->>'provider', 'email') <> 'email' then
    return new;
  end if;

  begin
    v_school_id := nullif(new.raw_user_meta_data->>'school_id', '')::uuid;
  exception when others then
    v_school_id := null;
  end;
  begin
    v_enrollment_type := public.canonical_academic_enrollment_type(nullif(new.raw_user_meta_data->>'enrollment_type', ''));
  exception when others then
    v_enrollment_type := null;
  end;

  -- Off until the server has placed the person in a school and, for a learner, a class.
  insert into public.portal_users (id, email, full_name, role, school_id, enrollment_type, is_active, created_at, updated_at)
  values (
    new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    v_role, v_school_id, v_enrollment_type, false, now(), now()
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2. What a person may change on a record straight from their own login.
-- Runs as the caller, so server routes and trusted database functions pass untouched.
create or replace function public.guard_portal_user_self_edit()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  v_own constant text[] := array[
    'full_name', 'phone', 'bio', 'profile_image_url', 'photo_url', 'avatar_url', 'date_of_birth', 'gender',
    'current_module', 'last_login', 'reputation_score', 'whatsapp_opt_in',
    'portfolio_share_token', 'portfolio_share_token_expires_at', 'updated_at'];
begin
  if current_user not in ('authenticated', 'anon') or public.is_admin() then
    return new;
  end if;
  if old.id = auth.uid() then
    if (to_jsonb(new) - v_own) is distinct from (to_jsonb(old) - v_own) then
      raise exception 'Only the office can change this part of your account.' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.role not in ('student', 'parent')
     or new.role is distinct from old.role
     or new.id is distinct from old.id
     or new.email is distinct from old.email then
    raise exception 'Only the office can change this part of an account.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Named to run before the triggers that fill in other fields.
drop trigger if exists aaa_guard_portal_user_self_edit on public.portal_users;
create trigger aaa_guard_portal_user_self_edit
  before update on public.portal_users
  for each row execute function public.guard_portal_user_self_edit();

-- 3a. Exam papers and marks are written by the server only; staff keep their access.
drop policy if exists "Students update own CBT sessions" on public.cbt_sessions;
create policy "Staff update CBT sessions" on public.cbt_sessions
  for update to authenticated using (is_staff()) with check (is_staff());
drop policy if exists "Students start CBT sessions" on public.cbt_sessions;
drop policy if exists "Users can insert their own exam attempts" on public.exam_attempts;

-- 3b. A school sees its invoices; the server writes them. Learners and parents keep reading their own.
drop policy if exists "Schools can manage their own invoices" on public.invoices;
create policy "Schools can view their own invoices" on public.invoices
  for select to authenticated
  using (get_my_role() = 'school' and school_id = get_my_school_id());

-- 3c. Payments: a family can start one and see its own; only the server or an administrator settles it.
drop policy if exists "parent_insert_payment_transactions" on public.payment_transactions;
create policy "parent_insert_payment_transactions" on public.payment_transactions
  for insert to authenticated
  with check (is_parent() and portal_user_id = auth.uid() and payment_status = 'pending');
drop policy if exists "payment_transactions_update_finance_staff" on public.payment_transactions;
create policy "payment_transactions_update_finance_staff" on public.payment_transactions
  for update to authenticated using (is_admin()) with check (is_admin());
drop policy if exists "Staff can view school transactions" on public.payment_transactions;
create policy "Staff can view school transactions" on public.payment_transactions
  for select to authenticated using (is_admin() or (is_staff() and school_id = get_my_school_id()));
drop policy if exists "parents manage own plans" on public.instalment_plans;
create policy "parents read own plans" on public.instalment_plans
  for select using (parent_id = auth.uid());
drop policy if exists "plan owner access items" on public.instalment_items;
create policy "plan owner reads items" on public.instalment_items
  for select using (exists (select 1 from public.instalment_plans ip where ip.id = instalment_items.plan_id and ip.parent_id = auth.uid()));

-- 3d. A report card is written by staff, never by somebody naming themselves as the teacher.
drop policy if exists "Teachers manage progress reports" on public.student_progress_reports;
create policy "Teachers manage progress reports" on public.student_progress_reports
  for all to authenticated
  using (is_admin() or (is_staff() and teacher_id = auth.uid()))
  with check (is_admin() or (is_staff() and teacher_id = auth.uid()));

-- 3e. Learner records are added by staff or the server. A stranger's row could name another
-- family's child and open that child's results to them.
drop policy if exists "Public can insert students" on public.students;
drop policy if exists "Staff manage students legacy" on public.students;
create policy "Staff manage students legacy" on public.students
  for all to authenticated using (is_staff()) with check (is_staff());

-- 4. These functions trust whoever calls them, so only the server may call them.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = any (array[
        -- money
        'allocate_payment_to_invoice', 'create_billing_cycle_with_invoice', 'create_invoice_atomic',
        'create_school_term_invoice_atomic', 'ensure_settled_invoice_atomic', 'finalize_full_refund_atomic',
        'process_payment_atomic', 'recompute_invoice_balances_atomic', 'settle_billing_cycle_payment_atomic',
        'supersede_pending_payment_attempts', 'update_billing_cycle_with_invoice',
        -- results, promotion and teaching
        'ensure_class_teaching_plan', 'evaluate_progress_report_academic_qa', 'process_student_level_decision', 'publish_academic_assessment_scheme',
        'recalculate_academic_result', 'recalculate_traceable_progress_report', 'rewrite_curriculum_project_shape',
        'sync_academic_terms_is_current', 'upsert_enrollment_term_grade',
        -- office and families
        'consume_communication_rate_limit', 'discard_partnership_agreement', 'discard_withdrawn_partnership_agreements',
        'get_or_create_inbox_conversation', 'handover_primary_duty', 'replace_live_partnership_documents',
        'unlink_parent_from_student',
        -- these hand back names, emails or answers
        'check_constraint_allowed_values', 'curriculum_project_shapes', 'find_school_student_name_conflicts',
        'get_due_flashcards', 'get_people_accountability', 'refresh_dashboard_stats'])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;

  -- Used by signed-in pages, never by a visitor.
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = any (array[
        'check_timetable_conflicts', 'get_admin_session_graded_counts', 'get_dashboard_activity',
        'get_school_dashboard_stats', 'get_student_dashboard_stats', 'get_teacher_dashboard_stats',
        'increment_question_upvotes', 'merge_my_metadata'])
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;

-- The view answered with its owner's rights; it now shows each person only what they may see.
alter view public.class_term_teaching_progress set (security_invoker = true);

notify pgrst, 'reload schema';
