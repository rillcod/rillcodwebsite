-- Thirteen results of last session belong to three classes that were removed when
-- classes were joined together. The classes come back as finished ones, so each
-- result can be followed to its class, its teacher and its term.
insert into public.classes (name, school_id, teacher_id, program_id, status, term_id, current_students, description)
select distinct on (r.school_id, r.section_class)
  r.section_class, r.school_id,
  -- An owner has to be a teacher of the school today; the result keeps its own teacher.
  (select c.teacher_id from public.classes c join public.teacher_schools ts on ts.school_id = c.school_id and ts.teacher_id = c.teacher_id
    where c.school_id = r.school_id and c.status = 'active' order by (c.teacher_id = r.teacher_id) desc, c.created_at limit 1),
  (select c.program_id from public.classes c where c.school_id = r.school_id and c.tier = 'Young Innovators' and c.program_id is not null order by c.created_at limit 1),
  'completed', r.term_id, 0, 'Finished class, kept for its results'
from public.student_progress_reports r
where r.class_id is null
  and r.section_class in ('Key to Success · Young Innov · Basic 4-6', 'Key to Success · Young Innov · Basic 1-3', 'Abundant Grace · Young Innov · Basic 1-6')
  and not exists (select 1 from public.classes c where c.school_id = r.school_id and c.name = r.section_class)
order by r.school_id, r.section_class;

select set_config('app.register_correction', 'on', true);
update public.class_term_rosters x set class_id = c.id
from public.classes c
where x.class_id is null and x.term_id = c.term_id and x.school_id = c.school_id and x.class_name = c.name
  and c.description = 'Finished class, kept for its results';
select set_config('app.register_correction', '', true);

update public.student_progress_reports r set term_id = term_id
where r.class_id is null and public.class_in_term(r.student_id, r.term_id) is not null;
