-- 0056_v2_privacy_masking.sql
--
-- Member privacy at the database, event-photo and storage hardening, ID
-- document retention, and the Google-only rule for admin sessions.
-- Requires 0055. Idempotent. No begin/commit (the CLI wraps the file).
--
-- Latest definitions copied before changing them:
--   is_admin                       0055
--   profiles_select policy         0055 (profiles_select_applications 0002)
--   event_photo_add                0052
--   event_attendance               0052
--   noticeboard_feed               0025
--   delete_my_account              0012
--   storage read policies          0001 (avatars), 0024 (post-media),
--                                  0012 (gallery-photos), 0052 (member upload)
--
-- APP CONTRACT (the app in the same PR follows it):
--   * Other members' profiles are read from public.member_directory, a view
--     that masks company, job title, industry, city/state/country and the
--     LinkedIn URL by each member's privacy switches.
--   * A member's own row, and admins' reads of any row, go through
--     public.profile_rows() (every column).
--   * A plain select on public.profiles may name only the columns granted
--     below; selecting a hidden column there fails with 42501.
--   * A later migration that ADDS a column to profiles must grant SELECT on
--     it to anon and authenticated if peers may read it (there is no longer
--     a table-wide grant).

-- ===========================================================================
-- 1. Rows: verified viewers see verified members in good standing; a member
--    sees themselves; admins see everyone; a verified member also sees the
--    people they share a mentorship or a job application with.
-- ===========================================================================
drop policy if exists profiles_select_applications on public.profiles;
drop policy if exists profiles_select_verified_students on public.profiles;
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (
    (select public.is_admin())
    or id = (select auth.uid())
    or (
      (select public.is_verified())
      and (
        (verification_status = 'verified' and suspended_at is null and banned_at is null)
        or public.shares_mentorship_with(id)
        or public.shares_application_with(id)
      )
    )
  );

-- ===========================================================================
-- 2. Columns hidden from the API roles on the base table.
--    Sensitive: usn, last_seen_at, rejection/suspension/ban reasons,
--    lifecycle notes, passing-out date, verification details, LinkedIn link
--    ids, how they heard of us. Masked (served by member_directory): company,
--    job_title, industry, current_city, state, country, linkedin_url.
-- ===========================================================================
do $$
declare
  hidden text[] := array[
    'usn', 'last_seen_at', 'lifecycle_note', 'lifecycle_hold', 'rejection_reason',
    'suspended_reason', 'banned_reason', 'passing_out_date',
    'verification_method', 'verification_submitted_at', 'linkedin_linked_at', 'linkedin_sub',
    'heard_from', 'heard_from_other',
    'company', 'job_title', 'industry', 'current_city', 'state', 'country', 'linkedin_url'];
  shown text;
  gone text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into shown
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name <> all (hidden);
  select string_agg(quote_ident(column_name), ', ') into gone
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = any (hidden);

  -- A table-wide SELECT overrides column revokes: drop it, re-grant the rest.
  revoke select on public.profiles from anon, authenticated;
  if gone is not null then
    execute format('revoke select (%s) on public.profiles from anon, authenticated', gone);
  end if;
  execute format('grant select (%s) on public.profiles to anon, authenticated', shown);
end $$;

-- ===========================================================================
-- 3. profile_rows(): every column of your own row; of any row for admins.
--    Set-returning, so PostgREST filters, orders, pages and counts on it:
--      rpc('profile_rows').eq('id', me).select('usn, company').single()
-- ===========================================================================
create or replace function public.profile_rows()
returns setof public.profiles
language sql stable security definer set search_path = public
as $$
  select p.*
  from public.profiles p
  where p.id = (select auth.uid()) or (select public.is_admin());
$$;
revoke all on function public.profile_rows() from public, anon;
grant execute on function public.profile_rows() to authenticated;

