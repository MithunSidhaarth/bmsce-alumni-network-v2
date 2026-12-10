-- What a shared profile link may show to anyone who has the link (WhatsApp,
-- Gmail and other apps fetch it without signing in): a name, a one-line
-- headline and a class. No photo, contact details, city or anything else.
-- The member's own "show work" choice is respected.

create or replace function public.profile_share_card(p_id uuid)
returns table (full_name text, headline text, graduation_year integer, degree text, branch text, user_type text)
language sql stable security definer set search_path = public
as $$
  select
    p.full_name,
    case when coalesce((p.privacy->>'show_work')::boolean, true)
      then nullif(concat_ws(' at ', nullif(p.job_title, ''), nullif(p.company, '')), '')
    end,
    p.graduation_year,
    p.degree,
    p.branch,
    p.user_type
  from public.profiles p
  where p.id = p_id
    and p.onboarded
    and p.verification_status = 'verified'
    and p.suspended_at is null
    and nullif(p.full_name, '') is not null;
$$;

revoke all on function public.profile_share_card(uuid) from public;
grant execute on function public.profile_share_card(uuid) to anon, authenticated;
