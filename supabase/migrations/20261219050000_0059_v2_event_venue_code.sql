-- 0059: Alumni Day follow-ups. Venue code check-in, end time, photo
-- approval, JPEG member photos, incremental wall polling, admin walk-ins.
--
-- * events gain ends_at (when the event ends), checkin_requires_code
--   (default false, so printed posters keep working) and
--   photos_need_approval (default false: member photos start hidden until
--   an admin shows them).
-- * Venue code (security-5 CI-1 / CI-4, option 1 + 2 of §1.1): the admin
--   "Venue screen" shows a 6-character code that changes every 30 seconds
--   and stays valid for 3 minutes. Codes are derived with HMAC from a
--   per-event secret in private.event_checkin_keys, so nothing is written
--   per code. A daily PIN (stored only as a salted sha256, valid on the IST
--   day it was set) is the fallback when the screen is down.
-- * event_check_in(p_event, p_source, p_code): the source is no longer
--   trusted from the client. 'venue' when the code or PIN is valid, 'self'
--   otherwise. An existing 'self' check-in is upgraded to 'venue' when the
--   member later scans the screen. p_source is accepted and ignored, so
--   pages still running the old client keep working.
-- * event_attendance gains p_since, so the wall polls only newer rows.
-- * event_photo_add accepts .jpg as well as .webp (Safari cannot encode
--   WebP), and honours photos_need_approval.
-- * admin_event_checkin_add / admin_event_checkin_remove: walk-ins and
--   wrong check-ins, both written to admin_audit_log.
--
-- Copies the latest definitions from 0052 (no later migration redefines
-- these functions). Idempotent: safe to run more than once.

create extension if not exists pgcrypto with schema extensions;

-- 1. Events -------------------------------------------------------------------
alter table public.events add column if not exists ends_at timestamptz;
alter table public.events add column if not exists checkin_requires_code boolean not null default false;
alter table public.events add column if not exists photos_need_approval boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_ends_after_start' and conrelid = 'public.events'::regclass
  ) then
    alter table public.events add constraint events_ends_after_start
      check (ends_at is null or ends_at > event_date) not valid;
  end if;
end $$;

-- 2. Per-event secret and fallback PIN (private: no API access) ---------------
create schema if not exists private;
create table if not exists private.event_checkin_keys (
  event_id   uuid primary key references public.events(id) on delete cascade,
  secret     bytea not null default extensions.gen_random_bytes(32),
  pin_hash   text,
  pin_day    date,
  updated_at timestamptz not null default now()
);
revoke all on table private.event_checkin_keys from public, anon, authenticated;

-- The code for one 30-second step. Unambiguous alphabet (no 0/O, 1/I/L).
create or replace function private.event_checkin_code(p_event uuid, p_step bigint)
returns text language sql stable security definer set search_path = public
as $$
  select string_agg(
           substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (get_byte(x.h, g.i) % 31) + 1, 1),
           '' order by g.i)
  from (
    select extensions.hmac(convert_to(p_event::text || ':' || p_step::text, 'UTF8'), k.secret, 'sha256') as h
    from private.event_checkin_keys k
    where k.event_id = p_event
  ) x
  cross join generate_series(0, 5) as g(i);
$$;

-- True when p_code is one of the last six step codes (3 minutes), or today's PIN.
create or replace function private.event_checkin_code_ok(p_event uuid, p_code text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_step bigint := floor(extract(epoch from now()) / 30)::bigint;
begin
  if length(v_code) < 4 or length(v_code) > 12 then
    return false;
  end if;
  if length(v_code) = 6 and exists (
    select 1 from generate_series(v_step - 5, v_step) s
    where private.event_checkin_code(p_event, s) = v_code
  ) then
    return true;
  end if;
  return exists (
    select 1 from private.event_checkin_keys k
    where k.event_id = p_event
      and k.pin_hash is not null
      and k.pin_day = (now() at time zone 'Asia/Kolkata')::date
      and k.pin_hash = encode(extensions.digest(convert_to(p_event::text || ':' || v_code, 'UTF8'), 'sha256'), 'hex')
  );
end;
$$;

revoke all on function private.event_checkin_code(uuid, bigint) from public, anon, authenticated;
revoke all on function private.event_checkin_code_ok(uuid, text) from public, anon, authenticated;

-- 3. The venue screen (admins) --------------------------------------------------
create or replace function public.event_checkin_display_code(p_event uuid)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_step bigint := floor(extract(epoch from now()) / 30)::bigint;
begin
  if not public.is_admin() then
    raise exception 'Not authorised.';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event) then
    raise exception 'That event was not found.';
  end if;
  insert into private.event_checkin_keys (event_id) values (p_event)
  on conflict (event_id) do nothing;
  return jsonb_build_object(
    'code', private.event_checkin_code(p_event, v_step),
    'step_ends_at', to_timestamp((v_step + 1) * 30),
    'valid_until', to_timestamp((v_step + 6) * 30),
    'server_now', now(),
    'pin_set', exists (
      select 1 from private.event_checkin_keys k
      where k.event_id = p_event and k.pin_hash is not null
        and k.pin_day = (now() at time zone 'Asia/Kolkata')::date)
  );
