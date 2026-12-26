-- What a learner asked AI to write in the Playground, and what they said about the code.
--
-- A teacher reads this to see who understands their work. The code is kept so the questions can be
-- checked, and so the learner has to change something by hand before AI helps again.
create table if not exists public.ai_builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.portal_users(id) on delete cascade,
  language text not null check (language in ('html', 'python', 'javascript', 'robotics')),
  ask text not null,
  code text not null,
  words text,
  checked text,
  understood_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ai_builds_user_idx on public.ai_builds (user_id, created_at desc);
create index if not exists ai_builds_created_idx on public.ai_builds (created_at);

-- Read and written only through /api/lab/ai, which checks who is asking.
alter table public.ai_builds enable row level security;
revoke all on table public.ai_builds from anon, authenticated;
grant all on table public.ai_builds to service_role;
