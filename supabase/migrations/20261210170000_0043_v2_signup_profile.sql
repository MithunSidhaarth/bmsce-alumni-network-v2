-- The signup profile step: a guided, skippable walk through the details that
-- make a profile worth reading.
--
--   heard_from / heard_from_other  how the member found the Network
--   profile_completed_at           set when the member finishes the step;
--                                  null means they skipped it, and the app
--                                  keeps offering it
--   degree 'Other'                 for degrees outside the list
--   privacy.show_industry          "field of work" gets its own switch,
--                                  separate from company and role

alter table public.profiles
  add column if not exists heard_from text
    check (heard_from is null or heard_from in
      ('friend', 'whatsapp', 'linkedin', 'instagram', 'email', 'event', 'faculty', 'other')),
  add column if not exists heard_from_other text
    check (heard_from_other is null or length(heard_from_other) <= 120),
  add column if not exists profile_completed_at timestamptz;

alter table public.profiles drop constraint if exists profiles_degree_check;
alter table public.profiles
  add constraint profiles_degree_check check (
    degree is null
    or degree in ('BE','BArch','BTech','ME','MTech','MBA','MCA','MSc','PhD','Other')
  );

-- Everyone who went through the old (required) form has a complete profile.
update public.profiles
   set profile_completed_at = coalesce(updated_at, created_at)
 where onboarded and profile_completed_at is null;

alter table public.profiles
  alter column privacy set default
    '{"dm":"members","show_work":true,"show_industry":true,"show_location":true,"show_linkedin":false}'::jsonb;
