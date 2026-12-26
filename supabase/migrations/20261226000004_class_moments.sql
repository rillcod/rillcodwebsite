-- The showcase also keeps photos and videos of a class at work, posted by the teacher.
-- Such a post belongs to a class. It may show one learner, or the whole class.
alter table public.showcase_items alter column student_id drop not null;
alter table public.showcase_items add column if not exists class_id uuid references public.classes(id) on delete set null;
create index if not exists showcase_items_class_id_idx on public.showcase_items (class_id);

-- Any staff account of any school could read and change every entry directly.
-- The app goes through the server, which checks whose class it is.
drop policy if exists "Staff manages showcase" on public.showcase_items;
