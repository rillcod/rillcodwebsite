-- Two things kept true where they are written, so no page has to work them out.
--
-- 1. In August the First Term register was filled with last year's learners before
--    anybody said who was back. A learner who sits an exam, comes to a lesson or hands
--    in work this school year is plainly back, so the register says so. It only answers
--    for a learner nobody has checked. A learner a person took off stays off.
-- 2. A learner's gender and birthday are one fact, held on the account and on the
--    learner record. Whichever is written, the other follows.

create or replace function public.learner_is_here(p_learner uuid, p_when timestamptz default now())
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  v_class uuid; v_school uuid; v_year text; v_from date; v_term uuid; v_done integer;
begin
  select u.class_id, u.school_id into v_class, v_school from portal_users u
   where u.id = p_learner and u.role = 'student' and u.is_active and u.is_deleted is not true;
  if v_class is null then return false; end if;
  select t.id, t.academic_year into v_term, v_year from academic_terms t where t.id = live_academic_term_id();
  if v_year is null then return false; end if;
  select min(t.start_date) into v_from from academic_terms t where t.academic_year = v_year;
  if p_when < v_from then return false; end if;

  update class_term_rosters r set reinstated_at = p_when
    from academic_terms t
   where t.id = r.term_id and t.academic_year = v_year and r.student_id = p_learner and r.class_id = v_class
     and r.status = 'active' and coalesce(r.reinstated_at, r.started_at) < v_from;
  get diagnostics v_done = row_count;
  if v_done > 0 then return true; end if;

  -- In the class, yet never written on this year's register.
  if not exists (select 1 from class_term_rosters r join academic_terms t on t.id = r.term_id
                  where t.academic_year = v_year and r.student_id = p_learner and r.class_id = v_class) then
    insert into class_term_rosters (class_id, student_id, term_id, school_id, status, started_at)
    values (v_class, p_learner, v_term, v_school, 'active', p_when) on conflict do nothing;
    return true;
  end if;
  return false;