end;
$$;

-- Today's fallback PIN. Empty clears it. Only a salted hash is kept.
create or replace function public.event_set_checkin_pin(p_event uuid, p_pin text)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_pin text := upper(regexp_replace(coalesce(p_pin, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not public.is_admin() then
    raise exception 'Not authorised.';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event) then
    raise exception 'That event was not found.';
  end if;
  if v_pin = '' then
    update private.event_checkin_keys
      set pin_hash = null, pin_day = null, updated_at = now()
      where event_id = p_event;
    insert into public.admin_audit_log (admin_id, action, target)
      values (auth.uid(), 'event_checkin_pin_cleared', p_event::text);
    return jsonb_build_object('pin_set', false);
  end if;
  if length(v_pin) < 4 or length(v_pin) > 12 then
    raise exception 'A PIN is 4 to 12 letters or numbers.';
  end if;
  insert into private.event_checkin_keys (event_id, pin_hash, pin_day)
  values (p_event,
          encode(extensions.digest(convert_to(p_event::text || ':' || v_pin, 'UTF8'), 'sha256'), 'hex'),
          (now() at time zone 'Asia/Kolkata')::date)
  on conflict (event_id) do update
    set pin_hash = excluded.pin_hash, pin_day = excluded.pin_day, updated_at = now();
  insert into public.admin_audit_log (admin_id, action, target)
    values (auth.uid(), 'event_checkin_pin_set', p_event::text);
  return jsonb_build_object('pin_set', true);
end;
$$;

-- 4. Check in (replaces 0052's two-argument version) ---------------------------
drop function if exists public.event_check_in(uuid, text);
create or replace function public.event_check_in(
  p_event uuid, p_source text default null, p_code text default null)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_ok      boolean;
  v_open    timestamptz;
  v_close   timestamptz;
  v_at      timestamptz;
  v_src     text;
  v_count   int;
  v_req     boolean;
  v_present boolean := false;
  v_tried   boolean := nullif(btrim(coalesce(p_code, '')), '') is not null;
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
  select coalesce(e.checkin_enabled, false), coalesce(e.checkin_requires_code, false)
    into v_ok, v_req
  from public.events e where e.id = p_event;
  if not v_ok then
    raise exception 'Check-in is not available for this event.';
  end if;

  if v_tried then
    if not public.check_rate_limit('event_checkin_code:' || v_uid::text, 10, 60) then
      raise exception 'Too many tries. Please wait a minute.';
    end if;
    v_present := private.event_checkin_code_ok(p_event, p_code);
  end if;

  -- Already here: answer with the original time, whatever the window says.
  -- A later valid venue code upgrades a check-in made from anywhere.
  select c.checked_in_at, c.source into v_at, v_src
  from public.event_checkins c
  where c.event_id = p_event and c.member_id = v_uid;

  if v_at is not null then
    if v_present and coalesce(v_src, '') not in ('venue', 'staff') then
      update public.event_checkins set source = 'venue'
        where event_id = p_event and member_id = v_uid;
      v_src := 'venue';
    end if;
  else
    if now() < v_open then
      raise exception 'Check-in has not opened yet.';
    end if;
    if now() >= v_close then
      raise exception 'Check-in has closed.';
    end if;
    if v_req and not v_present then
      if v_tried then
        raise exception 'That code has expired or is not right. Scan the screen at the venue again.'
          using hint = 'code_invalid';
      end if;
      raise exception 'Scan the code on the screen at the venue to check in.'
        using hint = 'code_required';
    end if;
    if not public.check_rate_limit('event_checkin:' || v_uid::text, 10, 60) then
      raise exception 'Too many tries. Please wait a minute.';
    end if;

    v_src := case when v_present then 'venue' else 'self' end;
    insert into public.event_checkins (event_id, member_id, source)
    values (p_event, v_uid, v_src)
    on conflict (event_id, member_id) do nothing
    returning checked_in_at into v_at;

    if v_at is null then
      select c.checked_in_at, c.source into v_at, v_src
      from public.event_checkins c
      where c.event_id = p_event and c.member_id = v_uid;
    end if;
  end if;

  select count(*)::int into v_count from public.event_checkins c where c.event_id = p_event;

  return jsonb_build_object(
    'checked_in', true, 'checked_in_at', v_at, 'count', v_count,
    'source', v_src, 'code_ok', v_present, 'code_tried', v_tried);
end;
$$;

-- 5. Status: also says whether a venue code is needed --------------------------
create or replace function public.event_checkin_status(p_event uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'opens_at', w.opens_at,
    'closes_at', w.closes_at,
    'enabled', coalesce((select e.checkin_enabled from public.events e where e.id = p_event), false),
    'requires_code', coalesce((select e.checkin_requires_code from public.events e where e.id = p_event), false),
    'open', (now() >= w.opens_at and now() < w.closes_at),
    'count', (select count(*)::int from public.event_checkins c where c.event_id = p_event),
    'mine', (select c.checked_in_at from public.event_checkins c
             where c.event_id = p_event and c.member_id = auth.uid())
  )
  from public.event_checkin_window(p_event) w
  where w.opens_at is not null;
$$;

-- 6. The attendance wall, with p_since for incremental polling -----------------
drop function if exists public.event_attendance(uuid, integer);
create or replace function public.event_attendance(
  p_event uuid, p_limit int default 500, p_since timestamptz default null)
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
    and (p_since is null or c.checked_in_at > p_since)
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

-- 7. Admin: walk-in and remove, both logged -------------------------------------
create or replace function public.admin_event_checkin_add(p_event uuid, p_member uuid)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'Not authorised.';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event) then
    raise exception 'That event was not found.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_member) then
    raise exception 'That member was not found.';
  end if;
  insert into public.event_checkins (event_id, member_id, source)
  values (p_event, p_member, 'staff')
  on conflict (event_id, member_id) do nothing
  returning checked_in_at into v_at;
  if v_at is null then
    return jsonb_build_object('added', false);
  end if;
  insert into public.admin_audit_log (admin_id, action, target)
    values (auth.uid(), 'event_checkin_add', p_event::text || ':' || p_member::text);
  return jsonb_build_object('added', true, 'checked_in_at', v_at);
end;
$$;

create or replace function public.admin_event_checkin_remove(p_event uuid, p_member uuid)
returns jsonb language plpgsql volatile security definer set search_path = public
as $$
declare
  v_n int;
begin
  if not public.is_admin() then
    raise exception 'Not authorised.';
  end if;
  delete from public.event_checkins c where c.event_id = p_event and c.member_id = p_member;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.admin_audit_log (admin_id, action, target)
      values (auth.uid(), 'event_checkin_remove', p_event::text || ':' || p_member::text);
  end if;
  return jsonb_build_object('removed', v_n > 0);
end;
$$;

-- 8. Member photos: .webp or .jpg, and pre-approval -----------------------------
create or replace function public.event_photo_add(
  p_event uuid, p_path text, p_caption text default null, p_base text default null)
returns uuid language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_ok     boolean;
  v_base   text;
  v_conf   text;
  v_thumb  text;
  v_n      int;
  v_id     uuid;
  v_hidden boolean;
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
     or p_path !~ ('^' || p_event::text || '/' || v_uid::text || '/[0-9a-f-]{36}\.(webp|jpg)$') then
    raise exception 'That upload path is not allowed.';
  end if;
  v_thumb := regexp_replace(p_path, '\.(webp|jpg)$', '-thumb.\1');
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

  select coalesce(e.photos_need_approval, false) into v_hidden from public.events e where e.id = p_event;

  insert into public.gallery_photos (image_url, thumbnail_url, caption, uploaded_by, event_id, source, hidden)
  values (
    v_base || '/storage/v1/object/public/gallery-photos/' || p_path,
    v_base || '/storage/v1/object/public/gallery-photos/' || v_thumb,
    nullif(left(btrim(coalesce(p_caption, '')), 200), ''),
    v_uid, p_event, 'member', coalesce(v_hidden, false))
  returning id into v_id;
  return v_id;
end;
$$;

-- 9. Who may call what (the 0031 pattern) ----------------------------------------
revoke execute on function public.event_check_in(uuid, text, text) from public, anon;
grant execute on function public.event_check_in(uuid, text, text) to authenticated;

revoke execute on function public.event_checkin_status(uuid) from public;
grant execute on function public.event_checkin_status(uuid) to anon, authenticated;

revoke execute on function public.event_attendance(uuid, integer, timestamptz) from public, anon;
grant execute on function public.event_attendance(uuid, integer, timestamptz) to authenticated;

revoke execute on function public.event_checkin_display_code(uuid) from public, anon;
grant execute on function public.event_checkin_display_code(uuid) to authenticated;

revoke execute on function public.event_set_checkin_pin(uuid, text) from public, anon;
grant execute on function public.event_set_checkin_pin(uuid, text) to authenticated;

revoke execute on function public.admin_event_checkin_add(uuid, uuid) from public, anon;
grant execute on function public.admin_event_checkin_add(uuid, uuid) to authenticated;

revoke execute on function public.admin_event_checkin_remove(uuid, uuid) from public, anon;
grant execute on function public.admin_event_checkin_remove(uuid, uuid) to authenticated;

revoke execute on function public.event_photo_add(uuid, text, text, text) from public, anon;
grant execute on function public.event_photo_add(uuid, text, text, text) to authenticated;