-- ===========================================================================
-- 4. member_directory: members, masked by their own switches
--    show_work      -> company, job_title            (missing = shown)
--    show_industry  -> industry                      (missing = shown)
--    show_location  -> current_city, state, country  (missing = shown)
--    show_linkedin  -> linkedin_url                  (missing = HIDDEN, opt-in)
--    The member themselves and admins see every value. Filters and sorts on
--    these columns therefore only ever match what is visible.
--    The view runs with its owner's rights (it reads the hidden columns), so
--    its WHERE is the access rule; it matches profiles_select.
-- ===========================================================================
drop view if exists public.member_directory;
create view public.member_directory with (security_barrier = true) as
select
  p.id,
  p.full_name,
  p.photo_url,
  p.user_type,
  p.verification_status,
  p.graduation_year,
  p.branch,
  p.degree,
  p.bio,
  p.skills,
  p.interests,
  p.is_mentor,
  p.seeking_mentorship,
  p.mentor_expertise,
  p.mentor_industries,
  p.mentor_availability,
  p.mentor_bio,
  p.max_mentees,
  p.linkedin_verified,
  p.onboarded,
  p.privacy,
  p.suspended_at,
  p.created_at,
  case when f.full or coalesce(p.privacy->>'show_work', 'true') <> 'false' then p.company end as company,
  case when f.full or coalesce(p.privacy->>'show_work', 'true') <> 'false' then p.job_title end as job_title,
  case when f.full or coalesce(p.privacy->>'show_industry', 'true') <> 'false' then p.industry end as industry,
  case when f.full or coalesce(p.privacy->>'show_location', 'true') <> 'false' then p.current_city end as current_city,
  case when f.full or coalesce(p.privacy->>'show_location', 'true') <> 'false' then p.state end as state,
  case when f.full or coalesce(p.privacy->>'show_location', 'true') <> 'false' then p.country end as country,
  case when f.full or coalesce(p.privacy->>'show_linkedin', 'false') = 'true' then p.linkedin_url end as linkedin_url
from public.profiles p
cross join lateral (
  select (p.id = (select auth.uid()) or (select public.is_admin())) as full
) f
where p.id = (select auth.uid())
   or (select public.is_admin())
   or (
     (select public.is_verified())
     and (
       (p.verification_status = 'verified' and p.suspended_at is null and p.banned_at is null)
       or public.shares_mentorship_with(p.id)
       or public.shares_application_with(p.id)
     )
   );
revoke all on public.member_directory from public, anon, authenticated;
grant select on public.member_directory to authenticated;
comment on view public.member_directory is
  'Members'' profiles with company, job title, industry, location and LinkedIn masked by each member''s privacy switches. Owner rights; the access rule is its WHERE.';

-- ===========================================================================
-- 5. Admin sessions: Google only  (security-2 H4; owner decision 19 Dec)
--
--    private.admin_session_ok() is true when the JWT's amr shows an OAuth
--    sign-in within the last N hours (app_config admin_session_max_hours,
--    default 12) and nothing weaker in the same session (no password, magic
--    link, OTP or recovery), and the account has a verified Google identity
--    for its own email and no other OAuth identity (amr says "oauth" but not
--    which provider, so a LinkedIn identity would make "oauth" ambiguous).
--    An "email" identity is allowed: imported accounts have one, and its
--    sign-ins show up in amr as password / otp, which fail the check anyway.
--
--    Bootstrap owner (the address in app_config bootstrap_admin_emails) is
--    never locked out by recency or extra identities: for them a Google
--    identity on the account plus an OAuth sign-in in this session is enough.
--
--    is_admin() asks for it only while app_config admin_requires_google is
--    'on'. Seeded 'on' (owner decision). An admin who fails it is a member
--    to the database; the app shows "Admins must sign in with Google".
--
--    LOCKED OUT? One line in the Supabase SQL editor turns it off:
--      update private.app_config set value = 'off' where key = 'admin_requires_google';
--    and back on with value = 'on'.
-- ===========================================================================
insert into private.app_config (key, value) values ('admin_requires_google', 'on')
on conflict (key) do nothing;
insert into private.app_config (key, value) values ('admin_session_max_hours', '12')
on conflict (key) do nothing;

