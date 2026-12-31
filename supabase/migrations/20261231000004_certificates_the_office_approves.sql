-- A certificate is for one finished part of a course: a published result of 50 or more, for a term that has
-- ended (a special programme ends on its own date), approved by the office. The old rule waited for a quality mark that nothing ever gave, so nobody
-- could earn one, and it would have sent certificates out with no person looking.
drop trigger if exists auto_issue_verified_academic_certificate on public.student_progress_reports;
drop function if exists public.auto_issue_verified_academic_certificate();
drop function if exists public.issue_verified_academic_certificate(uuid, uuid, uuid, uuid);

-- One course has many parts, so one learner can hold many certificates for it: one for each result.
drop index if exists public.certificates_learner_course_offering_unique;
drop index if exists public.certificates_legacy_learner_course_unique;
create unique index certificates_legacy_learner_course_unique
  on public.certificates (portal_user_id, course_id) where progress_report_id is null and completion_status <> 'revoked';
create unique index if not exists certificates_one_for_a_result
  on public.certificates (progress_report_id) where progress_report_id is not null and completion_status <> 'revoked';

create or replace function public.guard_verified_certificate_context() returns trigger
language plpgsql set search_path to 'public' as $$
declare r public.student_progress_reports%rowtype;
begin
  -- Certificates given before this rule have no result behind them and stay as they are.
  if tg_op = 'UPDATE' and old.progress_report_id is null and new.progress_report_id is null then return new; end if;
  select * into r from public.student_progress_reports where id = new.progress_report_id;
  if r.id is null or r.student_id is distinct from new.portal_user_id or r.course_id is distinct from new.course_id
    or r.is_published is not true then
    raise exception 'A certificate needs a published result for the same learner and course.';
  end if;
  return new;
end $$;

create or replace function public.approve_certificates(p_reports uuid[], p_actor uuid)
returns table (report_id uuid, certificate_id uuid, problem text)
language plpgsql security definer set search_path to 'public' as $$
declare
  r record; made uuid; part int; work text; pass numeric; special boolean; finished date;
begin
  if not exists (select 1 from portal_users u where u.id = p_actor and u.role = 'admin' and u.is_active and not coalesce(u.is_deleted, false)) then
    raise exception 'Only the office approves certificates.';
  end if;
  for r in
    select p.*, t.end_date, t.term_label, t.academic_year, o.settings as offer, o.enrollment_type as kind, o.starts_on, o.ends_on, o.awards_certificate, s.name as school,
      u.id as learner, coalesce(u.is_deleted, false) as gone
    from student_progress_reports p
    left join academic_terms t on t.id = p.term_id
    left join academic_offerings o on o.id = p.academic_offering_id
    left join schools s on s.id = p.school_id
    left join portal_users u on u.id = p.student_id
    where p.id = any (p_reports) order by p.id for update of p
  loop
    report_id := r.id; certificate_id := null; problem := null;
    pass := coalesce(nullif(r.offer ->> 'certificate_pass_score', '')::numeric, 50);
    special := coalesce(r.kind in ('special', 'in_person'), false);
    finished := case when special then coalesce(r.ends_on, r.end_date) else r.end_date end;
    select c.id into made from certificates c where c.progress_report_id = r.id and c.completion_status <> 'revoked';
    if made is not null then certificate_id := made; return next; continue; end if;
    if r.learner is null or r.gone then problem := 'This learner has no account now.';
    elsif r.is_published is not true then problem := 'The result is not published.';
    elsif r.course_id is null then problem := 'The result names no course.';
    elsif special and r.awards_certificate is false then problem := 'This programme gives no certificate.';
    elsif finished is null or finished > current_date then problem := case when special then 'The programme has not ended.' else 'The term has not ended.' end;
    elsif r.overall_score is null or r.overall_score < pass then problem := 'The score is below ' || pass || '.';
    end if;
    if problem is not null then return next; continue; end if;

    part := null; work := null;
    select (l.plan_data ->> 'course_part')::int into part from lesson_plans l
      where l.class_id = r.class_id and l.course_id = r.course_id and l.term_id = r.term_id and l.plan_data ->> 'course_part' ~ '^\d{1,2}$'
      order by l.updated_at desc limit 1;
    -- The best project the teacher marked is the proof we print. No marked project, no line.
    select a.title into work from assignment_submissions b join assignments a on a.id = b.assignment_id
      where b.portal_user_id = r.student_id and a.assignment_type = 'project' and a.course_id = r.course_id and a.term_id = r.term_id
        and b.grade is not null and b.grade >= coalesce(nullif(a.max_points, 0), 100) * 0.5
      order by b.grade::numeric / coalesce(nullif(a.max_points, 0), 100) desc limit 1;

    insert into certificates (portal_user_id, course_id, certificate_number, verification_code, issued_date, academic_offering_id,
      offering_period_id, progress_report_id, completion_status, eligibility_snapshot, metadata)
    values (r.student_id, r.course_id, 'RC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), current_date, r.academic_offering_id, r.offering_period_id, r.id, 'issued',
      jsonb_strip_nulls(jsonb_build_object('overall_score', r.overall_score, 'pass_mark', pass, 'course_part', part, 'term', r.term_label,
        'session', r.academic_year, 'class_name', r.section_class, 'grade', nullif(btrim(r.student_grade), ''), 'school', coalesce(r.school, r.school_name), 'project', work,
        'special', case when special then true end, 'starts', case when special then r.starts_on end, 'ends', case when special then finished end)),
      jsonb_build_object('is_published', true, 'status', 'issued', 'issued_by', p_actor, 'school_id', r.school_id))
    returning id into certificate_id;
    return next;
  end loop;
end $$;
revoke all on function public.approve_certificates(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.approve_certificates(uuid[], uuid) to service_role;

-- The five given in July named no school, so their school could not see them.
update public.certificates c set metadata = coalesce(c.metadata, '{}'::jsonb) || jsonb_build_object('school_id', u.school_id)
from public.portal_users u where u.id = c.portal_user_id and u.school_id is not null and c.metadata ->> 'school_id' is null;

-- The switch "Make certificates by itself" is gone: a person approves each class.
delete from public.app_settings where key = 'lms_auto_certificates';
