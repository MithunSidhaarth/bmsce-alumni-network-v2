-- 0053: the verification step after sign-in. A member who is not verified
-- proves they are from BMSCE in one of two ways, their choice:
--   * LinkedIn: they link their LinkedIn account (Supabase linkIdentity, or
--     they signed in with LinkedIn in the first place);
--   * a document: they upload a college ID, marks card, degree certificate
--     or alumni card to the private verification-proofs bucket (0046).
-- Either one completes the step. An admin still approves the member; neither
-- path verifies anyone on its own (anyone can have a LinkedIn account).
--
-- linkedin_verified (the badge next to a member's LinkedIn URL) is NOT set
-- here: LinkedIn's OIDC sign-in never returns the profile URL, so linking an
-- account proves nothing about the URL a member typed. The badge stays
-- admin-awarded, as in 0048 (security hardening, PR #24). This migration
-- records the link in its own columns instead.
--
-- Idempotent. Requires 0046. Safe before or after 0048/0049.

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists verification_method text;
alter table public.profiles add column if not exists verification_submitted_at timestamptz;
alter table public.profiles add column if not exists linkedin_linked_at timestamptz;
alter table public.profiles add column if not exists linkedin_sub text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_verification_method_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_verification_method_check
      check (verification_method in ('linkedin', 'document'));
  end if;
end;
$$;

-- Admin switch: on a busy day (the Alumni Day gate) admins can let people
-- through onboarding without the step; they are reminded later with a banner.
-- Read by anyone (site_settings_select), written only by admins.
alter table public.site_settings
  add column if not exists verification_step_required boolean not null default true;

-- ---------------------------------------------------------------------------
-- 2. Members cannot write these columns themselves
--    A separate trigger, so 0024/0048's enforce_profile_guard body is left
--    alone. The two trusted writers below set a transaction-local flag.
-- ---------------------------------------------------------------------------
create or replace function public.guard_verification_choice()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and coalesce(current_setting('app.verification_write', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      new.verification_method := null;
      new.verification_submitted_at := null;
      new.linkedin_linked_at := null;
      new.linkedin_sub := null;
    elsif new.verification_method is distinct from old.verification_method
       or new.verification_submitted_at is distinct from old.verification_submitted_at
       or new.linkedin_linked_at is distinct from old.linkedin_linked_at
       or new.linkedin_sub is distinct from old.linkedin_sub then
      raise exception 'Verification details are set by the verification step, not by profile edits.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_verification_choice() from public, anon, authenticated;

drop trigger if exists profiles_verification_choice_guard on public.profiles;
create trigger profiles_verification_choice_guard
  before insert or update on public.profiles
  for each row execute function public.guard_verification_choice();

-- ---------------------------------------------------------------------------
-- 3. LinkedIn linked: a linkedin_oidc identity is added to an account, by
--    linkIdentity or by signing up with LinkedIn. Records the link and the
--    LinkedIn member id (OIDC "sub"); never blocks GoTrue.
-- ---------------------------------------------------------------------------
create or replace function public.on_linkedin_identity_linked()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.provider = 'linkedin_oidc' then
    begin
      perform set_config('app.verification_write', 'on', true);
      update public.profiles
         set linkedin_linked_at = coalesce(linkedin_linked_at, now()),
             linkedin_sub = left(coalesce(new.identity_data->>'sub', new.provider_id), 200),
             verification_method = 'linkedin',
             verification_submitted_at = coalesce(verification_submitted_at, now())
       where id = new.user_id;
      perform set_config('app.verification_write', '', true);
    exception when others then
      perform set_config('app.verification_write', '', true);
      raise warning 'on_linkedin_identity_linked: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.on_linkedin_identity_linked() from public, anon, authenticated;

drop trigger if exists on_linkedin_identity_linked on auth.identities;
create trigger on_linkedin_identity_linked
  after insert on auth.identities
  for each row execute function public.on_linkedin_identity_linked();

-- Members who already have a LinkedIn identity (signed up with LinkedIn, or
-- linked it from their profile page) have done the step.
update public.profiles p
   set linkedin_linked_at = coalesce(p.linkedin_linked_at, i.created_at, now()),
       linkedin_sub = left(coalesce(i.identity_data->>'sub', i.provider_id), 200),
       verification_method = 'linkedin',
       verification_submitted_at = coalesce(p.verification_submitted_at, i.created_at, now())
  from auth.identities i
 where i.user_id = p.id
   and i.provider = 'linkedin_oidc'
   and p.linkedin_linked_at is null;

-- ---------------------------------------------------------------------------
-- 4. Document sent: the first proof file marks the step done. LinkedIn wins
--    as the method if both are present (it is the quicker admin check).
-- ---------------------------------------------------------------------------
create or replace function public.on_verification_document_added()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.verification_write', 'on', true);
  update public.profiles
     set verification_method = coalesce(verification_method, 'document'),
         verification_submitted_at = coalesce(verification_submitted_at, now())
   where id = new.member_id;
  perform set_config('app.verification_write', '', true);
  return new;
end;
$$;
revoke all on function public.on_verification_document_added() from public, anon, authenticated;

drop trigger if exists verification_documents_submitted on public.verification_documents;
create trigger verification_documents_submitted
  after insert on public.verification_documents
  for each row execute function public.on_verification_document_added();

update public.profiles p
   set verification_method = coalesce(p.verification_method, 'document'),
       verification_submitted_at = coalesce(p.verification_submitted_at, d.first_at)
  from (select member_id, min(created_at) as first_at
          from public.verification_documents group by member_id) d
 where d.member_id = p.id
   and p.verification_method is null;

-- ---------------------------------------------------------------------------
-- 5. my_verification_state(): what the onboarding step needs, in one call.
--    document_status: none | pending | approved | rejected
--    done: verified, or LinkedIn linked, or at least one document sent.
-- ---------------------------------------------------------------------------
create or replace function public.my_verification_state()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  li boolean;
  docs integer;
  vs text;
  req boolean;
begin
  if uid is null then
    return null;
  end if;
  select exists (select 1 from auth.identities where user_id = uid and provider = 'linkedin_oidc') into li;
  select count(*)::int into docs from public.verification_documents where member_id = uid;
  select verification_status::text into vs from public.profiles where id = uid;
  select coalesce((select s.verification_step_required from public.site_settings s where s.id = 1), true) into req;
  return jsonb_build_object(
    'linkedin_linked', li,
    'document_status', case
      when docs = 0 then 'none'
      when vs = 'verified' then 'approved'
      when vs = 'rejected' then 'rejected'
      else 'pending' end,
    'verification_status', coalesce(vs, 'unverified'),
    'done', coalesce(vs, '') = 'verified' or li or docs > 0,
    'required', req
  );
end;
$$;
revoke all on function public.my_verification_state() from public, anon;
grant execute on function public.my_verification_state() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin review queue: how each member verified, with what LinkedIn shared
--    (name, email, picture; OIDC has no profile URL), read live from auth.
-- ---------------------------------------------------------------------------
create or replace function public.admin_verification_methods(p_ids uuid[])
returns table (
  id uuid,
  method text,
  submitted_at timestamptz,
  linkedin_linked boolean,
  linkedin_name text,
  linkedin_email text,
  linkedin_picture text
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  return query
  select p.id,
         p.verification_method,
         p.verification_submitted_at,
         i.user_id is not null,
         left(coalesce(i.identity_data->>'name',
                       nullif(trim(concat_ws(' ', i.identity_data->>'given_name', i.identity_data->>'family_name')), '')), 200),
         left(i.identity_data->>'email', 320),
         left(i.identity_data->>'picture', 1000)
    from public.profiles p
    left join lateral (
      select x.user_id, x.identity_data
        from auth.identities x
       where x.user_id = p.id and x.provider = 'linkedin_oidc'
       order by x.created_at desc
       limit 1
    ) i on true
   where p.id = any(p_ids)
   limit 200;
end;
$$;
revoke all on function public.admin_verification_methods(uuid[]) from public, anon;
grant execute on function public.admin_verification_methods(uuid[]) to authenticated;