create or replace function private.admin_session_ok()
returns boolean language sql stable security definer set search_path = public
as $$
  with j as (select coalesce(auth.jwt(), '{}'::jsonb) as c),
  amr as (
    select a->>'method' as m,
           case when (a->>'timestamp') ~ '^[0-9]{1,12}$' then (a->>'timestamp')::bigint end as ts
    from j, jsonb_array_elements(
      case when jsonb_typeof(j.c->'amr') = 'array' then j.c->'amr' else '[]'::jsonb end) a
  ),
  cfg as (
    select coalesce(
      (select case when c.value ~ '^[0-9]{1,3}$' then c.value::int end
         from private.app_config c where c.key = 'admin_session_max_hours'), 12) as hours
  ),
  me as (
    select u.id, lower(coalesce(u.email, '')) as email
    from auth.users u where u.id = auth.uid()
  ),
  google as (
    select exists (
      select 1 from auth.identities i, me
      where i.user_id = me.id and i.provider = 'google'
        and lower(coalesce(i.identity_data->>'email', '')) = me.email
        and coalesce(i.identity_data->>'email_verified', 'false') = 'true') as ok
  ),
  owner as (
    select exists (
      select 1 from private.app_config c, me
      where c.key = 'bootstrap_admin_emails' and me.email <> ''
        and me.email = any (string_to_array(replace(lower(c.value), ' ', ''), ','))) as ok
  )
  select
    coalesce((select c->>'is_anonymous' from j), 'false') <> 'true'
    and (select ok from google)
    and exists (select 1 from amr where amr.m = 'oauth')
    and (
      (select ok from owner)
      or (
        exists (select 1 from amr, cfg
                 where amr.m = 'oauth'
                   and amr.ts > extract(epoch from now() - make_interval(hours => cfg.hours)))
        and not exists (select 1 from amr where amr.m is null or amr.m not in ('oauth', 'totp', 'mfa/webauthn'))
        and not exists (select 1 from auth.identities i
                         where i.user_id = auth.uid() and i.provider not in ('google', 'email'))
      )
    );
$$;
revoke all on function private.admin_session_ok() from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
           select 1 from public.profiles
           where id = auth.uid() and role = 'admin' and suspended_at is null and banned_at is null)
     and (
       coalesce((select c.value from private.app_config c where c.key = 'admin_requires_google'), 'off') <> 'on'
       or private.admin_session_ok()
     );
$$;
-- Existing grants stay (anon + authenticated: RLS evaluates it).

-- Lets the app tell an admin to sign in with Google instead of showing empty
-- admin pages. Answers only about the caller.
create or replace function public.admin_session_state()
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'role_admin', exists (select 1 from public.profiles
                          where id = auth.uid() and role = 'admin' and suspended_at is null and banned_at is null),
    'google_required', coalesce((select c.value from private.app_config c where c.key = 'admin_requires_google'), 'off') = 'on',
    'ok', public.is_admin());
$$;
revoke all on function public.admin_session_state() from public, anon;
grant execute on function public.admin_session_state() to authenticated;

-- ===========================================================================
-- 6. Event photos  (review M-D, M-E, M-G; security-5 CI-3)
-- ===========================================================================
insert into private.app_config (key, value)
values ('storage_public_base', 'https://skijunsfrspxmhdbrbva.supabase.co')
on conflict (key) do update set value = excluded.value;

-- Objects the caller has in one event's folder (a storage policy cannot
-- count them itself: storage.objects is RLS-filtered for the caller).
create or replace function public.event_photo_objects(p_event text)
returns integer language sql stable security definer set search_path = public
as $$
  select count(*)::int from storage.objects o
  where o.bucket_id = 'gallery-photos'
    and (storage.foldername(o.name))[1] = p_event
    and (storage.foldername(o.name))[2] = auth.uid()::text;
$$;
revoke all on function public.event_photo_objects(text) from public, anon;
grant execute on function public.event_photo_objects(text) to authenticated;

