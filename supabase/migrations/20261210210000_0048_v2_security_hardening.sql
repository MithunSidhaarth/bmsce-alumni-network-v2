-- 0048_v2_security_hardening.sql
--
-- Security hardening from the red/blue audit of 2026-12-10 (finding IDs in
-- brackets refer to /audit notes: R* = red team, B* = blue team, RR* = red
-- round 2).
--
-- PRE-FLIGHT (owner, once, before `supabase db push`):
--   0045, 0046 and the out-of-band "0047 user_type default 'student'" are live
--   in prod but missing from supabase_migrations.schema_migrations. Record
--   them so the CLI does not replay them:
--     supabase migration repair --status applied 20261210180000 20261210190000
--   (and the 0047 version once that file is committed to master).
--
-- No begin/commit here: the CLI wraps each migration in one transaction.
-- Every statement is idempotent (create or replace / drop ... if exists /
-- if not exists). No existing row is modified. Every new constraint was
-- checked against prod data on 2026-12-10 (0 violating rows).
--
-- Deploy order: apply this migration FIRST, then deploy the app. The app
-- patches only add a call to member_card() and stop sending locked fields;
-- the current app keeps working against this schema.
--
-- Triggers in this file treat auth.uid() IS NULL (pg_cron jobs, GoTrue's
-- own auth.users writes, the anon-key server flushers) as trusted system
-- context, exactly like the existing guards do.

-- ===========================================================================
-- 1. profiles: who may read whose row  [R1]
--    Peers must themselves be verified and not suspended, and they only see
--    verified, non-suspended members. Self, admins and mentorship partners
--    keep their branches; profiles_select_applications is unchanged.
-- ===========================================================================
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_select_verified_students on public.profiles;
create policy profiles_select on public.profiles
  for select using (
    (select public.is_admin())
    or id = (select auth.uid())
    or (
      verification_status = 'verified'
      and suspended_at is null
      and (select public.is_verified())
    )
    or public.shares_mentorship_with(id)
  );

-- ===========================================================================
-- 2. profiles: value shape constraints  [RR1.8, RR3.2]
-- ===========================================================================
-- privacy is user-written JSON that several definer functions read. Pin its
-- shape so a junk value can never make those functions raise for everyone.
alter table public.profiles drop constraint if exists profiles_privacy_shape;
alter table public.profiles add constraint profiles_privacy_shape check (
  jsonb_typeof(privacy) = 'object'
  and coalesce(jsonb_typeof(privacy->'show_work'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_location'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_industry'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_linkedin'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_online'), 'boolean') = 'boolean'
  and coalesce(privacy->>'dm', 'members') in ('members', 'chapters', 'nobody')
);

