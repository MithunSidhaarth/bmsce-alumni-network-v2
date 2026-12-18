-- 0055_v2_security_port.sql
--
-- Ports the unmerged security PRs #24 (0048_v2_security_hardening) and #27
-- (0049_v2_security_followup) onto today's schema (0001..0046, 0052, 0053,
-- 0054 and the 2026-12-19 production hotfix), as ONE migration. #24 and #27
-- are superseded by this file and should be closed without merging.
--
-- Every function below was re-checked against its LATEST definition:
--   is_admin, is_verified, is_chapter_lead, enforce_profile_guard,
--   handle_new_user, notify, touch_activity, post_reactions_sync   0024
--   check_rate_limit, delete_my_account, directory_facets          0012
--   newsletter_subscribe                                          0040 (0025)
--   record_article_view                                           0026
--   suggest_for_noticeboard, posts_notice_sync                    0025
--   posts_guard                                                   0033
--   people_you_may_know                                           0034
--   push_subscribe, realtime_topic_ok, dm_messages_push           0035
--   check_profile_linkedin_url                                    0038
--   digest_auto_subscribe                                         0040
--   enforce_ban_guard, report_dm_message                          0041
--   profile_share_card                                            0042
--   verification_proof_files, limit_verification_documents        0046
-- 0052 (check-in), 0053 (verification choice) and 0054 (admin alerts) do not
-- redefine any of these. The 0053 guard_verification_choice trigger and the
-- 0054 notifications_push / admin alert triggers are left untouched.
--
-- Production hotfix (19 Dec): mentorship parties guard + verified-only insert
-- and "plain open reports only" for reports_insert. Sections 7 and 9 keep
-- both rules and add to them; nothing here loosens them.
--
-- No begin/commit: the CLI wraps each migration in one transaction.
-- Idempotent: create or replace / drop ... if exists / guarded DO blocks.
-- auth.uid() IS NULL (pg_cron, GoTrue's own auth.users writes, the anon-key
-- server flushers, the SQL editor) is trusted system context, as before.
--
-- Data changes (all one-off and safe to repeat):
--   * banned rows with no suspension get suspended_at = banned_at;
--   * non-boolean privacy switches are removed (they mean "default");
--   * posts that are hidden today are marked hidden_by_admin.

-- ===========================================================================
-- 1. Bans hold on their own; admin / verified / lead need good standing
-- ===========================================================================
update public.profiles
   set suspended_at = banned_at,
       suspended_reason = coalesce(suspended_reason, banned_reason)
 where banned_at is not null and suspended_at is null;

alter table public.profiles drop constraint if exists profiles_ban_implies_suspension;
alter table public.profiles add constraint profiles_ban_implies_suspension
  check (banned_at is null or suspended_at is not null);

-- 0056 replaces is_admin() once more (optional Google-only admin sessions).
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and suspended_at is null and banned_at is null
  );
$$;

create or replace function public.is_verified()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and verification_status = 'verified'
      and suspended_at is null and banned_at is null
  );
$$;