-- True when this storage path already backs a gallery photo, so a moderated
-- photo cannot be swapped by deleting and re-uploading its file.
create or replace function public.gallery_path_in_use(p_name text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.gallery_photos g
    where g.image_url like '%/gallery-photos/' || p_name
       or g.thumbnail_url like '%/gallery-photos/' || p_name);
$$;
revoke all on function public.gallery_path_in_use(text) from public, anon;
grant execute on function public.gallery_path_in_use(text) to authenticated;

-- Member uploads: only <event>/<own id>/<uuid>[-thumb].webp, only for an
-- event they checked in to, in good standing, at most 20 files per event
-- (10 photos, each a medium image and a thumbnail), never over a path that
-- already backs a photo.
drop policy if exists "gallery-photos member event upload" on storage.objects;
create policy "gallery-photos member event upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'gallery-photos'
    and (storage.foldername(name))[2] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}(-thumb)?\.webp$'
    and exists (
      select 1 from public.event_checkins c
      join public.profiles p on p.id = c.member_id
      where c.member_id = auth.uid()
        and c.event_id::text = (storage.foldername(name))[1]
        and p.suspended_at is null and p.banned_at is null)
    and public.event_photo_objects((storage.foldername(name))[1]) < 20
    and not public.gallery_path_in_use(name)
  );

-- 0052 body; the storage origin now comes ONLY from private.app_config
-- (p_base is still accepted, for the current app, and ignored).
create or replace function public.event_photo_add(
  p_event uuid, p_path text, p_caption text default null, p_base text default null)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_ok    boolean;
  v_base  text;
  v_conf  text;
  v_thumb text;
  v_n     int;
  v_id    uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to post a photo.' using errcode = '28000';
  end if;
  select coalesce(p.onboarded, false) and p.suspended_at is null and p.banned_at is null
    into v_ok from public.profiles p where p.id = v_uid;
  if not coalesce(v_ok, false) then
    raise exception 'This account cannot post photos right now.';
  end if;
  if not exists (
    select 1 from public.event_checkins c where c.event_id = p_event and c.member_id = v_uid
  ) then
    raise exception 'Check in to this event first.';
  end if;

  if p_path is null
     or p_path !~ ('^' || p_event::text || '/' || v_uid::text || '/[0-9a-f-]{36}\.webp$') then
    raise exception 'That upload path is not allowed.';
  end if;
  v_thumb := regexp_replace(p_path, '\.webp$', '-thumb.webp');
  if not exists (select 1 from storage.objects o where o.bucket_id = 'gallery-photos' and o.name = p_path)
     or not exists (select 1 from storage.objects o where o.bucket_id = 'gallery-photos' and o.name = v_thumb) then
    raise exception 'The photo did not finish uploading.';
  end if;

  select c.value into v_conf from private.app_config c where c.key = 'storage_public_base';
  if v_conf is null or rtrim(v_conf, '/') !~ '^https?://[a-z0-9.:-]+$' then
    raise exception 'Photo uploads are not configured yet.';
  end if;
  v_base := rtrim(v_conf, '/');

  -- Serialise this member's adds so two at once cannot both pass the cap.
  perform 1 from public.profiles where id = v_uid for update;
  select count(*) into v_n from public.gallery_photos g
  where g.event_id = p_event and g.uploaded_by = v_uid and g.source = 'member';
  if v_n >= 10 then
    raise exception 'You have posted 10 photos for this event, which is the limit.';
  end if;
  if exists (select 1 from public.gallery_photos g
             where g.image_url = v_base || '/storage/v1/object/public/gallery-photos/' || p_path) then
    raise exception 'That photo is already posted.';
  end if;
  if not public.check_rate_limit('event_photo:' || v_uid::text, 6, 60) then
    raise exception 'Too many photos at once. Please wait a minute.';
  end if;

  insert into public.gallery_photos (image_url, thumbnail_url, caption, uploaded_by, event_id, source)
  values (
    v_base || '/storage/v1/object/public/gallery-photos/' || p_path,
    v_base || '/storage/v1/object/public/gallery-photos/' || v_thumb,
    nullif(left(btrim(coalesce(p_caption, '')), 200), ''),
    v_uid, p_event, 'member')
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.event_photo_add(uuid, text, text, text) from public, anon;
grant execute on function public.event_photo_add(uuid, text, text, text) to authenticated;