-- Profile photos are shown to every member (directory, feed, admin queue),
-- so an arbitrary URL is a tracking beacon. Allow this project's avatars
-- bucket (the app's only upload path), the Google / LinkedIn sign-in
-- pictures, and the local `supabase start` origin for development.
create or replace function public.allowed_photo_url(p_url text)
returns boolean language sql immutable set search_path = public
as $$
  select p_url is null
    or p_url like 'https://skijunsfrspxmhdbrbva.supabase.co/storage/v1/object/public/avatars/%'
    or p_url like 'http://127.0.0.1:54321/storage/v1/object/public/avatars/%'
    or p_url like 'http://localhost:54321/storage/v1/object/public/avatars/%'
    or p_url ~ '^https://lh[0-9]+\.googleusercontent\.com/'
    or p_url ~ '^https://media\.licdn\.com/';
$$;
-- Must stay executable by the API roles: it is evaluated inside a CHECK.
alter table public.profiles drop constraint if exists profiles_photo_url_host;
alter table public.profiles add constraint profiles_photo_url_host
  check (public.allowed_photo_url(photo_url));

-- Post images: same beacon problem. The app only ever stores this project's
-- post-media public URLs (src/app/posts/actions.ts filters to them).
create or replace function public.allowed_post_media(p_media text[])
returns boolean language sql immutable set search_path = public
as $$
  select coalesce(bool_and(
           m like 'https://skijunsfrspxmhdbrbva.supabase.co/storage/v1/object/public/post-media/%'
        or m like 'http://127.0.0.1:54321/storage/v1/object/public/post-media/%'
        or m like 'http://localhost:54321/storage/v1/object/public/post-media/%'), true)
  from unnest(coalesce(p_media, '{}'::text[])) m;
$$;
alter table public.posts drop constraint if exists posts_media_host;
alter table public.posts add constraint posts_media_host
  check (public.allowed_post_media(media));

-- One person, one college ID number. The column CHECK already forbids empty
-- strings (^[0-9A-Z]{6,12}$); NULL means "not given" and is not unique.
create unique index if not exists profiles_usn_key on public.profiles (usn) where usn is not null;

-- ===========================================================================
-- 3. Proof of mailbox  [B3, RR1.1]
--    "email_confirmed_at is set" is not proof: with Confirm-email OFF GoTrue
--    stamps it with no mail ever sent. Proof is: a confirmation/invite mail
--    was sent and then confirmed, or the IdP (Google / LinkedIn) vouches for
--    the address. raw_app_meta_data is not user-writable; email_verified is
--    compared as text so a junk value can never raise inside GoTrue.
-- ===========================================================================
create or replace function private.mailbox_proven(
  p_confirmed_at timestamptz,
  p_confirmation_sent_at timestamptz,
  p_invited_at timestamptz,
  p_app_meta jsonb,
  p_user_meta jsonb
) returns boolean language sql stable set search_path = public
as $$
  select p_confirmed_at is not null and (
       p_confirmation_sent_at is not null
    or p_invited_at is not null
    or (
      (coalesce(p_app_meta->>'provider', '') in ('google', 'linkedin_oidc')
        or coalesce(p_app_meta->'providers', '[]'::jsonb) ?| array['google', 'linkedin_oidc'])
      and coalesce(p_user_meta->>'email_verified', '') = 'true'
    )
  );
$$;
revoke all on function private.mailbox_proven(timestamptz, timestamptz, timestamptz, jsonb, jsonb)
  from public, anon, authenticated;

-- ===========================================================================
-- 4. profiles UPDATE guard  [R2, B4, RR1.4, RR1.5, RR1.6]
-- ===========================================================================
create or replace function public.enforce_profile_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  college boolean;
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only admins can change role';
    end if;
    if new.verification_status is distinct from old.verification_status then
      raise exception 'Only admins can change verification_status';
    end if;
    if new.rejection_reason is distinct from old.rejection_reason then
      raise exception 'Only admins can change rejection_reason';
    end if;
    if new.suspended_at is distinct from old.suspended_at
       or new.suspended_reason is distinct from old.suspended_reason then
      raise exception 'Only admins can suspend or restore accounts';
    end if;
    if new.lifecycle_hold is distinct from old.lifecycle_hold
       or new.lifecycle_note is distinct from old.lifecycle_note then
      raise exception 'Only admins can change lifecycle settings';
    end if;
    -- [R2] Once set up, a profile cannot be "un-onboarded" to reopen the
    -- membership-type switch below.
    if old.onboarded and new.onboarded is distinct from old.onboarded then
      raise exception 'Your profile is already set up.';
    end if;
    -- [B4, RR1.6] The LinkedIn badge is admin-awarded only: OIDC never
    -- returns the profile URL, so nothing a member does can prove it.
    -- Editing the URL drops the badge.
    if new.linkedin_url is distinct from old.linkedin_url then
      new.linkedin_verified := false;
    end if;
    if new.linkedin_verified and not coalesce(old.linkedin_verified, false) then
      raise exception 'Only admins can verify a LinkedIn profile.';
    end if;
    -- Membership class. Moves only through private.graduate (lifecycle job)
    -- and admin_set_membership once a profile is set up.
    if new.user_type is distinct from old.user_type then
      if old.onboarded then
        raise exception 'Membership status changes automatically on your passing-out date. Ask an admin to correct it.';
      end if;
      college := exists (
        select 1 from auth.users u
        where u.id = new.id
          and lower(coalesce(u.email, '')) like '%@bmsce.ac.in'
          and private.mailbox_proven(u.email_confirmed_at, u.confirmation_sent_at, u.invited_at,
                                     u.raw_app_meta_data, u.raw_user_meta_data)
      );
      -- Picking "alumni" always needs a review; picking "student" keeps a
      -- verification only for a proven college address (a verified alum can
      -- no longer turn into a verified student).
      if new.user_type = 'alumni' or not college then
        new.verification_status := 'unverified';
      end if;
      if new.user_type = 'alumni' then
        new.passing_out_date := null;
      end if;
    end if;
    -- [RR1.5] Passing-out date: required for students, set once, at most six
    -- years ahead. Corrections go through admin_set_passing_out_date.
    if new.passing_out_date is distinct from old.passing_out_date then
      if old.passing_out_date is not null and old.onboarded then
        raise exception 'Your passing-out date is already set. Ask an admin to change it.';
      end if;
      if new.passing_out_date is null then
        if new.user_type = 'student' then
          raise exception 'A passing-out date is required for students.';
        end if;
      else
        if new.user_type <> 'student' then
          raise exception 'Only students record a passing-out date';
        end if;
        if new.passing_out_date <= public.network_today() then
          raise exception 'Your passing-out date must be in the future. If you have already graduated, ask an admin to update your status.';
        end if;
        if new.passing_out_date > public.network_today() + interval '6 years' then
          raise exception 'Enter your expected passing-out date (within the next six years).';
        end if;
      end if;
    end if;
    -- [RR1.4] After an admin (or the college address) has verified a set-up
    -- profile, the identity on the ID card is fixed. Filling in a value that
    -- was empty is still allowed (members who skipped onboarding finish it
    -- later); changing or clearing one needs an admin.
    if old.onboarded and old.verification_status = 'verified' then
      if old.usn is not null and new.usn is distinct from old.usn then
        raise exception 'Your college ID number is locked after verification. Ask an admin to change it.';
      end if;
      if (old.graduation_year is not null and new.graduation_year is distinct from old.graduation_year)
         or (old.branch is not null and new.branch is distinct from old.branch)
         or (old.degree is not null and new.degree is distinct from old.degree) then
        raise exception 'Batch, branch and degree are locked after verification. Ask an admin to correct them.';
      end if;
      -- Names do change (marriage, spelling); keep them editable but leave
      -- a trail admins can review. (membership_events.reason has a CHECK
      -- that only allows lifecycle reasons, so the audit log is used.)
      if old.full_name is not null and new.full_name is distinct from old.full_name then
        insert into public.admin_audit_log (admin_id, action, target)
        values (new.id, 'member.name_change',
                left(new.id::text || ': ' || coalesce(old.full_name, '') || ' -> ' || coalesce(new.full_name, ''), 400));
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- profiles INSERT guard (defence in depth). handle_new_user runs with no JWT
-- and is unaffected. Onboarding upserts are unaffected because none of the
-- forced columns are in their payloads (so never in DO UPDATE SET). Keep it
-- that way: do not add these columns to an upsert payload.
create or replace function public.enforce_profile_insert_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := 'member';
    new.verification_status := 'unverified';
    new.rejection_reason := null;
    new.suspended_at := null;
    new.suspended_reason := null;
    new.banned_at := null;
    new.banned_reason := null;
    new.lifecycle_hold := false;
    new.lifecycle_note := null;
    new.linkedin_verified := false;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_profile_insert_guard() from public, anon, authenticated;
drop trigger if exists profiles_insert_guard on public.profiles;
create trigger profiles_insert_guard before insert on public.profiles
  for each row execute function public.enforce_profile_insert_guard();

-- ===========================================================================
-- 5. Auth triggers: verify only a proven mailbox; never break sign-in
--    [B3, RR1.1, RR1.2, RR1.3]
--
--    Google/LinkedIn: GoTrue INSERTs the user with email_confirmed_at NULL
--    and confirms it by UPDATE ~0.1 s later, so these users normally take
--    the handle_user_confirmed path. Both paths give the same result, and
--    both must stay.
--
--    Bootstrap admin: private.app_config.bootstrap_admin_emails is honoured
--    only while the network has NO admin at all (it has 3 today, so the
--    path is dead) and only for a proven mailbox. This removes the "free up
--    the address, re-register it, become admin" route without deleting the
--    config row from a migration. The owner may delete the row by hand:
--      delete from private.app_config where key = 'bootstrap_admin_emails';
--
--    Both bodies trap errors: the safe failure is "not auto-verified", never
--    "nobody can sign up / sign in".
-- ===========================================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(coalesce(new.email, ''));
  is_college boolean := em like '%@bmsce.ac.in';
  proven boolean := false;
  is_boot boolean := false;
  pic text;
begin
  begin
    proven := private.mailbox_proven(new.email_confirmed_at, new.confirmation_sent_at, new.invited_at,
                                     new.raw_app_meta_data, new.raw_user_meta_data);
    is_boot := proven
      and not exists (select 1 from public.profiles where role = 'admin')
      and exists (
        select 1 from private.app_config c
        where c.key = 'bootstrap_admin_emails'
          and em <> '' and em = any (string_to_array(replace(lower(c.value), ' ', ''), ','))
      );
    pic := coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture');
    if not public.allowed_photo_url(pic) then
      pic := null;
    end if;
    insert into public.profiles (id, full_name, photo_url, user_type, verification_status, role)
    values (
      new.id,
      nullif(left(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), 200), ''),
      pic,
      case when is_college then 'student' else 'alumni' end,
      case when proven and (is_college or is_boot) then 'verified' else 'unverified' end,
      case when is_boot then 'admin' else 'member' end
    )
    on conflict (id) do nothing;
  exception when others then
    raise warning 'handle_new_user(%): full insert failed: %', new.id, sqlerrm;
    begin
      insert into public.profiles (id, user_type) values (new.id, case when is_college then 'student' else 'alumni' end)
      on conflict (id) do nothing;
    exception when others then
      -- Onboarding upserts the row later (profiles_insert policy).
      raise warning 'handle_new_user(%): minimal insert failed: %', new.id, sqlerrm;
    end;
  end;
  if is_college and proven then
    begin
      insert into public.member_contacts (member_id, college_email)
      values (new.id, new.email)
      on conflict (member_id) do update set college_email = excluded.college_email;
    exception when others then
      raise warning 'handle_new_user(%): member_contacts failed: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

