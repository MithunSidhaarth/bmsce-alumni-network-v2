-- Fix the profiles.user_type default. 0001 created the column with a default of
-- 'alumni', so a sign-up that did not set the column landed as alumni instead of
-- student, breaking the alumni/student split across the site. handle_new_user()
-- inserts a profile without user_type, so the column default is the only source
-- of truth. New members are students by default; the lifecycle job graduates
-- them to alumni when their passing-out date arrives.
alter table public.profiles
  alter column user_type set default 'student';
