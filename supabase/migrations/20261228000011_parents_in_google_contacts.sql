-- Parents kept in the Google Contacts of the office. One Google account is joined once.
-- The key Google gives is kept locked with the server's own secret, never as plain text.
create table if not exists public.google_contact_links (
  owner_id uuid primary key references public.portal_users(id) on delete cascade,
  email text,
  locked_key text not null,
  busy_until timestamptz,
  checked_at timestamptz,
  last_result jsonb,
  problem text,
  connected_at timestamptz not null default now()
);
-- Which Google contact we made for which number, and the name we gave it, so a name changed by hand is left alone.
create table if not exists public.google_contact_people (
  owner_id uuid not null references public.google_contact_links(owner_id) on delete cascade,
  phone text not null,
  resource_name text not null,
  name text not null,
  labelled boolean not null default false,
  made_at timestamptz not null default now(),
  primary key (owner_id, phone)
);
alter table public.google_contact_links enable row level security;
alter table public.google_contact_people enable row level security;
revoke all on public.google_contact_links, public.google_contact_people from anon, authenticated;
grant all on public.google_contact_links, public.google_contact_people to service_role;
