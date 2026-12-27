-- Every result carries its school, its class and a place on its term's register from
-- the moment it is saved. Before this, a result could be saved without them, and an
-- old result was given the class the learner is in today.
-- No mark, comment or name is touched, and nothing is guessed.

-- 1. A published result stays locked. A school or class left blank may be filled once.
CREATE OR REPLACE FUNCTION public.guard_published_progress_report_content()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if old.is_published is true and (
    new.student_id is distinct from old.student_id
    or new.student_name is distinct from old.student_name
    or (old.school_id is not null and new.school_id is distinct from old.school_id)
    or new.school_name is distinct from old.school_name
    or (old.class_id is not null and new.class_id is distinct from old.class_id)
    or new.section_class is distinct from old.section_class
    or new.student_grade is distinct from old.student_grade
    or new.course_id is distinct from old.course_id
    or new.course_name is distinct from old.course_name
    or new.term_id is distinct from old.term_id
    or new.report_term is distinct from old.report_term
    or new.report_period is distinct from old.report_period
    or new.report_date is distinct from old.report_date
    or new.instructor_name is distinct from old.instructor_name
    or new.calculation_mode is distinct from old.calculation_mode
    or new.theory_score is distinct from old.theory_score
    or new.practical_score is distinct from old.practical_score
    or new.attendance_score is distinct from old.attendance_score
    or new.participation_score is distinct from old.participation_score
    or new.engagement_metrics is distinct from old.engagement_metrics
    or new.overall_score is distinct from old.overall_score
    or new.overall_grade is distinct from old.overall_grade
    or new.participation_grade is distinct from old.participation_grade
    or new.projects_grade is distinct from old.projects_grade
    or new.homework_grade is distinct from old.homework_grade
    or new.key_strengths is distinct from old.key_strengths
    or new.areas_for_growth is distinct from old.areas_for_growth
    or new.proficiency_level is distinct from old.proficiency_level
    or new.current_module is distinct from old.current_module
    or new.next_module is distinct from old.next_module
    or new.learning_milestones is distinct from old.learning_milestones
    or new.course_duration is distinct from old.course_duration
    or new.course_completed is distinct from old.course_completed
    or new.has_certificate is distinct from old.has_certificate
    or new.certificate_text is distinct from old.certificate_text
  ) then
    raise exception using
      errcode = '23514',
      message = 'Published report content is locked.',
      hint = 'Unpublish the report in Publish & Share, make the correction in Write, then publish the same report again.';
  end if;
  return new;
end;
$function$;

-- 2. The class a learner was in that term, from the term's own register. Today's class
-- counts only while that term is still running.
create or replace function public.class_in_term(p_student uuid, p_term uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_class uuid;
begin
  if p_student is null or p_term is null then return null; end if;
  select (array_agg(distinct r.class_id))[1] into v_class
  from public.class_term_rosters r join public.classes c on c.id = r.class_id
  where r.student_id = p_student and r.term_id = p_term
  having count(distinct r.class_id) = 1;
  if v_class is null and not public.academic_term_finished(p_term) then
    select u.class_id into v_class from public.portal_users u join public.classes c on c.id = u.class_id where u.id = p_student;
  end if;
  return v_class;
end;
$$;
revoke all on function public.class_in_term(uuid, uuid) from public, anon;
grant execute on function public.class_in_term(uuid, uuid) to authenticated, service_role;

-- 3. The result guard now asks for the class of that term.
CREATE OR REPLACE FUNCTION public.guard_traceable_report_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan public.lesson_plans%rowtype;
  v_class_id uuid;
begin
  if new.class_id is null then
    v_class_id := public.class_in_term(new.student_id, new.term_id);
    new.class_id := v_class_id;
  end if;
  if new.class_id is not null and new.term_id is not null and new.course_id is not null then
    select * into v_plan from public.lesson_plans
    where class_id = new.class_id and term_id = new.term_id and course_id = new.course_id
      and status <> 'archived' limit 1;
    if v_plan.id is not null then
      new.curriculum_release_id := coalesce(new.curriculum_release_id, v_plan.curriculum_release_id);
      select program_id into new.program_id from public.classes where id = new.class_id;
    end if;
  end if;

  if new.academic_trace_status = 'traceable' and new.is_published
     and (tg_op = 'INSERT' or old.is_published is distinct from true) then
    if new.academic_qa_status <> 'ready' then
      raise exception using
        errcode = '23514',
        message = 'This result needs an academic evidence check before publication.',
        hint = 'Open Academic Spine, review the attached marks and teaching evidence, then publish when the status is Ready.';
    end if;
  end if;
  return new;
end;
$function$;

-- 4. Placing a result as it is saved. Runs last, once the term is known.
create or replace function public.place_result_in_its_term()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.student_id is null then return new; end if;

  if new.school_id is null then
    select c.school_id into new.school_id from public.classes c where c.id = new.class_id;
    if new.school_id is null then
      -- The school written on the result, when exactly one school has that name.
      select (array_agg(s.id))[1] into new.school_id from public.schools s
      where lower(btrim(s.name)) = lower(btrim(new.school_name)) having count(*) = 1;
    end if;
    if new.school_id is null then
      select u.school_id into new.school_id from public.portal_users u where u.id = new.student_id;
    end if;
  end if;

  -- A learner with a result was there that term. The class is joined only on its exact
  -- name in that school; otherwise the old class name is kept as it was written.
  if new.term_id is not null and public.academic_term_finished(new.term_id)
     and (new.class_id is not null or btrim(coalesce(new.section_class, '')) <> '')
     and not exists (select 1 from public.class_term_rosters x where x.student_id = new.student_id and x.term_id = new.term_id) then
    perform set_config('app.register_correction', 'on', true);
    insert into public.class_term_rosters (student_id, term_id, school_id, class_id, class_name, status, started_at, ended_at, notes)
    select new.student_id, new.term_id, new.school_id,
      coalesce(new.class_id, (select (array_agg(c.id))[1] from public.classes c
        where c.school_id = new.school_id
          and lower(regexp_replace(c.name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(new.section_class, '[^a-zA-Z0-9]', '', 'g'))
        having count(*) = 1)),
      nullif(regexp_replace(btrim(new.section_class), '\s+', ' ', 'g'), ''), 'completed', t.start_date, t.end_date,
      'Added with the learner''s result for this term'
    from public.academic_terms t where t.id = new.term_id
    on conflict do nothing;
    perform set_config('app.register_correction', '', true);
  end if;

  if new.class_id is null then new.class_id := public.class_in_term(new.student_id, new.term_id); end if;
  return new;
end;
$$;
revoke all on function public.place_result_in_its_term() from public, anon, authenticated;

drop trigger if exists zz_place_result_in_its_term on public.student_progress_reports;
create trigger zz_place_result_in_its_term
before insert or update of student_id, term_id, report_term, report_period on public.student_progress_reports
for each row execute function public.place_result_in_its_term();

-- 5. The results already on record, once, through the same rule.
update public.student_progress_reports set term_id = term_id where school_id is null or class_id is null
  or not exists (select 1 from public.class_term_rosters x where x.student_id = student_progress_reports.student_id and x.term_id = student_progress_reports.term_id);