create or replace function public.handle_user_confirmed()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(coalesce(new.email, ''));
  is_college boolean := em like '%@bmsce.ac.in';
begin
  -- Only the first confirmation of the sign-up address. An email *change*
  -- never passes through NULL again, so it can never re-verify anyone.
  if old.email_confirmed_at is not null or new.email_confirmed_at is null then
    return new;
  end if;
  begin
    if not private.mailbox_proven(new.email_confirmed_at, new.confirmation_sent_at, new.invited_at,
                                  new.raw_app_meta_data, new.raw_user_meta_data) then
      return new;
    end if;
    if not exists (select 1 from public.profiles where id = new.id) then
      return new;
    end if;
    if is_college then
      update public.profiles
         set verification_status = 'verified'
       where id = new.id and verification_status = 'unverified'
         and user_type = 'student' and not onboarded;
      insert into public.member_contacts (member_id, college_email)
      values (new.id, new.email)
      on conflict (member_id) do update set college_email = excluded.college_email;
    end if;
    if not exists (select 1 from public.profiles where role = 'admin')
       and exists (
         select 1 from private.app_config c
         where c.key = 'bootstrap_admin_emails'
           and em <> '' and em = any (string_to_array(replace(lower(c.value), ' ', ''), ','))
       ) then
      update public.profiles set role = 'admin', verification_status = 'verified'
       where id = new.id and not onboarded;
    end if;
  exception when others then
    raise warning 'handle_user_confirmed(%) skipped: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.handle_user_confirmed() from public, anon, authenticated;
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- The newsletter auto-subscribe trigger also runs inside GoTrue's
-- transaction; same body as before, now error-trapped.
create or replace function public.digest_auto_subscribe()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(trim(coalesce(new.email, '')));
begin
  if new.email_confirmed_at is null or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;
  begin
    insert into public.newsletter_subscribers (email, profile_id, consent_source)
    values (em, (select p.id from public.profiles p where p.id = new.id), 'member-signup')
    on conflict (email) do update
      set profile_id = coalesce(public.newsletter_subscribers.profile_id, excluded.profile_id);
  exception when others then
    raise warning 'digest_auto_subscribe(%) skipped: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- ===========================================================================