-- A suspended or banned lead keeps the row but not the powers.
create or replace function public.is_chapter_lead(p_chapter uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_verified() and exists (
    select 1 from public.chapter_members
    where chapter_id = p_chapter and profile_id = auth.uid() and status = 'active' and role = 'lead'
  );
$$;
-- These three keep their existing grants (anon + authenticated): RLS
-- evaluates them as the calling role and they answer false for a visitor.

create or replace function public.enforce_ban_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.banned_at is distinct from old.banned_at
       or new.banned_reason is distinct from old.banned_reason then
      raise exception 'Only admins can ban or unban accounts';
    end if;
  end if;
  if new.banned_at is not null and new.suspended_at is null then
    raise exception 'This member is banned. Lift the ban to restore the account.';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_ban_guard() from public, anon, authenticated;

-- ===========================================================================
-- 2. profiles: who may read whose row  (#24 R1)
--    0056 folds the application / mentorship branches into this policy.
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
-- 3. Value shapes  (#24 RR1.8, RR3.2; review M-G, L-C)
-- ===========================================================================
-- privacy is user-written JSON that definer functions read. A switch that is
-- not a JSON boolean means "default" everywhere, so drop junk values first.
update public.profiles p
   set privacy = coalesce((
         select jsonb_object_agg(e.key, e.value)
         from jsonb_each(p.privacy) e
         where not (e.key in ('show_work', 'show_location', 'show_industry', 'show_linkedin',
                              'show_online', 'show_in_attendance')
                    and jsonb_typeof(e.value) <> 'boolean')
           and not (e.key = 'dm' and coalesce(e.value #>> '{}', '') not in ('members', 'chapters', 'nobody'))
       ), '{}'::jsonb)
 where jsonb_typeof(p.privacy) = 'object'
   and exists (
     select 1 from jsonb_each(p.privacy) e
     where (e.key in ('show_work', 'show_location', 'show_industry', 'show_linkedin',
                      'show_online', 'show_in_attendance') and jsonb_typeof(e.value) <> 'boolean')
        or (e.key = 'dm' and coalesce(e.value #>> '{}', '') not in ('members', 'chapters', 'nobody')));

alter table public.profiles drop constraint if exists profiles_privacy_shape;
alter table public.profiles add constraint profiles_privacy_shape check (
  jsonb_typeof(privacy) = 'object'
  and coalesce(jsonb_typeof(privacy->'show_work'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_location'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_industry'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_linkedin'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_online'), 'boolean') = 'boolean'
  and coalesce(jsonb_typeof(privacy->'show_in_attendance'), 'boolean') = 'boolean'
  and coalesce(privacy->>'dm', 'members') in ('members', 'chapters', 'nobody')
);

-- Profile photos and post images are shown to every member, so an arbitrary
-- URL is a tracking beacon. #24 used CHECK constraints; a CHECK is re-tested
-- on EVERY update of a row, so one legacy photo URL would have broken
-- touch_activity and every edit of that profile. The same rule is applied by
-- the guards below, only when the value changes.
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

create or replace function public.allowed_post_media(p_media text[])
returns boolean language sql immutable set search_path = public
as $$
  select coalesce(bool_and(
           m like 'https://skijunsfrspxmhdbrbva.supabase.co/storage/v1/object/public/post-media/%'
        or m like 'http://127.0.0.1:54321/storage/v1/object/public/post-media/%'
        or m like 'http://localhost:54321/storage/v1/object/public/post-media/%'), true)
  from unnest(coalesce(p_media, '{}'::text[])) m;
$$;
alter table public.profiles drop constraint if exists profiles_photo_url_host;
alter table public.posts drop constraint if exists posts_media_host;

-- One verified person per college ID number. Only verified rows count, so a
-- throwaway account cannot squat on a real student's USN (review L-C). Made
-- only if production has no duplicates; otherwise a notice says so.
do $$
begin
  drop index if exists public.profiles_usn_key;
  if not exists (
    select usn from public.profiles
    where usn is not null and verification_status = 'verified'
    group by usn having count(*) > 1
  ) then
    create unique index profiles_usn_key on public.profiles (usn)
      where usn is not null and verification_status = 'verified';
  else
    raise notice 'profiles_usn_key not created: duplicate USNs among verified members.';
  end if;
end $$;

-- ===========================================================================
-- 4. Proof of mailbox  (#24 B3, RR1.1)
--    "email_confirmed_at is set" is not proof on its own: with Confirm-email
--    OFF GoTrue stamps it without sending anything. Proof is a confirmation
--    or invite mail that was sent and then confirmed, or Google / LinkedIn
--    vouching for the address.
-- ===========================================================================
create or replace function private.mailbox_proven(
  p_confirmed_at timestamptz,
  p_confirmation_sent_at timestamptz,
  p_invited_at timestamptz,
  p_app_meta jsonb,
  p_user_meta jsonb
) returns boolean language sql stable security definer set search_path = public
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
-- 5. profiles UPDATE / INSERT guards  (#24 R2, B4, RR1.4-1.6; review L-B)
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
    -- Once set up, a profile cannot be "un-onboarded" to reopen the
    -- membership-type switch below.
    if old.onboarded and new.onboarded is distinct from old.onboarded then
      raise exception 'Your profile is already set up.';
    end if;
    -- The LinkedIn badge is admin-awarded only: OIDC never returns the
    -- profile URL, so nothing a member does proves it. Editing the URL drops
    -- the badge.
    if new.linkedin_url is distinct from old.linkedin_url then
      new.linkedin_verified := false;
    end if;
    if new.linkedin_verified and not coalesce(old.linkedin_verified, false) then
      raise exception 'Only admins can verify a LinkedIn profile.';
    end if;
    -- Photos only from this project's avatars bucket or the sign-in
    -- providers' picture hosts (checked only when the photo changes).
    if new.photo_url is distinct from old.photo_url and not public.allowed_photo_url(new.photo_url) then
      raise exception 'Upload your photo here instead of linking to one.';
    end if;
    -- Activity stamps are written by the system only (touch_activity sets
    -- app.activity_write). Faking last_seen_at gamed "people you may know".
    if coalesce(current_setting('app.activity_write', true), '') <> 'on' then
      new.last_seen_at := old.last_seen_at;
    end if;
    new.created_at := old.created_at;
    if old.profile_completed_at is not null then
      new.profile_completed_at := old.profile_completed_at;
    end if;
    -- Membership class: moves only through the lifecycle job and admins once
    -- a profile is set up.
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
      -- "Alumni" always needs a review; "student" keeps a verification only
      -- for a proven college address.
      if new.user_type = 'alumni' or not college then
        new.verification_status := 'unverified';
      end if;
      if new.user_type = 'alumni' then
        new.passing_out_date := null;
      end if;
    end if;
    -- Passing-out date: required for students, set once, at most six years
    -- ahead. Corrections go through an admin.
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
    -- After verification the identity on the ID card is fixed. Filling in an
    -- empty value is still allowed; changing or clearing one needs an admin.
    if old.onboarded and old.verification_status = 'verified' then
      if old.usn is not null and new.usn is distinct from old.usn then
        raise exception 'Your college ID number is locked after verification. Ask an admin to change it.';
      end if;
      if (old.graduation_year is not null and new.graduation_year is distinct from old.graduation_year)
         or (old.branch is not null and new.branch is distinct from old.branch)
         or (old.degree is not null and new.degree is distinct from old.degree) then
        raise exception 'Batch, branch and degree are locked after verification. Ask an admin to correct them.';
      end if;
      -- Names do change (marriage, spelling): editable, with a trail.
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
revoke all on function public.enforce_profile_guard() from public, anon, authenticated;

-- INSERT guard (defence in depth). handle_new_user runs with no JWT and is
-- unaffected; onboarding upserts never send these columns.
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
    new.last_seen_at := null;
    new.created_at := now();
    if not public.allowed_photo_url(new.photo_url) then
      new.photo_url := null;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_profile_insert_guard() from public, anon, authenticated;
drop trigger if exists profiles_insert_guard on public.profiles;
create trigger profiles_insert_guard before insert on public.profiles
  for each row execute function public.enforce_profile_insert_guard();

-- touch_activity is the one writer of last_seen_at (0024 body + the flag).
create or replace function public.touch_activity()
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.member_activity (profile_id, day)
  values (auth.uid(), public.network_today())
  on conflict do nothing;
  if found then
    perform set_config('app.activity_write', 'on', true);
    update public.profiles set last_seen_at = now() where id = auth.uid();
    perform set_config('app.activity_write', '', true);
  end if;
end;
$$;
revoke all on function public.touch_activity() from public, anon;
grant execute on function public.touch_activity() to authenticated;

-- ===========================================================================
-- 6. Auth triggers: grants only for a CONFIRMED, proven mailbox
--    (#24 B3, RR1.1-1.3; review H3, auth H2/M4)
--
--    On INSERT the profile row is always made, but auto-verification of an
--    @bmsce.ac.in address and the bootstrap admin role are given only when
--    the mailbox is already proven. That is the case for Google / LinkedIn
--    sign-ups whose email arrives confirmed (insert path). Everyone else gets
--    them from handle_user_confirmed, an UPDATE trigger that fires when
--    email_confirmed_at goes from NULL to a value (GoTrue also confirms some
--    OAuth users by an update a moment after the insert; both paths give the
--    same result).
--
--    Bootstrap admin: private.app_config.bootstrap_admin_emails is honoured
--    only for a proven mailbox AND while the network has no admin at all.
--    This closes "free the address, re-register it, become admin again".
--    New admins are promoted from /admin by an existing admin.
--
--    Both bodies trap errors: the safe failure is "not auto-verified", never
--    "nobody can sign up or sign in".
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
revoke all on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.handle_user_confirmed()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(coalesce(new.email, ''));
  is_college boolean := em like '%@bmsce.ac.in';
begin
  -- Only the first confirmation of the sign-up address. An email change
  -- never passes through NULL again, so it never re-verifies anyone.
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
-- transaction: 0040 body, now error-trapped.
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
revoke all on function public.digest_auto_subscribe() from public, anon, authenticated;

-- ===========================================================================
-- 7. member_contacts.college_email is system-set only  (#24 B5)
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
-- 8. Mentorship  (#24 B1, RR1.10; same rules as the 19 Dec hotfix)
--    Insert: the mentee is the caller, verified, status pending, to an
--    active mentor. Update: only the two parties (verified) or an admin, and
--    never re-addressed. Contacts only in good standing.
-- ===========================================================================
drop policy if exists mentorship_insert on public.mentorship_requests;
create policy mentorship_insert on public.mentorship_requests
  for insert with check (
    mentee_id = (select auth.uid())
    and (select public.is_verified())
    and status = 'pending'
    and public.is_active_mentor(mentor_id)
  );

drop policy if exists mentorship_update on public.mentorship_requests;
create policy mentorship_update on public.mentorship_requests
  for update using (
    (select public.is_admin())
    or ((mentor_id = (select auth.uid()) or mentee_id = (select auth.uid())) and (select public.is_verified()))
  ) with check (
    (select public.is_admin())
    or ((mentor_id = (select auth.uid()) or mentee_id = (select auth.uid())) and (select public.is_verified()))
  );

do $$
begin
  if not exists (
    select 1 from public.mentorship_requests
    where status in ('pending', 'accepted')
    group by mentee_id, mentor_id having count(*) > 1
  ) then
    create unique index if not exists mentorship_pair_open on public.mentorship_requests (mentee_id, mentor_id)
      where status in ('pending', 'accepted');
  else
    raise notice 'mentorship_pair_open not created: duplicate open requests exist.';
  end if;
end $$;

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
revoke all on function public.enforce_mentorship_transition() from public, anon, authenticated;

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
-- 9. Job applications: posters change status only; résumé in the
--    applicant's own folder  (#24 R4, RR1.11)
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

-- NOT VALID: new and changed rows are checked; no existing row is touched.
alter table public.job_applications drop constraint if exists job_applications_resume_owner;
alter table public.job_applications add constraint job_applications_resume_owner
  check (resume_url is null or split_part(resume_url, '/', 1) = applicant_id::text) not valid;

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
-- 10. Reports: one RPC path, nothing forgeable  (#24 B2, RR1.12; review H1)
--     Members report through report_content() (posts, comments, profiles,
--     mentors, postings) and report_dm_message() (a message, with the real
--     transcript). Both build the row from the database, never from the
--     client. A direct REST insert is refused by the guard, and the policy
--     (as in the hotfix) only ever admits a plain open report.
-- ===========================================================================
create or replace function public.reports_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if coalesce(current_setting('app.report_write', true), '') <> 'on' then
    raise exception 'Use the Report button to report something.';
  end if;
  new.reporter_id := auth.uid();
  new.status := 'open';
  new.resolution := null;
  new.resolution_note := null;
  new.resolved_by := null;
  new.resolved_at := null;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function public.reports_guard() from public, anon, authenticated;
drop trigger if exists reports_guard on public.reports;
create trigger reports_guard before insert on public.reports
  for each row execute function public.reports_guard();

drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports
  for insert with check (
    reporter_id = (select auth.uid())
    and (select public.is_verified())
    and status = 'open'
    and target_type <> 'message'
    and context is null
    and message_id is null
    and resolution is null
    and resolved_by is null
  );

create or replace function public.report_content(p_target_type text, p_target_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  subj uuid;
  rid uuid;
begin
  if auth.uid() is null or not public.is_verified() then
    raise exception 'Your account needs to be verified first.';
  end if;
  if p_target_type is null or p_target_type not in ('profile', 'mentor', 'post', 'comment', 'posting') then
    raise exception 'That cannot be reported here.';
  end if;
  subj := case p_target_type
    when 'profile' then (select id from public.profiles where id = p_target_id)
    when 'mentor'  then (select id from public.profiles where id = p_target_id)
    when 'post'    then (select author_id from public.posts where id = p_target_id)
    when 'comment' then (select author_id from public.post_comments where id = p_target_id)
    when 'posting' then (select posted_by from public.job_postings where id = p_target_id)
  end;
  if subj is null then
    raise exception 'Nothing to report: it may already have been removed.';
  end if;
  if subj = auth.uid() then
    raise exception 'You cannot report yourself.';
  end if;
  select r.id into rid from public.reports r
   where r.reporter_id = auth.uid() and r.target_type = p_target_type
     and r.target_id = p_target_id and r.status = 'open'
   limit 1;
  if rid is not null then
    return rid;   -- already reported and still open: nothing new to file
  end if;
  perform set_config('app.report_write', 'on', true);
  insert into public.reports (reporter_id, target_type, target_id, subject_id, reason, status)
  values (auth.uid(), p_target_type, p_target_id, subj, nullif(left(btrim(coalesce(p_reason, '')), 1000), ''), 'open')
  returning id into rid;
  perform set_config('app.report_write', '', true);
  return rid;
end;
$$;
revoke all on function public.report_content(text, uuid, text) from public, anon;
grant execute on function public.report_content(text, uuid, text) to authenticated;

-- 0041 body; left join keeps lines from deleted accounts; sets the flag.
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
  left join public.profiles p on p.id = c.sender_id;
  perform set_config('app.report_write', 'on', true);
  insert into public.reports (reporter_id, target_type, target_id, message_id, subject_id, reason, context)
  values (auth.uid(), 'message', m.thread_id, p_message, m.sender_id, nullif(left(trim(p_reason), 1000), ''), ctx)
  returning id into rid;
  perform set_config('app.report_write', '', true);
  return rid;
end;
$$;
revoke all on function public.report_dm_message(bigint, text) from public, anon;
grant execute on function public.report_dm_message(bigint, text) to authenticated;

-- ===========================================================================
-- 11. Rate limiter: callers spend only their OWN, known buckets
--     (#24 R3, RR1.13; review M-1, H-1)
--     The allowlist holds every prefix master and the phase-2 branches use:
--       app (src/**/rateLimit):  post comment react vote quicksearch rsvp
--                                apply mentorship pushtest report directory
--       database functions:      dm_start notice_suggest delete_account
--                                digest_set_mine event_checkin event_photo
--                                event_checkin_code (0059) support_offer (0061)
--     A new prefix must be added here, or rateLimit() fails closed.
-- ===========================================================================
create or replace function private.rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  win int := least(greatest(coalesce(p_window_seconds, 60), 1), 604800);
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / win) * win);
  c int;
begin
  if p_bucket is null or length(p_bucket) > 160 then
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
  -- Every bucket is '<action>:<caller uid>'. Anything else (someone else's
  -- uid, no session, an unknown action) is refused, so nobody can exhaust
  -- another member's allowance or grow the table.
  if auth.uid() is null or p_bucket is null or length(p_bucket) > 80
     or right(p_bucket, 37) <> ':' || auth.uid()::text then
    raise exception 'Not authorized';
  end if;
  if split_part(p_bucket, ':', 1) not in (
       'post', 'comment', 'react', 'vote', 'quicksearch', 'rsvp', 'apply', 'mentorship',
       'pushtest', 'report', 'dm_start', 'notice_suggest', 'delete_account',
       'digest_set_mine', 'directory', 'event_checkin', 'event_checkin_code', 'event_photo',
       'support_offer') then
    raise exception 'Unknown rate-limit bucket';
  end if;
  return private.rate_limit_hit(p_bucket, least(greatest(coalesce(p_max, 0), 0), 10000), p_window_seconds);
end;
$$;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;

-- Database-side write limits for direct REST writes (#24 RR3.1). Well above
-- the app's own limits, so the friendly app error still comes first. 'zz_'
-- makes it the last BEFORE trigger.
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

-- Push coalescing: one waiting push per (recipient, thread).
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
revoke all on function public.dm_messages_push() from public, anon, authenticated;

-- ===========================================================================
-- 12. Notifications: blocks work both ways; repeats collapse
--     (review C-3 / security-5 C-3, C-6)
--     0024 body plus: nothing between two people where either has blocked
--     the other (admin warnings still arrive), and one reaction or mention
--     notification per (recipient, actor, link) every 6 hours, so an
--     un-react / re-react loop cannot flood a phone.
-- ===========================================================================
create or replace function private.notify(
  p_user uuid, p_type text, p_actor uuid, p_title text, p_body text, p_link text
) returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_user is null or p_user = p_actor then return; end if;
  if p_actor is not null and p_type is distinct from 'warning' and exists (
       select 1 from public.user_blocks b
       where (b.blocker_id = p_user and b.blocked_id = p_actor)
          or (b.blocker_id = p_actor and b.blocked_id = p_user)) then
    return;
  end if;
  if p_actor is not null and p_type in ('reaction', 'mention') and exists (
       select 1 from public.notifications n
       where n.user_id = p_user and n.actor_id = p_actor and n.type = p_type
         and n.link is not distinct from p_link
         and n.created_at > now() - interval '6 hours') then
    return;
  end if;
  insert into public.notifications (user_id, type, actor_id, title, body, link)
  values (p_user, p_type, p_actor, p_title, left(p_body, 280), p_link);
end;
$$;
revoke all on function private.notify(uuid, text, uuid, text, text, text) from public, anon, authenticated;

-- ===========================================================================
-- 13. Newsletter: no anonymous / third-party subscribing  (#24 R5; M-6)
--     Not called by the app (members use digest_set_mine). Revoked from
--     PUBLIC as well as the API roles, and it never resurrects an opt-out.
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
-- 14. Article views: one count per reader per article every 6 hours, and at
--     most 600 counted views per article per hour (review L-A). The reader
--     is the member, or the client address for a visitor.
-- ===========================================================================
create or replace function public.record_article_view(p_slug text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  aid uuid;
  hdr json;
  who text;
begin
  select id into aid from public.articles where slug = p_slug and status = 'published';
  if aid is null then return; end if;
  begin
    hdr := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    hdr := null;
  end;
  who := coalesce(
    auth.uid()::text,
    nullif(hdr->>'cf-connecting-ip', ''),
    nullif(btrim(split_part(coalesce(hdr->>'x-forwarded-for', ''), ',', 1)), ''),
    'unknown');
  if not private.rate_limit_hit('view:' || md5(who || ':' || aid::text), 1, 21600) then
    return;
  end if;
  if not private.rate_limit_hit('views:' || aid::text, 600, 3600) then
    return;
  end if;
  perform set_config('app.view_bump', '1', true);
  update public.articles set view_count = view_count + 1 where id = aid;
  perform set_config('app.view_bump', '0', true);
  insert into public.article_views (article_id, day, views) values (aid, public.network_today(), 1)
  on conflict (article_id, day) do update set views = public.article_views.views + 1;
end;
$$;
revoke all on function public.record_article_view(text) from public;
grant execute on function public.record_article_view(text) to anon, authenticated;

-- ===========================================================================
-- 15. Privacy-respecting definer functions  (#24 B9, B10, RR1.8, RR2.1)
--     No ::boolean casts on user JSON: compare as text.
-- ===========================================================================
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
revoke all on function public.directory_facets(text) from public, anon;
grant execute on function public.directory_facets(text) to authenticated;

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
revoke all on function public.people_you_may_know(integer) from public, anon;
grant execute on function public.people_you_may_know(integer) to authenticated;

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

-- member_card: the privacy-masked fields of one profile.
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
-- 16. Posts: chapter-lead powers, server-only link previews, photo hosts
--     (#27 §2; review M-7, L-1; security-5 L-1, L-3)
--   * Lead powers come from the chapter the post is IN (the old row on
--     UPDATE), so "moving" a post cannot borrow them.
--   * Leads moderate (pin / hide / announce) and never edit someone else's
--     words. Admins keep full moderation.
--   * A lead can undo their own Hide (and leads can now see hidden posts in
--     their chapter to do it). A post hidden by an admin stays hidden until
--     an admin restores it; that includes the lead's own posts.
--   * Lead pins and announcements stay in the chapter: only network posts
--     (or a post an admin pins) are placed on The Wall.
--   * link_preview is never taken from the client: posts start without one
--     and post_set_link_preview() (server secret) adds the card the server
--     fetched.
-- ===========================================================================
alter table public.posts add column if not exists hidden_by uuid references public.profiles(id) on delete set null;
alter table public.posts add column if not exists hidden_by_admin boolean not null default false;
-- Whatever is hidden today was hidden by an admin or a lead; treat it as
-- admin-hidden so nobody but an admin can restore it.
update public.posts set hidden_by_admin = true where is_hidden and not hidden_by_admin;

create or replace function private.clean_link_preview(p_preview jsonb, p_body text)
returns jsonb language plpgsql immutable set search_path = public
as $$
declare
  link text;
  host text;
  t text;
  d text;
begin
  if p_preview is null or jsonb_typeof(p_preview) <> 'object' then
    return null;
  end if;
  link := (regexp_match(coalesce(p_body, ''), 'https?://[^]\s<>"'')]+', 'i'))[1];
  link := regexp_replace(coalesce(link, ''), '[.,;:!?]+$', '');
  if link = '' or p_preview->>'url' is distinct from link then
    return null;
  end if;
  host := (regexp_match(lower(link), '^https://([a-z0-9.-]+\.[a-z0-9-]+)(?:[/?#]|$)'))[1];
  if host is null then
    return null;
  end if;
  t := nullif(left(btrim(coalesce(p_preview->>'title', '')), 140), '');
  if t is null then
    return null;
  end if;
  d := nullif(left(btrim(coalesce(p_preview->>'description', '')), 220), '');
  return jsonb_strip_nulls(jsonb_build_object(
    'url', link,
    'title', t,
    'description', d,
    'site', regexp_replace(host, '^www\.', '')
  ));
end;
$$;
revoke all on function private.clean_link_preview(jsonb, text) from public, anon, authenticated;

create or replace function public.posts_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_admin boolean;
  v_lead boolean;
  privileged boolean;
begin
  if pg_trigger_depth() > 1 or auth.uid() is null then
    return new;
  end if;
  v_admin := public.is_admin();
  if tg_op = 'INSERT' then
    v_lead := new.chapter_id is not null and public.is_chapter_lead(new.chapter_id);
  else
    v_lead := old.chapter_id is not null and public.is_chapter_lead(old.chapter_id);
  end if;
  privileged := v_admin or v_lead;

  if tg_op = 'INSERT' then
    new.comment_count := 0;
    new.reaction_count := 0;
    new.is_hidden := false;
    new.hidden_by := null;
    new.hidden_by_admin := false;
    new.created_at := now();
    new.last_activity_at := now();
    new.updated_at := null;
    if not privileged then
      if new.kind = 'announcement' then
        raise exception 'Only admins and chapter leads can post announcements';
      end if;
      new.is_pinned := false;
    end if;
    new.pinned_at := case when new.is_pinned then now() else null end;

    if new.poll_options is not null then
      if cardinality(new.poll_options) < 2 or cardinality(new.poll_options) > 4
         or exists (select 1 from unnest(new.poll_options) o where o is null or length(btrim(o)) = 0 or length(o) > 80) then
        raise exception 'A poll needs two to four options of up to 80 characters each';
      end if;
      new.poll_counts := array_fill(0, array[cardinality(new.poll_options)]);
    else
      new.poll_counts := null;
    end if;
    if not public.allowed_post_media(new.media) then
      raise exception 'Photos must be uploaded here.';
    end if;
    new.link_preview := null;   -- the server adds it: post_set_link_preview()
    new.mentions := private.clean_mentions(new.mentions, coalesce(new.title, '') || ' ' || new.body);
    return new;
  end if;

  new.comment_count := old.comment_count;
  new.reaction_count := old.reaction_count;
  new.created_at := old.created_at;
  new.author_id := old.author_id;
  new.chapter_id := old.chapter_id;
  new.last_activity_at := old.last_activity_at;
  -- A poll, its totals, the preview and the mentions are fixed once posted.
  new.poll_options := old.poll_options;
  new.poll_counts := old.poll_counts;
  if coalesce(current_setting('app.link_preview_write', true), '') <> 'on' then
    new.link_preview := old.link_preview;
  end if;
  new.mentions := old.mentions;
  new.hidden_by := old.hidden_by;
  new.hidden_by_admin := old.hidden_by_admin;
  if not privileged then
    if new.is_pinned is distinct from old.is_pinned or new.is_hidden is distinct from old.is_hidden then
      raise exception 'Only admins and chapter leads can pin or hide posts';
    end if;
    if new.kind is distinct from old.kind and (new.kind = 'announcement' or old.kind = 'announcement') then
      raise exception 'Only admins and chapter leads can change announcements';
    end if;
  end if;
  if new.is_hidden is distinct from old.is_hidden then
    if new.is_hidden then
      new.hidden_by := auth.uid();
      new.hidden_by_admin := v_admin;
    else
      if old.hidden_by_admin and not v_admin then
        raise exception 'The admin team hid this post. Only an admin can restore it.';
      end if;
      new.hidden_by := null;
      new.hidden_by_admin := false;
    end if;
  end if;
  -- A lead moderates other people's chapter posts; only the author (or an
  -- admin) edits what they say.
  if not v_admin and old.author_id is distinct from auth.uid() then
    if new.title is distinct from old.title
       or new.body is distinct from old.body
       or new.media is distinct from old.media
       or new.tags is distinct from old.tags
       or new.event_id is distinct from old.event_id then
      raise exception 'Only the author can edit this post';
    end if;
    if new.kind is distinct from old.kind
       and not (new.kind = 'announcement' or old.kind = 'announcement') then
      raise exception 'Only the author can edit this post';
    end if;
  end if;
  if new.media is distinct from old.media and not public.allowed_post_media(new.media) then
    raise exception 'Photos must be uploaded here.';
  end if;
  if new.is_pinned is distinct from old.is_pinned then
    new.pinned_at := case when new.is_pinned then now() else null end;
  end if;
  if new.title is distinct from old.title or new.body is distinct from old.body then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.posts_guard() from public, anon, authenticated;

-- The server attaches the card it fetched for the post's first link. Only
-- the app server knows the secret; the card must match the body's link.
create or replace function public.post_set_link_preview(p_secret text, p_post uuid, p_preview jsonb)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  b text;
  card jsonb;
begin
  if not private.server_ok(p_secret) then
    raise exception 'Not authorized';
  end if;
  select body into b from public.posts where id = p_post;
  if not found then
    return false;
  end if;
  card := private.clean_link_preview(p_preview, b);
  if card is null then
    return false;
  end if;
  perform set_config('app.link_preview_write', 'on', true);
  update public.posts set link_preview = card where id = p_post;
  perform set_config('app.link_preview_write', '', true);
  return true;
end;
$$;
revoke all on function public.post_set_link_preview(text, uuid, jsonb) from public;
grant execute on function public.post_set_link_preview(text, uuid, jsonb) to anon, authenticated;

-- Leads see hidden posts of their own chapter (to restore a Hide).
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select using (
    public.is_admin()
    or (public.is_verified() and (not is_hidden or author_id = auth.uid()))
    or (is_hidden and chapter_id is not null and public.is_chapter_lead(chapter_id))
  );

-- The Wall takes pinned posts and announcements of the whole network only;
-- a chapter's pins and announcements stay in the chapter unless an admin
-- made them. Hiding still removes the card everywhere.
create or replace function public.posts_notice_sync()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not new.is_hidden and (new.is_pinned or new.kind = 'announcement')
     and (new.chapter_id is null or public.is_admin()) then
    insert into public.notice_items (source, post_id, origin, status, display_date, created_by)
    values ('post', new.id, 'auto', 'published', new.created_at, new.author_id)
    on conflict (post_id) do nothing;
  elsif new.is_hidden or not (new.is_pinned or new.kind = 'announcement') then
    delete from public.notice_items where post_id = new.id and origin = 'auto';
    if new.is_hidden then
      update public.notice_items set status = 'hidden' where post_id = new.id;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.posts_notice_sync() from public, anon, authenticated;

-- Lead-placed Wall cards that already exist for chapter posts come off.
delete from public.notice_items n
 using public.posts p
 where n.post_id = p.id and n.origin = 'auto' and p.chapter_id is not null
   and not exists (
     select 1 from public.profiles a where a.id = p.author_id and a.role = 'admin');

-- ===========================================================================
-- 17. Push: real browser push services only, 20 devices per member
--     (#27 §3; review M-8)
-- ===========================================================================
create or replace function private.push_endpoint_ok(p_endpoint text)
returns boolean language sql immutable set search_path = public
as $$
  select p_endpoint is not null
    and length(p_endpoint) <= 1000
    and p_endpoint ~ ('^https://('
        'fcm\.googleapis\.com'
      '|updates\.push\.services\.mozilla\.com'
      '|([a-z0-9-]+\.)+push\.services\.mozilla\.com'
      '|([a-z0-9-]+\.)+push\.apple\.com'
      '|([a-z0-9-]+\.)+notify\.windows\.com'
      ')/[^\s]*$');
$$;
revoke all on function private.push_endpoint_ok(text) from public, anon, authenticated;

create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not private.push_endpoint_ok(p_endpoint) then
    raise exception 'This browser''s push service is not supported.';
  end if;
  if not private.rate_limit_hit('push_subscribe:' || auth.uid()::text, 20, 3600) then
    raise exception 'You''re doing that a bit too fast, please wait a moment and try again.';
  end if;
  -- The same browser signing in as someone else hands its endpoint over.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key;
  -- At most 20 devices per member (oldest go first).
  delete from public.push_subscriptions s
   where s.user_id = auth.uid()
     and s.id in (select x.id from public.push_subscriptions x
                  where x.user_id = auth.uid()
                  order by x.created_at desc, x.id offset 20);
end;
$$;
revoke all on function public.push_subscribe(text, text, text) from public, anon;
grant execute on function public.push_subscribe(text, text, text) to authenticated;

-- Endpoints stored before the allowlist that point anywhere else go.
delete from public.push_subscriptions where not private.push_endpoint_ok(endpoint);

-- ===========================================================================
-- 18. Verified-only entry points  (#27 §4)
-- ===========================================================================
create or replace function public.suggest_for_noticeboard(p_post uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare
  st text;
begin
  if not public.is_verified() then
    raise exception 'Your account needs to be verified first.';
  end if;
  if not exists (select 1 from public.posts where id = p_post and author_id = auth.uid() and not is_hidden) then
    raise exception 'You can only suggest your own posts.';
  end if;
  if not public.check_rate_limit('notice_suggest:' || auth.uid()::text, 5, 86400) then
    raise exception 'You have suggested a few posts already today. Try again tomorrow.';
  end if;
  insert into public.notice_items (source, post_id, origin, status, created_by)
  values ('post', p_post, 'member', 'pending', auth.uid())
  on conflict (post_id) do nothing;
  select status into st from public.notice_items where post_id = p_post;
  return st;
end;
$$;
revoke all on function public.suggest_for_noticeboard(uuid) from public, anon;
grant execute on function public.suggest_for_noticeboard(uuid) to authenticated;

create or replace function public.realtime_topic_ok(p_topic text)
returns boolean language sql stable security definer set search_path = public
as $$
  select case
    when p_topic = 'online' then public.is_verified()
    when p_topic ~ '^dm:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_verified() and public.in_dm_thread(substring(p_topic from 4)::uuid)
    else false
  end;
$$;
revoke all on function public.realtime_topic_ok(text) from public, anon;
grant execute on function public.realtime_topic_ok(text) to authenticated;

-- ===========================================================================
-- 19. Grants on server-only and trigger functions  (#24 R6 safe subset)
--     push_claim / push_prune / message_email_claim are called with the anon
--     key + APP_SERVER_SECRET; anon stays until a service-role key is used.
-- ===========================================================================
revoke all on function public.push_claim(text, integer) from public, authenticated;
revoke all on function public.push_prune(text, text[]) from public, authenticated;
revoke all on function public.message_email_claim(text, integer) from public, authenticated;
grant execute on function public.push_claim(text, integer) to anon;
grant execute on function public.push_prune(text, text[]) to anon;
grant execute on function public.message_email_claim(text, integer) to anon;

revoke all on function public.limit_verification_documents() from public, anon, authenticated;
revoke all on function public.check_profile_linkedin_url() from public, anon, authenticated;
revoke all on function public.post_reactions_sync() from public, anon, authenticated;

-- ===========================================================================
-- 20. Anonymous volunteer form  (#24 B11, RR1.16)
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
-- 21. TRUNCATE / TRIGGER / REFERENCES: never used by the API roles, and
--     TRUNCATE ignores RLS  (#24 B12, RR1.17)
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
