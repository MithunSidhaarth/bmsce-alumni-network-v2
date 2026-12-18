-- Event check-in: "I'm here" on the day, for Alumni Day and any featured event.
--
-- A QR code on campus points at /alumni-day, which finds the event by its slug
-- and sends the member (through sign-in and onboarding if needed) to the event
-- page, where one button records that they are here. Everyone signed in sees
-- who else has arrived.
--
-- * events gain a slug (stable link for printed QR codes: /e/<slug>), a
--   featured flag, checkin_enabled (check-in only works when true) and an
--   optional check-in window, plus subtitle, programme, people, register_url
--   and contact_email for a formal invitation page. With no window set, check-in is open for
--   the whole event day in India Standard Time (00:00 to 24:00 Asia/Kolkata on
--   the IST date of event_date).
-- * event_checkins: one row per member per event. Written only through
--   event_check_in(); a member can read only their own row directly.
-- * Unlike RSVPs, check-in does NOT require verification: many alumni were
--   imported as invited or are still pending, and they must be able to check
--   in on the day. Signed in, onboarded, not suspended and not banned is
--   enough.
-- * The attendance wall is read through event_attendance(), which returns
--   public-safe fields only and leaves out blocked people, suspended or banned
--   accounts, and anyone who set privacy.show_in_attendance = false.
-- * Not added to the realtime publication: RLS limits a member to their own
--   row, so realtime would not deliver other people's check-ins. The page
--   polls instead.
--
-- Idempotent: safe to run more than once.

-- 1. Events ------------------------------------------------------------------
alter table public.events add column if not exists slug text;
alter table public.events add column if not exists featured boolean not null default false;
alter table public.events add column if not exists checkin_opens_at timestamptz;
alter table public.events add column if not exists checkin_closes_at timestamptz;
alter table public.events add column if not exists checkin_enabled boolean not null default false;
-- Rich content for a formal event page.
alter table public.events add column if not exists subtitle text;
alter table public.events add column if not exists programme jsonb;   -- [{time, title, note}]
alter table public.events add column if not exists people jsonb;      -- [{role, name, title, photo_url}]
alter table public.events add column if not exists register_url text;
alter table public.events add column if not exists contact_email text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_slug_key' and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_slug_key unique (slug);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_slug_format' and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_slug_format
      check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{1,80}$');
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_checkin_window_order' and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_checkin_window_order
      check (checkin_opens_at is null or checkin_closes_at is null or checkin_opens_at < checkin_closes_at);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_rich_content_shape' and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_rich_content_shape
      check ((programme is null or jsonb_typeof(programme) = 'array')
         and (people is null or jsonb_typeof(people) = 'array'));
  end if;
end $$;

create index if not exists events_featured_idx on public.events (event_date) where featured;

-- 2. Check-ins ---------------------------------------------------------------
create table if not exists public.event_checkins (
  event_id      uuid not null references public.events(id) on delete cascade,
  member_id     uuid not null references public.profiles(id) on delete cascade,
  checked_in_at timestamptz not null default now(),
  source        text,
  primary key (event_id, member_id)
);
create index if not exists event_checkins_recent_idx
  on public.event_checkins (event_id, checked_in_at desc);
create index if not exists event_checkins_member_idx
  on public.event_checkins (member_id);

alter table public.event_checkins enable row level security;

drop policy if exists event_checkins_select_own on public.event_checkins;
create policy event_checkins_select_own on public.event_checkins
  for select to authenticated
  using (member_id = auth.uid() or public.is_admin());

-- No insert, update or delete policies: writes go through event_check_in().
revoke all on table public.event_checkins from public, anon, authenticated;
grant select on table public.event_checkins to authenticated;