-- 6. member_contacts.college_email is system-set only  [B5]
-- ===========================================================================
create or replace function public.member_contacts_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.college_email := null;
    else
      new.college_email := old.college_email;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.member_contacts_guard() from public, anon, authenticated;
drop trigger if exists member_contacts_guard on public.member_contacts;
create trigger member_contacts_guard before insert or update on public.member_contacts
  for each row execute function public.member_contacts_guard();

-- ===========================================================================
-- 7. Mentorship: no forged / re-pointed / self-accepted rows  [B1, RR1.10]
-- ===========================================================================
drop policy if exists mentorship_insert on public.mentorship_requests;
create policy mentorship_insert on public.mentorship_requests
  for insert with check (
    mentee_id = (select auth.uid())
    and (select public.is_verified())
    and status = 'pending'
    and public.is_active_mentor(mentor_id)
  );

-- A suspended member can no longer accept / decline / withdraw.
drop policy if exists mentorship_update on public.mentorship_requests;
create policy mentorship_update on public.mentorship_requests
  for update using (
    (select public.is_admin())
    or ((mentor_id = (select auth.uid()) or mentee_id = (select auth.uid())) and (select public.is_verified()))
  ) with check (
    (select public.is_admin())
    or ((mentor_id = (select auth.uid()) or mentee_id = (select auth.uid())) and (select public.is_verified()))
  );

-- One live request per pair (0 rows in prod today).
create unique index if not exists mentorship_pair_open on public.mentorship_requests (mentee_id, mentor_id)
  where status in ('pending', 'accepted');

create or replace function public.enforce_mentorship_transition()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  cap int;
  cnt int;
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.mentee_id is distinct from old.mentee_id
       or new.mentor_id is distinct from old.mentor_id
       or new.created_at is distinct from old.created_at
       or new.message is distinct from old.message then
      raise exception 'A mentorship request cannot be re-addressed';
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'accepted' and not (auth.uid() = old.mentor_id or public.is_admin()) then
      raise exception 'Only the mentor can accept a mentorship request';
    end if;
    if new.status = 'accepted' then
      select max_mentees into cap from public.profiles where id = old.mentor_id for update;
      if cap is not null then
        select count(*) into cnt
        from public.mentorship_requests
        where mentor_id = old.mentor_id and status = 'accepted' and id <> old.id;
        if cnt >= cap then
          raise exception 'Mentor has reached their mentee limit';
        end if;
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Contact details only while the caller is in good standing and the other
-- side is not suspended.
create or replace function public.has_accepted_mentorship_with(other uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_verified() and exists (
    select 1
    from public.mentorship_requests mr
    join public.profiles o on o.id = other
    where mr.status = 'accepted'
      and o.suspended_at is null
      and ((mr.mentor_id = auth.uid() and mr.mentee_id = other)
        or (mr.mentee_id = auth.uid() and mr.mentor_id = other))
  );
$$;

-- ===========================================================================
-- 8. Job applications: posters may only change status; resume path must sit
--    in the applicant's own folder  [R4, B-applicant_id, RR1.11]
-- ===========================================================================
create or replace function public.job_applications_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'submitted';
    new.created_at := now();
    if exists (select 1 from public.job_postings jp
               where jp.id = new.job_id
                 and (jp.closed_at is not null
                      or jp.application_deadline < public.network_today()
                      or jp.posted_by = new.applicant_id)) then
      raise exception 'This posting is not accepting your application.';
    end if;
  else
    if new.job_id is distinct from old.job_id
       or new.applicant_id is distinct from old.applicant_id
       or new.resume_url is distinct from old.resume_url
       or new.cover_note is distinct from old.cover_note
       or new.applicant_name is distinct from old.applicant_name
       or new.applicant_email is distinct from old.applicant_email
       or new.applicant_phone is distinct from old.applicant_phone
       or new.created_at is distinct from old.created_at then
      raise exception 'Only the application status can be changed';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.job_applications_guard() from public, anon, authenticated;
drop trigger if exists job_applications_guard on public.job_applications;
create trigger job_applications_guard before insert or update on public.job_applications
  for each row execute function public.job_applications_guard();

-- 0 rows today, so the constraint is validated immediately.
alter table public.job_applications drop constraint if exists job_applications_resume_owner;
alter table public.job_applications add constraint job_applications_resume_owner
  check (resume_url is null or split_part(resume_url, '/', 1) = applicant_id::text);

drop policy if exists "resumes read own or poster" on storage.objects;
create policy "resumes read own or poster" on storage.objects
  for select using (
    bucket_id = 'resumes'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_admin())
      or exists (
        select 1 from public.job_applications ja
        join public.job_postings jp on jp.id = ja.job_id
        where ja.resume_url = objects.name
          and split_part(objects.name, '/', 1) = ja.applicant_id::text
          and jp.posted_by = (select auth.uid())
      )
    )
  );

