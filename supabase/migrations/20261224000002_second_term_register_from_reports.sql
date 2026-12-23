-- Second Term 2025/2026 ended before class registers were kept. Its reports name the
-- class; where that is exactly one class of the same school, the learner goes on the
-- register. Anything less than an exact match is left for a person to decide.
select set_config('app.register_correction', 'on', false);

with term as (
  select * from public.academic_terms where term_label = 'Second Term' and academic_year = '2025/2026'
), labelled as (
  select distinct on (p.student_id) p.student_id, p.school_id, p.section_class
    from public.student_progress_reports p join term on term.id = p.term_id
    join public.portal_users u on u.id = p.student_id and u.role = 'student'
   where not exists (select 1 from public.class_term_rosters r where r.term_id = term.id and r.student_id = p.student_id)
   order by p.student_id, p.is_published desc, p.updated_at desc
), matched as (
  -- Two classes can differ only by a space; the one spelt exactly as on the report wins.
  select l.student_id, (array_agg(c.id order by (c.name = l.section_class) desc))[1] as class_id
    from labelled l join public.classes c on c.school_id = l.school_id
     and regexp_replace(regexp_replace(lower(btrim(c.name)), '\s*-\s*', '-', 'g'), '\s+', ' ', 'g')
       = regexp_replace(regexp_replace(lower(btrim(l.section_class)), '\s*-\s*', '-', 'g'), '\s+', ' ', 'g')
   group by l.student_id having count(*) = 1 or count(*) filter (where c.name = l.section_class) = 1
)
insert into public.class_term_rosters
  (class_id, student_id, term_id, school_id, program_id, status, started_at, ended_at, updated_at, notes)
select c.id, m.student_id, term.id, c.school_id, c.program_id, 'completed',
       term.start_date::timestamptz, term.end_date::timestamptz, term.end_date::timestamptz, 'Filled in from the learner''s Second Term report'
  from matched m join public.classes c on c.id = m.class_id cross join term
on conflict do nothing;

select set_config('app.register_correction', '', false);
