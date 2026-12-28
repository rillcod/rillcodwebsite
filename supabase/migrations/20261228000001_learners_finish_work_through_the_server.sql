-- Learners finish work through the server.
--
-- From their own login a learner could write three things straight into the database:
--   1. that a lesson was finished, which counts towards points and certificates;
--   2. that a round of practice cards was done, with any score;
--   3. a hand-in, skipping the late mark, and naming another learner as its owner.
-- The server now does all three with its own key, after checking them. Learners still read their own.

drop policy if exists "Users can update their own progress" on public.lesson_progress;
drop policy if exists "Learners read their own progress" on public.lesson_progress;
create policy "Learners read their own progress" on public.lesson_progress
  for select to authenticated using (portal_user_id = (select auth.uid()));

drop policy if exists "students insert own sessions" on public.flashcard_study_sessions;

drop policy if exists submissions_insert_own on public.assignment_submissions;
drop policy if exists submissions_update_own on public.assignment_submissions;

-- Lessons finished before today never carried the word every page looks for.
update public.lesson_progress set status = 'completed' where completed_at is not null and status is distinct from 'completed';