-- ===========================================================================
-- 9. Reports cannot be forged  [B2, RR1.12]
-- ===========================================================================
create or replace function public.reports_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  new.reporter_id := auth.uid();
  new.status := 'open';
  new.resolution := null;
  new.resolution_note := null;
  new.resolved_by := null;
  new.resolved_at := null;
  new.created_at := now();
  if coalesce(current_setting('app.report_dm', true), '') = '1' then
    return new;  -- built by report_dm_message from the real thread
  end if;
  if new.target_type = 'message' then
    raise exception 'Report messages from the conversation itself.';
  end if;
  new.context := null;
  new.message_id := null;
  new.subject_id := case new.target_type
    when 'profile' then (select id from public.profiles where id = new.target_id)
    when 'mentor' then (select id from public.profiles where id = new.target_id)
    when 'post' then (select author_id from public.posts where id = new.target_id)
    when 'comment' then (select author_id from public.post_comments where id = new.target_id)
    when 'posting' then (select posted_by from public.job_postings where id = new.target_id)
  end;
  if new.subject_id is null then
    raise exception 'Nothing to report: it may already have been removed.';
  end if;
  return new;
end;
$$;
revoke all on function public.reports_guard() from public, anon, authenticated;
drop trigger if exists reports_guard on public.reports;
create trigger reports_guard before insert on public.reports
  for each row execute function public.reports_guard();

drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports
  for insert with check (reporter_id = (select auth.uid()) and (select public.is_verified()));

create or replace function public.report_dm_message(p_message bigint, p_reason text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  m public.dm_messages;
  ctx jsonb;
  rid uuid;
begin
  if auth.uid() is null or not public.is_verified() then
    raise exception 'Your account needs to be verified first.';
  end if;
  select * into m from public.dm_messages where id = p_message;
  if not found or not public.in_dm_thread(m.thread_id) then
    raise exception 'Message not found.';
  end if;
  if m.sender_id = auth.uid() then
    raise exception 'You cannot report your own message.';
  end if;
  if exists (select 1 from public.reports
             where reporter_id = auth.uid() and message_id = p_message and status = 'open') then
    raise exception 'You have already reported this message.';
  end if;
  select jsonb_agg(jsonb_build_object(
           'id', c.id, 'sender_id', c.sender_id, 'sender', p.full_name, 'body', c.body,
           'created_at', c.created_at, 'reported', c.id = p_message) order by c.id)
    into ctx
  from (
    (select * from public.dm_messages where thread_id = m.thread_id and id <= p_message order by id desc limit 6)
    union all
    (select * from public.dm_messages where thread_id = m.thread_id and id > p_message order by id limit 2)
  ) c
  left join public.profiles p on p.id = c.sender_id;   -- left: keep lines from deleted accounts
  perform set_config('app.report_dm', '1', true);
  insert into public.reports (reporter_id, target_type, target_id, message_id, subject_id, reason, context)
  values (auth.uid(), 'message', m.thread_id, p_message, m.sender_id, nullif(left(trim(p_reason), 1000), ''), ctx)
  returning id into rid;
  perform set_config('app.report_dm', '0', true);
  return rid;
end;
$$;

-- ===========================================================================
-- 10. Rate limiter: callers spend only their OWN, known buckets  [R3, RR1.13]
-- ===========================================================================
create or replace function private.rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  win int := least(greatest(coalesce(p_window_seconds, 60), 1), 604800);
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / win) * win);
  c int;
begin
  if p_bucket is null or length(p_bucket) > 120 then
    raise exception 'Bad rate-limit bucket';
  end if;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '8 days';
  end if;
  insert into public.rate_limits (bucket, window_start, count)
  values (p_bucket, w, 1)
  on conflict (bucket, window_start)
    do update set count = public.rate_limits.count + 1
    where public.rate_limits.count <= greatest(p_max, 0)   -- stop counting once over
  returning count into c;
  return c is not null and c <= p_max;
end;
$$;
revoke all on function private.rate_limit_hit(text, integer, integer) from public, anon, authenticated;

create or replace function public.check_rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public
as $$
begin
  -- Every bucket the app uses is '<action>:<caller uid>'. Anything else
  -- (someone else's uid, no session, an unknown action) is refused, so
  -- nobody can exhaust another member's allowance or grow the table.
  if auth.uid() is null or p_bucket is null or length(p_bucket) > 80
     or right(p_bucket, 37) <> ':' || auth.uid()::text then
    raise exception 'Not authorized';
  end if;
  if split_part(p_bucket, ':', 1) not in (
       'post', 'comment', 'react', 'vote', 'quicksearch', 'rsvp', 'apply', 'mentorship',
       'pushtest', 'report', 'dm_start', 'notice_suggest', 'delete_account',
       'digest_set_mine', 'directory') then
    raise exception 'Unknown rate-limit bucket';
  end if;
  return private.rate_limit_hit(p_bucket, p_max, p_window_seconds);
end;
$$;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;

-- ===========================================================================
-- 11. Database-side write limits for direct REST writes  [RR3.1]
--     The app's rateLimit() calls only cover server actions. These caps sit
--     well above the app's own limits (so the friendly app error still comes
--     first) and above anything a real member does in an hour. Admins and
--     system context (auth.uid() NULL: cron, GoTrue, server flushers) are
--     exempt. 'zz_' makes it the last BEFORE trigger, so rows rejected by
--     the other guards are not counted; a rejected statement rolls back its
--     own increment.
-- ===========================================================================
create or replace function private.write_rate_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  lim int := tg_argv[0]::int;
  win int := tg_argv[1]::int;
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if not private.rate_limit_hit('db:' || tg_table_name || ':' || auth.uid()::text, lim, win) then
    raise exception 'You''re doing that a bit too fast, please wait a moment and try again.';
  end if;
  return new;
