-- LinkedIn on profiles is opt-in. The URL column (profiles.linkedin_url) and
-- the privacy.show_linkedin flag already exist; this makes the flag default to
-- off for new members and checks the URL a member saves.
--
-- Existing members keep whatever is stored in their privacy settings today.

alter table public.profiles
  alter column privacy set default
    '{"dm":"members","show_work":true,"show_location":true,"show_linkedin":false}'::jsonb;

-- Validate only when the value changes, so rows saved before this check (and
-- admin edits to other columns) are never blocked by an old value.
create or replace function public.check_profile_linkedin_url()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.linkedin_url is not null
     and (tg_op = 'INSERT' or new.linkedin_url is distinct from old.linkedin_url) then
    if length(new.linkedin_url) > 300
       or new.linkedin_url !~* '^https?://([a-z]{2,3}\.|www\.)?linkedin\.com/in/[^/?#\s]+/?$' then
      raise exception 'LinkedIn URL must look like https://linkedin.com/in/your-name';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_check_linkedin_url on public.profiles;
create trigger profiles_check_linkedin_url
  before insert or update of linkedin_url on public.profiles
  for each row execute function public.check_profile_linkedin_url();
