-- A family fills a learner's details once. A later answer that is different waits here for the
-- office, whichever way it came in: the family page, the learner, the class or a form.
create table if not exists public.learner_change_requests (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.portal_users(id) on delete cascade,
  field text not null check (field in ('full_name', 'gender', 'date_of_birth')),
  old_value text,
  new_value text not null,
  asked_by uuid references public.portal_users(id) on delete set null,
  asked_by_name text,
  source text not null,
  status text not null default 'waiting' check (status in ('waiting', 'yes', 'no')),
  decided_by uuid references public.portal_users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
-- The same change is asked once, however many forms repeat it.
create unique index if not exists learner_change_requests_once on public.learner_change_requests (learner_id, field, new_value);
create index if not exists learner_change_requests_waiting on public.learner_change_requests (created_at) where status = 'waiting';
create index if not exists learner_change_requests_asked_by on public.learner_change_requests (asked_by);
create index if not exists learner_change_requests_decided_by on public.learner_change_requests (decided_by);
-- Read and written by the server only.
alter table public.learner_change_requests enable row level security;
revoke all on public.learner_change_requests from anon, authenticated;
grant all on public.learner_change_requests to service_role;
