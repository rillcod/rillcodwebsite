-- A special programme that has ended is closed in one step, and can be opened again.
-- Everything it changes is written down on the offering, so opening again puts back exactly those rows.
-- Learners keep their accounts, lessons, marks, results, certificates and any balance they owe.

create or replace function public.finish_special_programme(p_page uuid, p_actor uuid, p_check boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_offering academic_offerings%rowtype;
  v_classes uuid[];
  v_learners uuid[];
  v_rosters jsonb;
  v_enrolments uuid[];
  v_no_result int;
  v_featured boolean;
begin
  select o.* into v_offering from academic_offerings o where o.special_program_page_id = p_page for update;
  if not found then raise exception 'This programme has no classes linked to it yet.'; end if;
  if v_offering.status in ('completed', 'archived') then raise exception 'This programme is already finished.'; end if;
  if v_offering.ends_on is null then raise exception 'Give this programme an end date first.'; end if;
  if v_offering.ends_on >= (now() at time zone 'Africa/Lagos')::date then
    raise exception 'This programme is still running. It ends on %.', to_char(v_offering.ends_on, 'FMDD FMMonth YYYY');
  end if;

  select coalesce(array_agg(id), '{}') into v_classes from classes
    where academic_offering_id = v_offering.id and coalesce(status, 'active') not in ('completed', 'cancelled');
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'was', status, 'ended', ended_at)), '[]'), coalesce(array_agg(distinct student_id), '{}')
    into v_rosters, v_learners
    from class_term_rosters where class_id = any(v_classes) and status in ('active', 'paused');
  select coalesce(array_agg(distinct x), '{}') into v_learners from (
    select unnest(v_learners) x
    union select id from portal_users u where u.class_id = any(v_classes) and u.role = 'student' and u.is_deleted is not true
      and not exists (select 1 from class_term_rosters r where r.student_id = u.id and r.class_id = u.class_id and r.status = 'withdrawn')
  ) l;
  -- Somebody learning the same course in another class is still learning it.
  select coalesce(array_agg(e.id), '{}') into v_enrolments from enrollments e
    where e.program_id = v_offering.programme_id and e.user_id = any(v_learners) and e.status = 'active'
      and not exists (
        select 1 from class_term_rosters r join classes c on c.id = r.class_id
        where r.student_id = e.user_id and r.status = 'active' and not (c.id = any(v_classes))
          and c.program_id = e.program_id and coalesce(c.status, 'active') not in ('completed', 'cancelled'));
  select count(*) into v_no_result from unnest(v_learners) l
    where not exists (select 1 from student_progress_reports p where p.student_id = l and p.is_published
      and (p.class_id = any(v_classes) or p.created_at::date >= v_offering.starts_on));

  if p_check then
    return jsonb_build_object('classes', cardinality(v_classes), 'learners', cardinality(v_learners), 'without_result', v_no_result);
  end if;

  select is_featured into v_featured from special_program_pages where id = p_page;
  update class_term_rosters set status = 'completed', ended_at = coalesce(ended_at, now()), updated_by = p_actor
    where id in (select (r->>'id')::uuid from jsonb_array_elements(v_rosters) r);
  update enrollments set status = 'completed' where id = any(v_enrolments);
  update classes set status = 'completed' where id = any(v_classes);
  update special_program_pages set is_featured = false, updated_at = now() where id = p_page and is_featured;
  update academic_offering_periods set status = 'completed', updated_at = now() where offering_id = v_offering.id and status in ('planned', 'active');
  update academic_offerings set status = 'completed', updated_at = now(),
    settings = coalesce(settings, '{}') || jsonb_build_object('finished', jsonb_build_object(
      'at', now(), 'by', p_actor, 'classes', to_jsonb(v_classes), 'rosters', v_rosters, 'enrolments', to_jsonb(v_enrolments), 'featured', coalesce(v_featured, false)))
    where id = v_offering.id;
  return jsonb_build_object('classes', cardinality(v_classes), 'learners', cardinality(v_learners), 'without_result', v_no_result);
end $$;

create or replace function public.reopen_special_programme(p_page uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_offering academic_offerings%rowtype;
  v_done jsonb;
begin
  select o.* into v_offering from academic_offerings o where o.special_program_page_id = p_page for update;
  v_done := v_offering.settings->'finished';
  if v_offering.status is distinct from 'completed' or v_done is null then raise exception 'This programme is not finished, so there is nothing to open again.'; end if;
  update academic_offerings set status = 'active', updated_at = now(), settings = settings - 'finished' where id = v_offering.id;
  update academic_offering_periods set status = 'active', updated_at = now() where offering_id = v_offering.id and status = 'completed';
  update classes set status = 'active' where status = 'completed' and id in (select (x #>> '{}')::uuid from jsonb_array_elements(v_done->'classes') x);
  -- Only rows still as finishing left them. Anything a person changed since then stays.
  update class_term_rosters r set status = d->>'was', ended_at = (d->>'ended')::timestamptz, updated_by = p_actor
    from jsonb_array_elements(v_done->'rosters') d where r.id = (d->>'id')::uuid and r.status = 'completed';
  update enrollments set status = 'active' where status = 'completed' and id in (select (x #>> '{}')::uuid from jsonb_array_elements(v_done->'enrolments') x);
  return jsonb_build_object('classes', jsonb_array_length(v_done->'classes'), 'learners', jsonb_array_length(v_done->'rosters'));
end $$;

revoke all on function public.finish_special_programme(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.reopen_special_programme(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finish_special_programme(uuid, uuid, boolean) to service_role;
grant execute on function public.reopen_special_programme(uuid, uuid) to service_role;
