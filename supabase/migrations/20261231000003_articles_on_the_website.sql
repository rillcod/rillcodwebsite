-- An article is a newsletter the office also put on the public website.
--
-- `web_slug` is its address (/articles/<web_slug>) and stays the same for good, so links already
-- shared keep working. `web_at` is when it went on; empty means the public cannot open it.
alter table public.newsletters add column if not exists web_slug text;
alter table public.newsletters add column if not exists web_at timestamptz;
alter table public.newsletters drop constraint if exists newsletters_web_slug_check;
alter table public.newsletters add constraint newsletters_web_slug_check
  check (web_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and (web_at is null or web_slug is not null));
create unique index if not exists newsletters_web_slug_key on public.newsletters (web_slug);
create index if not exists newsletters_web_at_idx on public.newsletters (web_at desc) where web_at is not null;