end;
$$;
revoke all on function private.write_rate_guard() from public, anon, authenticated;

drop trigger if exists zz_rate_limit on public.dm_messages;
create trigger zz_rate_limit before insert on public.dm_messages
  for each row execute function private.write_rate_guard('300', '3600');
drop trigger if exists zz_rate_limit on public.posts;
create trigger zz_rate_limit before insert on public.posts
  for each row execute function private.write_rate_guard('40', '3600');      -- app: 15/h
drop trigger if exists zz_rate_limit on public.post_comments;
create trigger zz_rate_limit before insert on public.post_comments
  for each row execute function private.write_rate_guard('120', '3600');     -- app: 40/h
drop trigger if exists zz_rate_limit on public.post_reactions;
create trigger zz_rate_limit before insert on public.post_reactions
  for each row execute function private.write_rate_guard('600', '3600');     -- app: 200/h
drop trigger if exists zz_rate_limit on public.mentorship_requests;
create trigger zz_rate_limit before insert on public.mentorship_requests
  for each row execute function private.write_rate_guard('30', '3600');      -- app: 15/h
drop trigger if exists zz_rate_limit on public.job_applications;
create trigger zz_rate_limit before insert on public.job_applications
  for each row execute function private.write_rate_guard('30', '3600');      -- app: 15/h
drop trigger if exists zz_rate_limit on public.reports;
create trigger zz_rate_limit before insert on public.reports
  for each row execute function private.write_rate_guard('40', '3600');      -- app: 20/h
drop trigger if exists zz_rate_limit on public.event_rsvps;
create trigger zz_rate_limit before insert on public.event_rsvps
  for each row execute function private.write_rate_guard('60', '3600');      -- app: 30/h

-- Push coalescing: one waiting push per (recipient, thread). The outbox row
-- is deleted when the flusher sends it, so a burst of DMs costs the
-- recipient one notification per flush instead of one per message.
create or replace function public.dm_messages_push()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  other uuid;
  who text;
begin
  select case when t.user_a = new.sender_id then t.user_b else t.user_a end into other
  from public.dm_threads t where t.id = new.thread_id;
  if other is null or not exists (select 1 from public.push_subscriptions s where s.user_id = other) then
    return new;
  end if;
  if exists (select 1 from private.push_outbox o
             where o.user_id = other and o.link = '/messages/' || new.thread_id::text) then
    return new;
  end if;
  select coalesce(full_name, 'A member') into who from public.profiles where id = new.sender_id;
  insert into private.push_outbox (user_id, title, body, link)
  values (other, who || ' sent you a message', left(new.body, 140), '/messages/' || new.thread_id::text);
  return new;
end;
$$;

-- ===========================================================================
-- 12. Newsletter: no anonymous / third-party subscribing  [R5]
--     Not called anywhere in the app (members use digest_set_mine; signup
--     uses digest_auto_subscribe). Also stop it resurrecting opt-outs.
-- ===========================================================================
create or replace function public.newsletter_subscribe(p_email text, p_source text)
returns text language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(trim(coalesce(p_email, '')));
begin
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(em) > 320 then
    raise exception 'Enter a valid email address.';
  end if;
  if not private.rate_limit_hit('newsletter_subscribe:' || coalesce(auth.uid()::text, md5(em)), 5, 3600) then
    raise exception 'Too many attempts. Try again later.';
  end if;
  insert into public.newsletter_subscribers (email, profile_id, consent_source)
  values (em, auth.uid(), left(coalesce(p_source, 'site'), 40))
  on conflict (email) do update
    set profile_id = coalesce(public.newsletter_subscribers.profile_id, excluded.profile_id)
    where public.newsletter_subscribers.status = 'subscribed';
  return 'subscribed';
end;
$$;
revoke all on function public.newsletter_subscribe(text, text) from public, anon, authenticated;

-- ===========================================================================
-- 13. Privacy-respecting definer functions  [B9, B10, RR1.8, RR2.1]
--     No ::boolean casts on user JSON anywhere: compare as text.
-- ===========================================================================
-- verification_proof_files: only your own count (or admin). The storage
-- insert policy calls it with auth.uid(), so uploads behave as before.
create or replace function public.verification_proof_files(p_member uuid)
returns integer language sql stable security definer set search_path = public, storage
as $$
  select case when p_member = auth.uid() or public.is_admin() then
    (select count(*)::int from storage.objects
      where bucket_id = 'verification-proofs' and (storage.foldername(name))[1] = p_member::text)
  else 0 end;
$$;
revoke all on function public.verification_proof_files(uuid) from public, anon;
grant execute on function public.verification_proof_files(uuid) to authenticated;

