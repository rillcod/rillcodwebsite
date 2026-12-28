-- Parents saved on a staff phone.
--
-- A school's short name, used in contact names such as "REG B4-6 Ada Obi". Kept, so it never changes by itself.
alter table public.schools add column if not exists short_code text;

-- What each person last saved to their own phone, so only new and changed parents are offered next time.
create table if not exists public.phone_contact_saves (
  owner_id uuid not null references public.portal_users(id) on delete cascade,
  phone text not null,
  name text not null,
  class_ids uuid[] not null default '{}',
  saved_at timestamptz not null default now(),
  primary key (owner_id, phone)
);
-- Numbers staff found are not on WhatsApp. One answer for everyone, and it can be taken back.
create table if not exists public.numbers_not_on_whatsapp (
  phone text primary key,
  said_by uuid references public.portal_users(id) on delete set null,
  said_at timestamptz not null default now()
);
alter table public.phone_contact_saves enable row level security;
alter table public.numbers_not_on_whatsapp enable row level security;
revoke all on public.phone_contact_saves, public.numbers_not_on_whatsapp from anon, authenticated;
grant all on public.phone_contact_saves, public.numbers_not_on_whatsapp to service_role;
-- Who is in the WhatsApp group of a place, as said by staff. A place is one class or one whole school.
create table if not exists public.whatsapp_group_people (
  place_id uuid not null,
  phone text not null,
  put_by uuid references public.portal_users(id) on delete set null,
  put_at timestamptz not null default now(),
  primary key (place_id, phone)
);
-- The short link of a place: rillcod.com/join/REG. Once given out it never changes.
create table if not exists public.join_links (
  code text primary key,
  class_id uuid unique references public.classes(id) on delete cascade,
  school_id uuid unique references public.schools(id) on delete cascade,
  created_by uuid references public.portal_users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(class_id, school_id) = 1)
);
-- What a parent typed on that link. It proves nothing until staff say yes, because a parent number can open results.
create table if not exists public.join_answers (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.join_links(code) on delete cascade on update cascade,
  child_name text not null,
  parent_name text not null,
  phone text not null,
  learner_id uuid references public.portal_users(id) on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'yes', 'no')),
  tapped_at timestamptz,
  decided_by uuid references public.portal_users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists join_answers_waiting_idx on public.join_answers (code, status);
alter table public.whatsapp_group_people enable row level security;
alter table public.join_links enable row level security;
alter table public.join_answers enable row level security;
revoke all on public.whatsapp_group_people, public.join_links, public.join_answers from anon, authenticated;
grant all on public.whatsapp_group_people, public.join_links, public.join_answers to service_role;
