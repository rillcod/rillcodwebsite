-- Messages staff wrote and want to use again. They were kept on one phone only. The office may share one with all teachers.
create table if not exists public.staff_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.portal_users(id) on delete cascade,
  title text not null,
  body text not null,
  for_all boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists staff_messages_owner_idx on public.staff_messages (owner_id);
alter table public.staff_messages enable row level security;
revoke all on public.staff_messages from anon, authenticated;
grant all on public.staff_messages to service_role;