-- directory_facets: verified viewers only; respects show_work / show_location
-- / show_industry; suspended members are not counted.
create or replace function public.directory_facets(p_user_type text)
returns json language plpgsql stable security definer set search_path = public
as $$
begin
  if not (public.is_verified() or public.is_admin()) then
    return json_build_object('years', '[]'::json, 'branches', '[]'::json, 'cities', '[]'::json,
                             'companies', '[]'::json, 'industries', '[]'::json, 'roles', '[]'::json);
  end if;
  return (
    with base as (
      select graduation_year, branch, current_city, company, industry, job_title,
             coalesce(privacy->>'show_work', 'true') <> 'false' sw,
             coalesce(privacy->>'show_location', 'true') <> 'false' sl,
             coalesce(privacy->>'show_industry', 'true') <> 'false' si
      from public.profiles
      where verification_status = 'verified' and suspended_at is null and user_type = p_user_type
    )
    select json_build_object(
      'years',      (select coalesce(json_agg(y order by y desc), '[]'::json) from (select distinct graduation_year y from base where graduation_year is not null) t),
      'branches',   (select coalesce(json_agg(b order by b), '[]'::json) from (select distinct branch b from base where branch is not null) t),
      'cities',     (select coalesce(json_agg(c order by c), '[]'::json) from (select distinct current_city c from base where current_city is not null and sl) t),
      'companies',  (select coalesce(json_agg(co order by co), '[]'::json) from (select distinct company co from base where company is not null and sw) t),
      'industries', (select coalesce(json_agg(i order by i), '[]'::json) from (select distinct industry i from base where industry is not null and si) t),
      'roles',      (select coalesce(json_agg(r order by r), '[]'::json) from (select distinct job_title r from base where job_title is not null and sw) t)
    )
  );
end;
$$;

-- Same body as prod, with text comparisons instead of ::boolean casts.
create or replace function public.people_you_may_know(p_limit integer default 6)
returns table(id uuid, full_name text, photo_url text, user_type text, graduation_year integer, branch text,
              current_city text, company text, job_title text, reasons text[])
language sql stable security definer set search_path = public
as $$
  with me as (
    select * from public.profiles where id = auth.uid() and public.is_verified()
  ), scored as (
    select p.id, p.full_name, p.photo_url, p.user_type, p.graduation_year, p.branch,
           p.current_city, p.company, p.job_title, p.last_seen_at,
           coalesce(p.privacy->>'show_location', 'true') <> 'false' as show_location,
           coalesce(p.privacy->>'show_work', 'true') <> 'false' as show_work,
           (p.graduation_year is not null and p.graduation_year = me.graduation_year) as same_batch,
           (p.branch is not null and p.branch = me.branch) as same_branch,
           (p.current_city is not null and me.current_city is not null
             and lower(btrim(p.current_city)) = lower(btrim(me.current_city))
             and coalesce(p.privacy->>'show_location', 'true') <> 'false') as same_city,
           (p.company is not null and me.company is not null
             and lower(btrim(p.company)) = lower(btrim(me.company))
             and coalesce(p.privacy->>'show_work', 'true') <> 'false') as same_company
    from public.profiles p cross join me
    where p.id <> me.id and p.onboarded and p.verification_status = 'verified'
      and p.suspended_at is null and p.full_name is not null
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = me.id and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = me.id))
      and not exists (
        select 1 from public.dm_threads t
        where t.last_message_at is not null
          and ((t.user_a = me.id and t.user_b = p.id) or (t.user_a = p.id and t.user_b = me.id)))
  )
  select s.id, s.full_name, s.photo_url, s.user_type, s.graduation_year, s.branch,
         case when s.show_location then s.current_city end,
         case when s.show_work then s.company end,
         case when s.show_work then s.job_title end,
         array_remove(array[
           case when s.same_batch then 'Same batch' end,
           case when s.same_company then 'Same company' end,
           case when s.same_branch then 'Same branch' end,
           case when s.same_city then 'Same city' end], null)
  from scored s
  where s.same_batch or s.same_branch or s.same_city or s.same_company
  order by (s.same_batch::int * 3 + s.same_company::int * 3 + s.same_branch::int * 2 + s.same_city::int * 2) desc,
           s.last_seen_at desc nulls last
  limit greatest(1, least(coalesce(p_limit, 6), 12));
$$;

create or replace function public.profile_share_card(p_id uuid)
returns table(full_name text, headline text, graduation_year integer, degree text, branch text, user_type text)
language sql stable security definer set search_path = public
as $$
  select
    p.full_name,
    case when coalesce(p.privacy->>'show_work', 'true') <> 'false'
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

-- member_card: the privacy-masked fields of one profile. The member profile
-- page reads linkedin_url (and the work/location fields) from here, so the
-- Phase 2 column revoke below can hide linkedin_url without breaking it.
create or replace function public.member_card(p_id uuid)
returns table (id uuid, linkedin_url text, company text, job_title text, current_city text, industry text)
language sql stable security definer set search_path = public
as $$
  select p.id,
    case when p.id = auth.uid() or public.is_admin() or coalesce(p.privacy->>'show_linkedin', 'false') = 'true' then p.linkedin_url end,
    case when p.id = auth.uid() or public.is_admin() or coalesce(p.privacy->>'show_work', 'true') <> 'false' then p.company end,
    case when p.id = auth.uid() or public.is_admin() or coalesce(p.privacy->>'show_work', 'true') <> 'false' then p.job_title end,
    case when p.id = auth.uid() or public.is_admin() or coalesce(p.privacy->>'show_location', 'true') <> 'false' then p.current_city end,
    case when p.id = auth.uid() or public.is_admin() or coalesce(p.privacy->>'show_industry', 'true') <> 'false' then p.industry end
  from public.profiles p
  where p.id = p_id
    and (p.id = auth.uid() or public.is_admin()
         or (public.is_verified() and p.verification_status = 'verified' and p.suspended_at is null));
$$;
revoke all on function public.member_card(uuid) from public, anon;
grant execute on function public.member_card(uuid) to authenticated;