-- 0052 body with a text comparison instead of ::boolean, so one member's
-- junk show_in_attendance value can never break the wall for everyone.
create or replace function public.event_attendance(p_event uuid, p_limit int default 500)
returns table (
  member_id uuid, full_name text, avatar_url text, branch text, graduation_year integer,
  user_type text, verified boolean, checked_in_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.full_name::text, p.photo_url::text, p.branch::text, p.graduation_year::integer,
         p.user_type::text, (p.verification_status = 'verified'), c.checked_in_at
  from public.event_checkins c
  join public.profiles p on p.id = c.member_id
  where c.event_id = p_event
    and exists (
      select 1 from public.profiles viewer
      where viewer.id = auth.uid() and viewer.onboarded and viewer.banned_at is null)
    and p.suspended_at is null
    and p.banned_at is null
    and coalesce(p.privacy->>'show_in_attendance', 'true') <> 'false'
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
  order by c.checked_in_at desc
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;
revoke execute on function public.event_attendance(uuid, integer) from public, anon;
grant execute on function public.event_attendance(uuid, integer) to authenticated;

-- The Wall is public: it never carries a member's event photo or a hidden
-- photo, whoever featured it. 0025 body plus that rule.
create or replace function public.noticeboard_feed(p_limit integer default 60)
returns jsonb language sql stable security definer set search_path = public
as $$
  with allowed as (select notice_sources from public.site_settings where id = 1),
  member as (select (public.is_verified() or public.is_admin()) as ok)
  select coalesce(jsonb_agg(row order by pinned desc, sort_order, d desc), '[]'::jsonb)
  from (
    select n.is_pinned as pinned, n.sort_order, n.display_date as d,
      jsonb_build_object(
        'id', n.id, 'source', n.source, 'origin', n.origin, 'pinned', n.is_pinned,
        'date', n.display_date, 'title', n.title, 'body', n.body,
        'image', n.image_url, 'link', n.link_url,
        'instagram', case when sp.id is null then null else jsonb_build_object(
          'caption', sp.caption, 'image', coalesce(sp.thumbnail_url, sp.image_url),
          'permalink', sp.permalink, 'posted_at', sp.posted_at,
          'type', coalesce(sp.media_type, sp.post_type), 'source', sp.source) end,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'kind', p.kind, 'title', p.title, 'body', p.body, 'media', p.media,
          'created_at', p.created_at, 'author_id', a.id, 'author', a.full_name, 'author_photo', a.photo_url,
          'chapter', c.name, 'chapter_slug', c.slug) end,
        'event', case when e.id is null then null else jsonb_build_object(
          'id', e.id, 'title', e.title, 'date', e.event_date, 'location', e.location,
          'image', e.cover_image_url) end,
        'photo', case when g.id is null then null else jsonb_build_object(
          'image', g.image_url, 'thumb', g.thumbnail_url, 'caption', g.caption) end
      ) as row
    from public.notice_items n
    left join public.social_posts sp on sp.id = n.social_post_id
    left join public.posts p on p.id = n.post_id
    left join public.profiles a on a.id = p.author_id
    left join public.chapters c on c.id = p.chapter_id
    left join public.events e on e.id = n.event_id
    left join public.gallery_photos g on g.id = n.photo_id
    cross join allowed cross join member
    where n.status = 'published'
      and n.source = any (allowed.notice_sources)
      and (n.source <> 'post' or member.ok)
      and (sp.id is null or not sp.is_hidden)
      and (p.id is null or not p.is_hidden)
      and (n.photo_id is null or (g.id is not null and g.source = 'admin' and not g.hidden))
    order by n.is_pinned desc, n.sort_order, n.display_date desc
    limit least(greatest(p_limit, 1), 120)
  ) t;
