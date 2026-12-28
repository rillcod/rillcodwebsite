-- Results saved under the wrong term are put where they belong, published ones too.
-- A published result is locked, so it is taken back, moved and published again in one step.
-- Its marks, its words and the day it was published stay the same, and no family is told again.
-- A learner who already has a result for that course in that term is left alone and named.
create or replace function public.move_results_to_term(p_ids uuid[], p_term uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_term record; v_ids uuid[]; v_clash jsonb; v_moved integer;
begin
  select id, term_label, academic_year into v_term from academic_terms where id = p_term;
  if not found then raise exception 'That term is not in the calendar.'; end if;

  create temp table moving on commit drop as
    select r.id, r.student_id, r.is_published, r.published_at, coalesce(r.student_name, u.full_name, 'A learner') as who,
      exists (select 1 from student_progress_reports o where o.student_id = r.student_id and o.term_id = p_term and o.id <> r.id
        and (lower(btrim(coalesce(o.course_name, ''))) = lower(btrim(coalesce(r.course_name, ''))) or o.course_id = r.course_id)) as clash
    from student_progress_reports r left join portal_users u on u.id = r.student_id
    where r.id = any(p_ids) and r.term_id is distinct from p_term;
  select coalesce(jsonb_agg(who order by who) filter (where clash), '[]'::jsonb), array_agg(id) filter (where not clash)
    into v_clash, v_ids from moving;

  update student_progress_reports set is_published = false where id = any(v_ids) and is_published;
  update student_progress_reports set report_term = v_term.term_label, report_period = v_term.academic_year, term_id = p_term
   where id = any(v_ids);
  get diagnostics v_moved = row_count;
  update student_progress_reports r set is_published = true, published_at = m.published_at
    from moving m where m.id = r.id and m.is_published and not m.clash;
  delete from notifications n using moving m
   where m.is_published and not m.clash and n.title = 'Report Card Published' and n.created_at = now()
     and n.action_url = '/dashboard/parent-results?student=' || m.student_id::text;
  drop table moving;
  return jsonb_build_object('moved', v_moved, 'clash', v_clash);
end $$;
revoke all on function public.move_results_to_term(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.move_results_to_term(uuid[], uuid) to service_role;
