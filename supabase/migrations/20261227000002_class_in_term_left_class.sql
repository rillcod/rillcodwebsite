-- A learner who changed class in a term is on two of its class lists, one marked as
-- left. The result belongs to the class they stayed in.
create or replace function public.class_in_term(p_student uuid, p_term uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_class uuid;
begin
  if p_student is null or p_term is null then return null; end if;
  with was_in as (
    select distinct r.class_id, r.status <> 'withdrawn' as stayed
    from public.class_term_rosters r join public.classes c on c.id = r.class_id
    where r.student_id = p_student and r.term_id = p_term
  )
  select coalesce(
    (select (array_agg(distinct class_id))[1] from was_in where stayed having count(distinct class_id) = 1),
    (select (array_agg(distinct class_id))[1] from was_in having count(distinct class_id) = 1)
  ) into v_class;
  if v_class is null and not public.academic_term_finished(p_term) then
    select u.class_id into v_class from public.portal_users u join public.classes c on c.id = u.class_id where u.id = p_student;
  end if;
  return v_class;
end;
$$;

-- "Qunicy" was typed for "Quincy": same school, same class, same nine learners.
select set_config('app.register_correction', 'on', true);
update public.class_term_rosters x set class_id = c.id
from public.classes c, public.portal_users u
where x.class_id is null and x.class_name = 'Qunicy · Young Innov · Basic 1-3'
  and c.name = 'Quincy · Young Innov · Basic 1-3' and c.school_id = x.school_id
  and u.id = x.student_id and u.class_id = c.id;
select set_config('app.register_correction', '', true);

update public.student_progress_reports r set term_id = term_id
where r.class_id is null and public.class_in_term(r.student_id, r.term_id) is not null;
