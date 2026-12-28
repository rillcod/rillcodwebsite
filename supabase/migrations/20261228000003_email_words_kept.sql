-- The words of an email, kept for 60 days, so one that did not arrive can be sent again exactly as it was.
-- Emails with a password, a code or a private link are never kept. Only the server reads this.
create table if not exists public.email_copies (
  delivery_id uuid primary key references public.communication_delivery_log(id) on delete cascade,
  html text not null,
  created_at timestamptz not null default now()
);
create index if not exists email_copies_created_at_idx on public.email_copies (created_at);
alter table public.email_copies enable row level security;
revoke all on public.email_copies from anon, authenticated;
grant all on public.email_copies to service_role;