$$;
revoke all on function public.noticeboard_feed(integer) from public;
grant execute on function public.noticeboard_feed(integer) to anon, authenticated;

-- ===========================================================================
-- 7. Public buckets: objects stay readable by exact URL (a public bucket
--    needs no SELECT policy for that), but nobody can LIST them
--    anonymously. Members keep reading their own folder (upsert uploads and
--    Storage API deletes need it); admins keep reading everything.
-- ===========================================================================
drop policy if exists "avatars public read" on storage.objects;
drop policy if exists "avatars own read" on storage.objects;
create policy "avatars own read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));

drop policy if exists "post-media public read" on storage.objects;
drop policy if exists "post-media own read" on storage.objects;
create policy "post-media own read" on storage.objects for select to authenticated
  using (bucket_id = 'post-media'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));

drop policy if exists "gallery-photos public read" on storage.objects;
drop policy if exists "gallery-photos own or admin read" on storage.objects;
create policy "gallery-photos own or admin read" on storage.objects for select to authenticated
  using (bucket_id = 'gallery-photos'
         and ((storage.foldername(name))[2] = (select auth.uid())::text or (select public.is_admin())));

-- ===========================================================================
-- 8. ID documents: admins only, kept 30 days at most, purged on decision and
--    on account deletion, every admin view logged  (security-5 V-3; auth M3)
--
--    Supabase blocks SQL deletes on storage.objects, so the database queues
--    file paths in private.proof_purge_queue and the app removes the files
--    through the Storage API:
--      * an admin's Approve / Reject runs the purge with the admin's session;
--      * the daily cron route runs it too when SUPABASE_SERVICE_ROLE_KEY is
--        set (optional);
--      * delete_my_account: the member's browser removes its own files
--        first, and anything left is queued.
--    Rows (verification_documents) are deleted here, at once:
--      * on approval (trigger below);
--      * daily by private.purge_verification_proofs() (pg_cron) for every
--        document older than 30 days, whatever the decision, and for files
--        in the bucket with no row (abandoned uploads, deleted accounts).
-- ===========================================================================
create table if not exists private.proof_purge_queue (
  path       text primary key,
  member_id  uuid,
  queued_at  timestamptz not null default now()
);
alter table private.proof_purge_queue enable row level security;
revoke all on private.proof_purge_queue from public, anon, authenticated;

create table if not exists private.proof_access_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid not null,
  member_id   uuid not null,
  documents   integer not null default 0,
  at          timestamptz not null default now()
);
create index if not exists proof_access_log_member_idx on private.proof_access_log (member_id, at desc);
alter table private.proof_access_log enable row level security;
revoke all on private.proof_access_log from public, anon, authenticated;

-- Any document row that goes (approval, purge, the member deleting it, the
-- account being deleted) leaves its file path in the queue.
create or replace function public.verification_documents_queue_purge()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into private.proof_purge_queue (path, member_id)
  values (old.path, old.member_id)
  on conflict (path) do nothing;
  return old;
end;
$$;
revoke all on function public.verification_documents_queue_purge() from public, anon, authenticated;
drop trigger if exists verification_documents_queue_purge on public.verification_documents;
create trigger verification_documents_queue_purge after delete on public.verification_documents
  for each row execute function public.verification_documents_queue_purge();

-- Approval ends the need for the documents.
create or replace function public.profiles_purge_proofs_on_verify()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.verification_status = 'verified' and old.verification_status is distinct from 'verified' then
    delete from public.verification_documents where member_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_purge_proofs_on_verify() from public, anon, authenticated;
drop trigger if exists profiles_purge_proofs_on_verify on public.profiles;
create trigger profiles_purge_proofs_on_verify
  after update of verification_status on public.profiles
  for each row execute function public.profiles_purge_proofs_on_verify();

create or replace function private.purge_verification_proofs()
returns integer language plpgsql security definer set search_path = public
as $$
declare
  n int := 0;
  m int := 0;