-- 3. The window ----------------------------------------------------------------
-- When check-in opens and closes for an event. Closing is exclusive.
create or replace function public.event_checkin_window(
  p_event uuid, out opens_at timestamptz, out closes_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select
    coalesce(e.checkin_opens_at,
      ((e.event_date at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata'),
    coalesce(e.checkin_closes_at,
      (((e.event_date at time zone 'Asia/Kolkata')::date + 1))::timestamp at time zone 'Asia/Kolkata')
  from public.events e
  where e.id = p_event;
$$;

-- 4. Check in -----------------------------------------------------------------
create or replace function public.event_check_in(p_event uuid, p_source text default null)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_ok     boolean;
  v_open   timestamptz;
  v_close  timestamptz;
  v_at     timestamptz;
  v_count  int;
  v_source text := nullif(left(regexp_replace(coalesce(p_source, ''), '[^A-Za-z0-9_-]', '', 'g'), 32), '');
begin
  if v_uid is null then
    raise exception 'Sign in to check in.' using errcode = '28000';
  end if;

  select coalesce(p.onboarded, false) and p.suspended_at is null and p.banned_at is null
    into v_ok
  from public.profiles p where p.id = v_uid;
  if v_ok is null then
    raise exception 'Finish your profile to check in.';
  elsif not v_ok then
    raise exception 'This account cannot check in right now.';
  end if;

  select w.opens_at, w.closes_at into v_open, v_close
  from public.event_checkin_window(p_event) w;
  if v_open is null then
    raise exception 'That event was not found.';
  end if;
  if not coalesce((select e.checkin_enabled from public.events e where e.id = p_event), false) then
    raise exception 'Check-in is not available for this event.';
  end if;

  -- Already here: answer with the original time, whatever the window says.
  select c.checked_in_at into v_at
  from public.event_checkins c
  where c.event_id = p_event and c.member_id = v_uid;

  if v_at is null then
    if now() < v_open then
      raise exception 'Check-in has not opened yet.';
    end if;
    if now() >= v_close then
      raise exception 'Check-in has closed.';
    end if;
    if not public.check_rate_limit('event_checkin:' || v_uid::text, 10, 60) then
      raise exception 'Too many tries. Please wait a minute.';
    end if;

    insert into public.event_checkins (event_id, member_id, source)
    values (p_event, v_uid, v_source)
    on conflict (event_id, member_id) do nothing
    returning checked_in_at into v_at;

    if v_at is null then
      select c.checked_in_at into v_at
      from public.event_checkins c
      where c.event_id = p_event and c.member_id = v_uid;
    end if;
  end if;

  select count(*)::int into v_count from public.event_checkins c where c.event_id = p_event;

  return jsonb_build_object('checked_in', true, 'checked_in_at', v_at, 'count', v_count);
end;
$$;

-- 5. Counts and status (public) ----------------------------------------------
create or replace function public.event_checkin_count(p_event uuid)
returns int language sql stable security definer set search_path = public
as $$
  select count(*)::int from public.event_checkins c where c.event_id = p_event;
$$;

-- Everything the event page needs in one call. "mine" is the caller's own
-- check-in time, or null (always null for a visitor).
create or replace function public.event_checkin_status(p_event uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'opens_at', w.opens_at,
    'closes_at', w.closes_at,
    'enabled', coalesce((select e.checkin_enabled from public.events e where e.id = p_event), false),
    'open', (now() >= w.opens_at and now() < w.closes_at),
    'count', (select count(*)::int from public.event_checkins c where c.event_id = p_event),
    'mine', (select c.checked_in_at from public.event_checkins c
             where c.event_id = p_event and c.member_id = auth.uid())
  )
  from public.event_checkin_window(p_event) w
  where w.opens_at is not null;
$$;

-- 6. The attendance wall (members) --------------------------------------------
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
    and coalesce((p.privacy->>'show_in_attendance')::boolean, true)
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
  order by c.checked_in_at desc
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;

-- 7. Admin attendance (with email) ----------------------------------------------
create or replace function public.admin_event_attendance(p_event uuid)
returns table (
  member_id uuid, full_name text, email text, graduation_year integer, branch text,
  user_type text, verification_status text, source text, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorised.';
  end if;
  return query
    select p.id, p.full_name::text, u.email::text, p.graduation_year::integer, p.branch::text,
           p.user_type::text, p.verification_status::text, c.source, c.checked_in_at
    from public.event_checkins c
    join public.profiles p on p.id = c.member_id
    left join auth.users u on u.id = c.member_id
    where c.event_id = p_event
    order by c.checked_in_at asc;
end;
$$;

-- 8. Member photos from the day -> the gallery --------------------------------
-- Checked-in members can post photos of the event. They live in
-- gallery_photos with source = 'member'. Admin photos stay public; member
-- photos are visible to signed-in, onboarded, non-banned members (and the
-- uploader); hidden ones only to admins.
alter table public.gallery_photos add column if not exists source text not null default 'admin';
alter table public.gallery_photos add column if not exists hidden boolean not null default false;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'gallery_photos_source_check' and conrelid = 'public.gallery_photos'::regclass
  ) then
    alter table public.gallery_photos add constraint gallery_photos_source_check
      check (source in ('admin', 'member'));
  end if;
end $$;
create index if not exists gallery_photos_event_member_idx
  on public.gallery_photos (event_id, uploaded_at desc) where source = 'member';

-- Used inside RLS: signed in, onboarded, not banned.
create or replace function public.is_onboarded_member()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and onboarded and banned_at is null
  );
$$;

drop policy if exists gallery_photos_select on public.gallery_photos;
create policy gallery_photos_select on public.gallery_photos for select
  using (
    (source = 'admin' and not hidden)
    or public.is_admin()
    or (uploaded_by = auth.uid() and auth.uid() is not null)
    or (source = 'member' and not hidden and public.is_onboarded_member())
  );

drop policy if exists gallery_photos_delete on public.gallery_photos;
create policy gallery_photos_delete on public.gallery_photos for delete
  using (public.is_admin() or (source = 'member' and uploaded_by = auth.uid() and auth.uid() is not null));

drop policy if exists gallery_photos_admin_update on public.gallery_photos;
create policy gallery_photos_admin_update on public.gallery_photos for update
  using (public.is_admin()) with check (public.is_admin());
grant update (hidden, caption) on public.gallery_photos to authenticated;

-- Storage: a member may upload only into <event_id>/<their id>/ for an event
-- they are checked in to, and delete only their own files there. The bucket
-- keeps its size and type limits.
drop policy if exists "gallery-photos member event upload" on storage.objects;
create policy "gallery-photos member event upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'gallery-photos'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (
      select 1 from public.event_checkins c
      join public.profiles p on p.id = c.member_id
      where c.member_id = auth.uid()
        and c.event_id::text = (storage.foldername(name))[1]
        and p.suspended_at is null and p.banned_at is null)
  );
drop policy if exists "gallery-photos member own delete" on storage.objects;
create policy "gallery-photos member own delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'gallery-photos'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

-- Record an uploaded photo. p_path is the medium image
-- "<event_id>/<member_id>/<uuid>.webp"; its thumbnail must sit beside it as
-- "<uuid>-thumb.webp". p_base is the storage origin the browser uploaded to
-- (a *.supabase.co project, or private.app_config 'storage_public_base').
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
  v_base := rtrim(coalesce(p_base, ''), '/');
  if v_conf is not null then
    if v_base <> rtrim(v_conf, '/') then raise exception 'Unexpected storage origin.'; end if;
  elsif v_base !~ '^https://[a-z0-9-]+\.supabase\.co$' then
    raise exception 'Unexpected storage origin.';
  end if;

  select count(*) into v_n from public.gallery_photos g
  where g.event_id = p_event and g.uploaded_by = v_uid and g.source = 'member';
  if v_n >= 10 then
    raise exception 'You have posted 10 photos for this event, which is the limit.';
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

-- 9. Who may call what (the 0031 pattern) ---------------------------------------
revoke execute on function public.event_checkin_window(uuid) from public, anon, authenticated;

revoke execute on function public.event_check_in(uuid, text) from public, anon;
grant execute on function public.event_check_in(uuid, text) to authenticated;

revoke execute on function public.event_attendance(uuid, integer) from public, anon;
grant execute on function public.event_attendance(uuid, integer) to authenticated;

revoke execute on function public.admin_event_attendance(uuid) from public, anon;
grant execute on function public.admin_event_attendance(uuid) to authenticated;

revoke execute on function public.event_checkin_count(uuid) from public;
grant execute on function public.event_checkin_count(uuid) to anon, authenticated;

revoke execute on function public.event_checkin_status(uuid) from public;
grant execute on function public.event_checkin_status(uuid) to anon, authenticated;

revoke execute on function public.event_photo_add(uuid, text, text, text) from public, anon;
grant execute on function public.event_photo_add(uuid, text, text, text) to authenticated;

-- RLS helper: answers false for a visitor.
revoke execute on function public.is_onboarded_member() from public;
grant execute on function public.is_onboarded_member() to anon, authenticated;
