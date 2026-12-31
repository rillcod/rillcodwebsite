-- A teacher opens a short live talk for the project teams of one class.
--
-- It is a live session like any other, so it shows with the other live classes. It belongs to one
-- class, and it is open only while a teacher is looking, so children never talk alone.
alter table public.live_sessions add column if not exists class_id uuid references public.classes(id) on delete cascade;
alter table public.live_sessions add column if not exists host_seen_at timestamptz;
alter table public.live_sessions drop constraint if exists live_sessions_platform_check;
alter table public.live_sessions add constraint live_sessions_platform_check
  check (platform = any (array['zoom', 'google_meet', 'teams', 'discord', 'other', 'team_talk']));
-- One planned or open talk for a class at a time, however many times the button is tapped.
create unique index if not exists live_sessions_one_team_talk on public.live_sessions (class_id)
  where platform = 'team_talk' and status in ('scheduled', 'live');
create index if not exists live_sessions_class_idx on public.live_sessions (class_id);

-- What a team, its teacher or the helper wrote. `shown_at` moves when a teacher takes words away, so
-- an open page learns of it. `turn` lets only one phone ask the helper for each question.
create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_sessions(id) on delete cascade,
  group_id uuid not null references public.project_groups(id) on delete cascade,
  student_id uuid references public.portal_users(id) on delete set null,
  kind text not null check (kind in ('learner', 'teacher', 'helper')),
  words text not null,
  turn integer,
  shown_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists team_messages_one_helper_turn on public.team_messages (session_id, group_id, turn) where kind = 'helper';
create index if not exists team_messages_read_idx on public.team_messages (session_id, group_id, shown_at);
create index if not exists team_messages_group_idx on public.team_messages (group_id);
create index if not exists team_messages_student_idx on public.team_messages (student_id);

-- Read and written only through the team page and the class page, which check who is asking.
alter table public.team_messages enable row level security;
revoke all on table public.team_messages from anon, authenticated;
grant all on table public.team_messages to service_role;