-- ===========================================================================
-- 14. Grants on server-only and trigger functions  [R6 safe subset]
--     push_claim / push_prune / message_email_claim are only called with the
--     anon key + APP_SERVER_SECRET (src/lib/push.ts, src/lib/messageEmail.ts).
--     anon must stay until a server-only service-role key exists (follow-up).
--     digest_* / ig_* keep authenticated: admins call them.
-- ===========================================================================
revoke all on function public.push_claim(text, integer) from public, authenticated;
revoke all on function public.push_prune(text, text[]) from public, authenticated;
revoke all on function public.message_email_claim(text, integer) from public, authenticated;
grant execute on function public.push_claim(text, integer) to anon;
grant execute on function public.push_prune(text, text[]) to anon;
grant execute on function public.message_email_claim(text, integer) to anon;

-- Trigger functions never need EXECUTE for API roles (it is not checked when
-- a trigger fires).
revoke all on function public.limit_verification_documents() from public, anon, authenticated;
revoke all on function public.enforce_ban_guard() from public, anon, authenticated;
revoke all on function public.check_profile_linkedin_url() from public, anon, authenticated;

-- ===========================================================================
-- 15. Anonymous volunteer form  [B11, RR1.16]
--     Per-address daily dedupe + a global burst cap for every non-admin.
--     The global cap can still be exhausted by a script (it only delays real
--     sign-ups by minutes); the real fix is a server action with BotID.
-- ===========================================================================
create index if not exists volunteer_signups_created_idx on public.volunteer_signups (created_at desc);

create or replace function public.volunteer_signups_flood_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    if exists (select 1 from public.volunteer_signups
               where lower(email) = lower(new.email) and created_at > now() - interval '1 day') then
      raise exception 'You have already signed up. We will be in touch.';
    end if;
    if (select count(*) from public.volunteer_signups where created_at > now() - interval '10 minutes') >= 30 then
      raise exception 'Too many sign-ups just now. Please try again in a few minutes.';
    end if;
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function public.volunteer_signups_flood_guard() from public, anon, authenticated;
drop trigger if exists volunteer_signups_flood_guard on public.volunteer_signups;
create trigger volunteer_signups_flood_guard before insert on public.volunteer_signups
  for each row execute function public.volunteer_signups_flood_guard();

-- ===========================================================================
-- 16. TRUNCATE / TRIGGER / REFERENCES: never used by the API roles, and
--     TRUNCATE ignores RLS  [B12, RR1.17]. Existing tables, then the
--     defaults for tables this role creates later.
-- ===========================================================================
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', t.relname);
  end loop;
end $$;
alter default privileges for role postgres in schema public
  revoke truncate, trigger, references on tables from anon, authenticated;

-- ===========================================================================
-- PHASE 2 (separate migration, NOT applied here) — column hiding.
--
-- Why not now: column privileges are per role, not per row, so this hides
-- the notes from admins too until every admin page reads them through
-- profile_notes(); and every select('*') / embed on profiles must name its
-- columns first. The app now uses PROFILE_COLUMNS (src/lib/types.ts) for its
-- own-row reads, and the member profile page reads linkedin_url via
-- member_card(), but the admin pages (AdminList rejection_reason,
-- admin/members suspended_reason, admin/lifecycle lifecycle_note, banned
-- page banned_reason, profile page rejection_reason) still read the notes
-- directly. Ship those reads via profile_notes() first, then apply this.
--
-- A table-wide SELECT grant overrides column revokes, so revoke the table
-- grant and re-grant the safe columns. Grant them to anon as well: with no
-- anon grant at all, logged-out pages that embed profiles (blog author card,
-- mentor list) get ERROR 42501 instead of today's 0 rows.
-- ===========================================================================
-- revoke select on public.profiles from anon, authenticated;
-- grant select (id, user_type, role, verification_status, full_name, current_city,
--   graduation_year, branch, company, job_title, bio, photo_url, is_mentor,
--   seeking_mentorship, mentor_expertise, mentor_industries, mentor_availability, onboarded,
--   created_at, updated_at, mentor_bio, max_mentees, industry, country, state,
--   linkedin_verified, passing_out_date, lifecycle_hold, suspended_at, skills, interests,
--   privacy, usn, degree, banned_at, heard_from, profile_completed_at)
--   on public.profiles to anon, authenticated;
-- -- hidden: rejection_reason, suspended_reason, banned_reason, lifecycle_note,
-- --         heard_from_other, linkedin_url (via member_card), last_seen_at
-- create or replace function public.profile_notes(p_ids uuid[])
-- returns table (id uuid, rejection_reason text, suspended_reason text, banned_reason text,
--                lifecycle_note text, linkedin_url text, last_seen_at timestamptz, heard_from_other text)
-- language sql stable security definer set search_path = public as $$
--   select p.id, p.rejection_reason, p.suspended_reason, p.banned_reason, p.lifecycle_note,
--          p.linkedin_url, p.last_seen_at, p.heard_from_other
--   from public.profiles p
--   where p.id = any (p_ids) and (p.id = auth.uid() or public.is_admin())
--   limit 500;
-- $$;
-- revoke all on function public.profile_notes(uuid[]) from public, anon;
-- grant execute on function public.profile_notes(uuid[]) to authenticated;
-- NOTE: PostgREST `Prefer: return=representation` on profiles must then not
-- select the hidden columns; the app uses neither.
-- Also then: a directory_search() definer RPC that applies privacy and a
-- page cap, after which peer SELECT on the base table can be dropped.
