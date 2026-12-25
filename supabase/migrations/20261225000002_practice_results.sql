-- Home practice, one row for each learner, class plan and week.
--
-- It comes from the tapping game a learner opens from a link, or from a teacher
-- who saw the work in an exercise book. Only practice that was done is kept:
-- a home with no phone must never cost a learner marks.
create table if not exists public.practice_results (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.portal_users(id) on delete cascade,
  lesson_plan_id uuid not null references public.lesson_plans(id) on delete cascade,
  week_number integer not null check (week_number between 1 and 53),
  stars smallint not null check (stars between 0 and 5),
  tries integer not null default 1 check (tries >= 1),
  source text not null default 'online' check (source in ('online', 'book')),
  recorded_by uuid references public.portal_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_results_once unique (student_id, lesson_plan_id, week_number)
);
create index if not exists practice_results_plan_idx on public.practice_results (lesson_plan_id, week_number);
create index if not exists practice_results_recorded_by_idx on public.practice_results (recorded_by);

-- Read and written only through /api/practice, which checks the link or the teacher.
alter table public.practice_results enable row level security;
revoke all on table public.practice_results from anon, authenticated;
grant all on table public.practice_results to service_role;
