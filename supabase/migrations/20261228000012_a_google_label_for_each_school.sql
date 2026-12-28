-- One Google label for each school, beside the one for all parents.
-- labels: which Google label belongs to which school. schools: whose labels a parent is under now.
alter table public.google_contact_links add column if not exists labels jsonb not null default '{}'::jsonb;
alter table public.google_contact_people add column if not exists schools text[] not null default '{}';
