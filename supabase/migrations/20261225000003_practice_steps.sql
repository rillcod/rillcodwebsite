-- The step a learner reached in a week's practice: 1 reads it, 2 finds it, 3 writes it with help.
-- 0 means not yet reading it. Empty for exercise-book work, which the game did not see.
alter table public.practice_results add column if not exists step smallint check (step between 0 and 3);