end $$;
revoke all on function public.learner_is_here(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.learner_is_here(uuid, timestamptz) to service_role;

create or replace function public.learner_was_here() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_row jsonb := to_jsonb(new); v_learner uuid;
begin
  if tg_table_name = 'attendance' and coalesce(v_row->>'status', '') not in ('present', 'late') then return null; end if;
  v_learner := coalesce(v_row->>'portal_user_id', v_row->>'user_id')::uuid;
  if v_learner is null and v_row->>'student_id' is not null then
    select s.user_id into v_learner from students s where s.id = (v_row->>'student_id')::uuid;
  end if;
  if v_learner is not null then perform learner_is_here(v_learner); end if;
  return null;
exception when others then
  -- The child's exam or work always goes through, whatever the register says.
  raise warning 'learner_was_here: %', sqlerrm;
  return null;
end $$;
revoke all on function public.learner_was_here() from public, anon, authenticated;

drop trigger if exists zz_learner_was_here on public.cbt_sessions;
create trigger zz_learner_was_here after insert on public.cbt_sessions for each row execute function public.learner_was_here();
drop trigger if exists zz_learner_was_here on public.assignment_submissions;
create trigger zz_learner_was_here after insert on public.assignment_submissions for each row execute function public.learner_was_here();
drop trigger if exists zz_learner_was_here on public.attendance;
create trigger zz_learner_was_here after insert or update of status on public.attendance for each row execute function public.learner_was_here();

-- A teacher who writes a child's score says the child was there. Taking a whole list off by mistake is
-- mended the same way: a score written later in the same term puts the child back in the class.
-- In the first 30 days of a school year teachers still finish last year's results, so those say nothing.
create or replace function public.result_means_here(p_learner uuid, p_term uuid, p_when timestamptz)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v_class uuid; v_year text; v_from date; v_end date; v_done integer;
begin
  select t.academic_year, t.end_date into v_year, v_end from academic_terms t where t.id = p_term;
  if v_year is null or v_year is distinct from (select academic_year from academic_terms where id = live_academic_term_id()) then return false; end if;
  select min(start_date) into v_from from academic_terms where academic_year = v_year;
  if p_when < v_from + 30 then return false; end if;
  select class_id into v_class from portal_users where id = p_learner and role = 'student' and is_active and is_deleted is not true;
  if v_class is null then return false; end if;
  if p_when::date <= v_end then
    perform set_config('app.register_correction', 'on', true);
    update class_term_rosters r set status = 'active', ended_at = null, reinstated_at = p_when
     where r.student_id = p_learner and r.class_id = v_class and r.term_id = p_term and r.status = 'withdrawn' and r.ended_at < p_when;
    get diagnostics v_done = row_count;
    perform set_config('app.register_correction', '', true);
    if v_done > 0 then return true; end if;
  end if;
  return learner_is_here(p_learner, p_when);
end $$;
revoke all on function public.result_means_here(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.result_was_written() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(new.overall_score, 0) <= 0 or (tg_op = 'UPDATE' and coalesce(old.overall_score, 0) > 0) then return null; end if;
  perform result_means_here(new.student_id, new.term_id, now());
  return null;
exception when others then
  raise warning 'result_was_written: %', sqlerrm;
  return null;
end $$;
revoke all on function public.result_was_written() from public, anon, authenticated;
drop trigger if exists zz_result_was_written on public.student_progress_reports;
create trigger zz_result_was_written after insert or update of overall_score on public.student_progress_reports for each row execute function public.result_was_written();
select public.result_means_here(r.student_id, r.term_id, r.created_at) from public.student_progress_reports r where r.overall_score > 0 and r.student_id is not null and r.term_id is not null;

-- Those who already sat an exam this school year.
select public.learner_is_here(x.user_id, x.at) from (select user_id, max(created_at) at from public.cbt_sessions where user_id is not null group by user_id) x;

-- One way of writing it, so "Male" and "male" are never two groups.
create or replace function public.tidy_gender() returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.gender := case lower(btrim(new.gender)) when '' then null when 'm' then 'male' when 'boy' then 'male' when 'f' then 'female' when 'girl' then 'female' else lower(btrim(new.gender)) end;
  return new;
end $$;
drop trigger if exists tidy_gender on public.portal_users;
create trigger tidy_gender before insert or update of gender on public.portal_users for each row when (new.gender is not null) execute function public.tidy_gender();
drop trigger if exists tidy_gender on public.students;
create trigger tidy_gender before insert or update of gender on public.students for each row when (new.gender is not null) execute function public.tidy_gender();

create or replace function public.learner_details_one() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_table_name = 'portal_users' then
    update students s set gender = coalesce(new.gender, s.gender), date_of_birth = coalesce(new.date_of_birth, s.date_of_birth)
     where s.user_id = new.id and (s.gender is distinct from coalesce(new.gender, s.gender) or s.date_of_birth is distinct from coalesce(new.date_of_birth, s.date_of_birth));
  elsif new.user_id is not null then
    update portal_users u set gender = coalesce(new.gender, u.gender), date_of_birth = coalesce(new.date_of_birth, u.date_of_birth)
     where u.id = new.user_id and u.role = 'student' and (u.gender is distinct from coalesce(new.gender, u.gender) or u.date_of_birth is distinct from coalesce(new.date_of_birth, u.date_of_birth));
  end if;
  return null;
exception when others then
  raise warning 'learner_details_one: %', sqlerrm;
  return null;
end $$;
revoke all on function public.learner_details_one() from public, anon, authenticated;
drop trigger if exists zz_learner_details_one on public.portal_users;
create trigger zz_learner_details_one after update of gender, date_of_birth on public.portal_users for each row
  when (new.role = 'student' and (new.gender is distinct from old.gender or new.date_of_birth is distinct from old.date_of_birth)) execute function public.learner_details_one();
drop trigger if exists zz_learner_details_one on public.students;
create trigger zz_learner_details_one after insert or update of gender, date_of_birth, user_id on public.students for each row execute function public.learner_details_one();

-- Fill the side that is empty. Nothing already written is changed, only its capital letter.
update public.students set gender = gender where gender is not null and gender <> lower(btrim(gender));
update public.portal_users set gender = gender where gender is not null and gender <> lower(btrim(gender));
update public.portal_users u set gender = coalesce(u.gender, s.gender), date_of_birth = coalesce(u.date_of_birth, s.date_of_birth)
  from public.students s where s.user_id = u.id and u.role = 'student' and ((u.gender is null and s.gender is not null) or (u.date_of_birth is null and s.date_of_birth is not null));
update public.students s set gender = coalesce(s.gender, u.gender), date_of_birth = coalesce(s.date_of_birth, u.date_of_birth)
  from public.portal_users u where s.user_id = u.id and u.role = 'student' and ((s.gender is null and u.gender is not null) or (s.date_of_birth is null and u.date_of_birth is not null));

-- The form parents open from the class link also asks for their email.
alter table public.join_answers add column if not exists email text;

-- A teacher leaves a school. Every class must have a main teacher, so the old rule that emptied the class could only fail.
-- Classes still running must be given to another teacher first. Closed classes keep the teacher who taught them.
create or replace function public.sync_class_ownership_from_teacher_schools() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    update classes set teacher_id = new.teacher_id, updated_at = now() where school_id = new.school_id and teacher_id is null;
  elsif tg_op = 'DELETE' then
    if not exists (select 1 from portal_users where id = old.teacher_id and school_id = old.school_id)
       and exists (select 1 from portal_users where id = old.teacher_id)
       and exists (select 1 from schools where id = old.school_id)
       and exists (select 1 from classes where school_id = old.school_id and teacher_id = old.teacher_id and status = 'active') then
      raise exception using errcode = '23514', message = 'This teacher still has a class in this school. Choose who takes it first.';
    end if;
  end if;
  return null;
end $$;
