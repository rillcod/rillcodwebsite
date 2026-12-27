-- One learner, one home class (portal_users.class_id), and beside it any special programme or online
-- class they also attend: an active line in the class register. Joining never replaces the home class.

-- The one answer to "which classes is this learner in". Not callable from outside the database, so
-- nobody can use it to find out where a named child learns.
--   Home counts until the register's latest line for that class says they left.
--   A finished programme (completed) stays readable for the learner whose home it was.
create or replace function public.learner_class_ids(p_learner uuid)
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select u.class_id from portal_users u
  where u.id = p_learner and u.role = 'student' and u.class_id is not null
    and u.is_active is not false and u.is_deleted is not true
    and coalesce((
      select r.status from class_term_rosters r
      where r.student_id = u.id and r.class_id = u.class_id
      order by r.updated_at desc nulls last limit 1
    ), 'active') not in ('withdrawn', 'removed', 'ended')
  union
  select r.class_id from class_term_rosters r
  join portal_users u on u.id = r.student_id and u.role = 'student' and u.is_active is not false and u.is_deleted is not true
  join classes c on c.id = r.class_id and c.status = 'active'
  join academic_offerings o on o.id = c.academic_offering_id and o.enrollment_type in ('special', 'online')
  where r.student_id = p_learner and r.status = 'active';
$$;

-- The signed-in learner's own classes. This is the one the reading rules use.
create or replace function public.my_class_ids()
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select learner_class_ids(auth.uid());
$$;

-- What a learner's or parent's screens need to know about a class plan, and nothing a teacher wrote
-- in it. They could not read lesson_plans at all, so every lesson said "not shared with your class yet".
create or replace function public.class_plans_for_learner(p_class uuid)
returns table (id uuid, class_id uuid, course_id uuid, term_id uuid, offering_period_id uuid, curriculum_release_id uuid, status text, term_start date, courses jsonb)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.class_id, p.course_id, p.term_id, p.offering_period_id, p.curriculum_release_id, p.status::text, p.term_start::date,
    case when c.id is null then null else jsonb_build_object('id', c.id, 'title', c.title, 'program_id', c.program_id,
      'programs', (select jsonb_build_object('name', g.name) from programs g where g.id = c.program_id)) end
  from lesson_plans p left join courses c on c.id = p.course_id
  where p.class_id = p_class and p.status::text not in ('draft', 'archived')
    and (p_class in (select my_class_ids())
      or exists (select 1 from get_parent_child_user_ids() as child(id) where p_class in (select learner_class_ids(child.id))));
$$;

revoke all on function public.learner_class_ids(uuid) from public, anon, authenticated;
grant execute on function public.learner_class_ids(uuid) to service_role;
revoke all on function public.my_class_ids() from public;
grant execute on function public.my_class_ids() to anon, authenticated, service_role;
revoke all on function public.class_plans_for_learner(uuid) from public, anon;
grant execute on function public.class_plans_for_learner(uuid) to authenticated, service_role;

create index if not exists idx_class_term_rosters_learner_class on public.class_term_rosters (student_id, class_id, updated_at desc);

CREATE OR REPLACE FUNCTION public.can_read_released_lesson(p_lesson_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.lessons l
    WHERE l.id = p_lesson_id
      AND l.status = 'active'
      AND (
        -- Only classless, school-independent catalogue lessons are anonymous.
        (auth.uid() IS NULL AND l.school_id IS NULL AND l.class_id IS NULL)
        OR EXISTS (
          SELECT 1
          FROM public.portal_users viewer
          WHERE viewer.id = auth.uid()
            AND (
              (
                viewer.role = 'student'
                AND (
                  -- A classroom package belongs to that exact class.
                  (l.class_id IS NOT NULL AND l.class_id IN (SELECT public.learner_class_ids(viewer.id)))
                  OR (
                    -- Classless content follows the learner's active programme.
                    l.class_id IS NULL
                    AND (l.school_id IS NULL OR viewer.school_id = l.school_id)
                    AND EXISTS (
                      SELECT 1
                      FROM public.enrollments e
                      JOIN public.courses c ON c.program_id = e.program_id
                      WHERE e.user_id = viewer.id
                        AND e.status IN ('active', 'enrolled', 'approved')
                        AND c.id = l.course_id
                        AND (c.school_id IS NULL OR viewer.school_id = c.school_id)
                    )
                  )
                )
              )
              OR (
                -- Parents inherit only a linked child's legitimate access.
                viewer.role = 'parent'
                AND EXISTS (
                  SELECT 1
                  FROM public.portal_users child
                  WHERE child.id IN (SELECT public.get_parent_child_user_ids())
                    AND child.role = 'student'
                    AND (
                      (l.class_id IS NOT NULL AND l.class_id IN (SELECT public.learner_class_ids(child.id)))
                      OR (
                        l.class_id IS NULL
                        AND (l.school_id IS NULL OR child.school_id = l.school_id)
                        AND EXISTS (
                          SELECT 1
                          FROM public.enrollments e
                          JOIN public.courses c ON c.program_id = e.program_id
                          WHERE e.user_id = child.id
                            AND e.status IN ('active', 'enrolled', 'approved')
                            AND c.id = l.course_id
                            AND (c.school_id IS NULL OR child.school_id = c.school_id)
                        )
                      )
                    )
                )
              )
            )
        )
      )
  );
$function$;

alter policy assignments_select_student_scoped on public.assignments using (((EXISTS ( SELECT 1
   FROM (enrollments e
     JOIN portal_users pu ON ((pu.id = e.user_id)))
  WHERE ((e.user_id = auth.uid()) AND (e.status = 'active'::text) AND ((e.program_id = assignments.program_id) OR (EXISTS ( SELECT 1
           FROM courses c
          WHERE ((c.id = assignments.course_id) AND (c.program_id = e.program_id) AND ((c.school_id IS NULL) OR (pu.school_id = c.school_id)))))) AND ((assignments.school_id IS NULL) OR (pu.school_id = assignments.school_id)) AND ((assignments.class_id IS NULL) OR (pu.class_id = assignments.class_id))))) OR ((class_id IS NOT NULL) AND assignments.class_id in (select public.my_class_ids())) OR ((program_id IS NULL) AND (course_id IS NULL) AND ((metadata ->> 'visibility'::text) = 'all'::text))));

alter policy "select flashcard decks" on public.flashcard_decks using ((EXISTS ( SELECT 1
   FROM portal_users pu
  WHERE ((pu.id = auth.uid()) AND ((pu.role = 'admin'::text) OR ((pu.role = ANY (ARRAY['teacher'::text, 'school'::text, 'student'::text])) AND ((flashcard_decks.school_id IS NULL) OR (pu.school_id = flashcard_decks.school_id)))))))
  or flashcard_decks.class_id in (select public.my_class_ids()));
