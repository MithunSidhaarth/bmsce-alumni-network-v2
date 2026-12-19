-- Fix the profiles.user_type default. 0001 created the column with a default of
-- 'alumni', so a sign-up that did not set the column landed as alumni instead of
-- student, breaking the alumni/student split across the site. handle_new_user()
-- inserts a profile without user_type, so the column default is the only source
-- of truth. New members are students by default; the lifecycle job graduates
-- them to alumni when their passing-out date arrives.
--
-- Idempotent: this may already be applied in production. Setting a column
-- default to the value it already has is a no-op, and the guard skips the
-- statement if the column is somehow missing. Safe to run any number of times.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'user_type'
  ) then
    alter table public.profiles alter column user_type set default 'student';
  end if;
end
$$;