begin
  delete from public.verification_documents d
   where d.created_at < now() - interval '30 days'
      or exists (select 1 from public.profiles p
                 where p.id = d.member_id and p.verification_status = 'verified');
  get diagnostics n = row_count;
  insert into private.proof_purge_queue (path, member_id)
  select o.name,
         case when (storage.foldername(o.name))[1] ~ '^[0-9a-f-]{36}$'
              then ((storage.foldername(o.name))[1])::uuid end
    from storage.objects o
   where o.bucket_id = 'verification-proofs'
     and o.created_at < now() - interval '1 day'
     and not exists (select 1 from public.verification_documents d where d.path = o.name)
  on conflict (path) do nothing;
  get diagnostics m = row_count;
  -- Paths whose file is already gone need no further work.
  delete from private.proof_purge_queue q
   where not exists (select 1 from storage.objects o
                     where o.bucket_id = 'verification-proofs' and o.name = q.path);
  return n + m;
end;
$$;
revoke all on function private.purge_verification_proofs() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'purge-verification-proofs';
  perform cron.schedule('purge-verification-proofs', '20 21 * * *', 'select private.purge_verification_proofs()');
exception when others then
  raise notice 'pg_cron not available, purge-verification-proofs not scheduled: %', sqlerrm;
end $$;

-- The app takes the waiting paths (admin session, or the service role from
-- the cron route), removes the files, then reports them done.
create or replace function public.proof_purge_claim(p_limit integer default 200)
returns setof text language sql stable security definer set search_path = public
as $$
  select q.path from private.proof_purge_queue q
  where public.is_admin() or coalesce(auth.role(), '') = 'service_role'
  order by q.queued_at
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;
revoke all on function public.proof_purge_claim(integer) from public, anon;
grant execute on function public.proof_purge_claim(integer) to authenticated, service_role;

create or replace function public.proof_purge_done(p_paths text[])
returns integer language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Not authorized';
  end if;
  delete from private.proof_purge_queue q
   where q.path = any (coalesce(p_paths, '{}'::text[]))
     and not exists (select 1 from storage.objects o
                     where o.bucket_id = 'verification-proofs' and o.name = q.path);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.proof_purge_done(text[]) from public, anon;
grant execute on function public.proof_purge_done(text[]) to authenticated, service_role;

-- Every time an admin opens a member's documents.
create or replace function public.log_proof_access(p_member uuid, p_documents integer default 0)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  insert into private.proof_access_log (admin_id, member_id, documents)
  values (auth.uid(), p_member, greatest(coalesce(p_documents, 0), 0));
end;
$$;
revoke all on function public.log_proof_access(uuid, integer) from public, anon;
grant execute on function public.log_proof_access(uuid, integer) to authenticated;

create or replace function public.admin_proof_access_log(p_member uuid default null, p_limit integer default 200)
returns table (at timestamptz, admin_id uuid, admin_name text, member_id uuid, member_name text, documents integer)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  return query
    select l.at, l.admin_id, a.full_name, l.member_id, m.full_name, l.documents
    from private.proof_access_log l
    left join public.profiles a on a.id = l.admin_id
    left join public.profiles m on m.id = l.member_id
    where p_member is null or l.member_id = p_member
    order by l.at desc
    limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;
revoke all on function public.admin_proof_access_log(uuid, integer) from public, anon;
grant execute on function public.admin_proof_access_log(uuid, integer) to authenticated;

-- 0012 body; the member's document paths are queued before the account
-- (and, by cascade, the rows) go.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;
  if not public.check_rate_limit('delete_account:' || uid::text, 3, 3600) then
    raise exception 'Too many attempts — please wait a moment and try again.';
  end if;
  insert into private.proof_purge_queue (path, member_id)
  select o.name, uid from storage.objects o
   where o.bucket_id = 'verification-proofs' and (storage.foldername(o.name))[1] = uid::text
  on conflict (path) do nothing;
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
