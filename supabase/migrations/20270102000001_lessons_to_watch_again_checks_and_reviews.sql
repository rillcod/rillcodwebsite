-- 1. A lesson is recorded by the teacher's own browser: their screen and their voice, never a child.
--    It is sent in parts while the class runs, so an open upload has an id until it is closed.
alter table public.session_recordings add column if not exists upload_id text;
-- The day it is removed. Empty means it stays, as the two made before this rule do.
alter table public.session_recordings add column if not exists keep_until date;
-- When the learners who missed the class were told, so nobody is told twice.
alter table public.session_recordings add column if not exists absent_told_at timestamptz;
create index if not exists session_recordings_keep_until_idx on public.session_recordings (keep_until) where keep_until is not null;

-- 2. What the office has really checked about a teacher, and on which day. A family is only ever told
--    about a check that has a row here. The note stays inside the office.
create table if not exists public.teacher_checks (
  teacher_id uuid not null references public.portal_users(id) on delete cascade,
  kind text not null check (kind in ('identity', 'references', 'child_rules', 'trained')),
  done_on date not null,
  note text check (char_length(note) <= 500),
  checked_by uuid references public.portal_users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (teacher_id, kind)
);
create index if not exists teacher_checks_checked_by_idx on public.teacher_checks (checked_by);
alter table public.teacher_checks enable row level security;
revoke all on table public.teacher_checks from anon, authenticated;
grant all on table public.teacher_checks to service_role;

-- 3. A parent's own words reach the website only when that parent agreed and the office then said yes.
--    The words are kept apart from `feedback`, because people can write into `feedback` directly.
alter table public.feedback add column if not exists share_ok boolean not null default false;
create table if not exists public.shown_reviews (
  feedback_id uuid primary key references public.feedback(id) on delete cascade,
  -- A parent's first name. For a learner only their class level, such as "JSS 2": a child is never named in public.
  first_name text not null check (char_length(first_name) between 1 and 40),
  said_by text not null default 'parent' check (said_by in ('parent', 'learner')),
  rating smallint check (rating between 1 and 5),
  words text not null check (char_length(words) between 1 and 600),
  written_on date not null,
  shown_by uuid references public.portal_users(id) on delete set null,
  shown_at timestamptz not null default now()
);
create index if not exists shown_reviews_shown_by_idx on public.shown_reviews (shown_by);
alter table public.shown_reviews enable row level security;
revoke all on table public.shown_reviews from anon, authenticated;
grant all on table public.shown_reviews to service_role;
