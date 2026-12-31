-- A link to a child's work exists only when that child's parent asked for it.
--
-- One row is one child. It says which parent agreed and when, and until what day the link opens.
-- The old link on portal_users could be made by the child alone, so it is no longer read.
create table if not exists public.portfolio_shares (
  student_id uuid primary key references public.portal_users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  agreed_by uuid not null references public.portal_users(id) on delete cascade,
  agreed_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists portfolio_shares_agreed_by_idx on public.portfolio_shares (agreed_by);

-- Read and written only through /api/portfolio/share and the shared page, which check who is asking.
alter table public.portfolio_shares enable row level security;
revoke all on table public.portfolio_shares from anon, authenticated;
grant all on table public.portfolio_shares to service_role;
