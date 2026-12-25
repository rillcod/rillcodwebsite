-- Which learners did not finish the task in a lesson.
--
-- It belongs on the register: one mark per learner per lesson, kept with the
-- lesson it happened in. Two lessons in a row, missed or unfinished, is what
-- the register page calls "behind".
alter table public.attendance add column if not exists needs_help boolean not null default false;
comment on column public.attendance.needs_help is
  'The learner was in the lesson but did not finish the task. Set by the teacher after the register.';
