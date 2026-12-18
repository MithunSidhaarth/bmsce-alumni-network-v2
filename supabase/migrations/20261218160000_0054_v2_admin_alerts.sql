-- 0054: admin alerts. Every current admin (role = 'admin', not suspended) hears
-- about the things that need an admin: sign-ups, members ready for review,
-- verification decisions made by a colleague, reports, bans and suspensions,
-- role changes, chapter requests nobody can approve, failed jobs, the daily
-- graduation run, check-in milestones and photos posted to events.
--
-- Delivery, per admin and per category (admin_alert_prefs):
--   'inapp'  in-app notification only
--   'push'   in-app + push (the existing push outbox, 0035)
--   'email'  in-app + push + email (default)
-- Email is batched: one digest per admin at most every ten minutes, sent by
-- the app server (src/lib/adminAlerts.ts) through admin_alerts_claim().
-- Security alerts (role changes, bans) always email, at once, on their own.
--
-- Every alert carries a dedupe key, so the same event never alerts the same
-- admin twice. Bursts (more than 20 sign-ups, decisions or event photos in ten
-- minutes) collapse into one rolling notification per admin that updates in
-- place. Check-ins alert at milestones only; graduations as one daily summary.
--
-- Every trigger here is AFTER and swallows its own errors (raise warning):
-- an alert must never block a sign-up, a check-in or an admin action.
--
-- Idempotent. Requires 0024, 0035, 0041, 0046, 0052 and 0053.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.admin_alert_prefs (
  admin_id     uuid primary key references public.profiles(id) on delete cascade,
  signups      text not null default 'email' check (signups in ('inapp', 'push', 'email')),
  verification text not null default 'email' check (verification in ('inapp', 'push', 'email')),
  decisions    text not null default 'email' check (decisions in ('inapp', 'push', 'email')),
  safety       text not null default 'email' check (safety in ('inapp', 'push', 'email')),
  events       text not null default 'email' check (events in ('inapp', 'push', 'email')),
  system       text not null default 'email' check (system in ('inapp', 'push', 'email')),
  updated_at   timestamptz not null default now()
);
alter table public.admin_alert_prefs enable row level security;
drop policy if exists admin_alert_prefs_select on public.admin_alert_prefs;
create policy admin_alert_prefs_select on public.admin_alert_prefs
  for select to authenticated using (admin_id = auth.uid() and public.is_admin());
drop policy if exists admin_alert_prefs_insert on public.admin_alert_prefs;
create policy admin_alert_prefs_insert on public.admin_alert_prefs
  for insert to authenticated with check (admin_id = auth.uid() and public.is_admin());
drop policy if exists admin_alert_prefs_update on public.admin_alert_prefs;
create policy admin_alert_prefs_update on public.admin_alert_prefs
  for update to authenticated
  using (admin_id = auth.uid() and public.is_admin())
  with check (admin_id = auth.uid() and public.is_admin());
revoke all on table public.admin_alert_prefs from anon;
revoke delete on table public.admin_alert_prefs from authenticated;
grant select, insert, update on table public.admin_alert_prefs to authenticated;

-- Which admin has already been told about which event, and the notification
-- that told them (a rolling alert updates that row).
create table if not exists private.admin_alert_keys (
  admin_id        uuid not null references public.profiles(id) on delete cascade,
  dedupe_key      text not null,
  notification_id bigint,
  created_at      timestamptz not null default now(),
  primary key (admin_id, dedupe_key)
);
alter table private.admin_alert_keys enable row level security;
create index if not exists admin_alert_keys_created_idx on private.admin_alert_keys (created_at);

-- Per-minute counters for burst detection.
create table if not exists private.admin_alert_ticks (
  key    text not null,
  minute timestamptz not null,
  n      integer not null default 0,
  primary key (key, minute)
);
alter table private.admin_alert_ticks enable row level security;

-- Email waiting to go out. A rolling alert keeps one row per dedupe key.
create table if not exists private.admin_email_outbox (
  id         bigint generated always as identity primary key,
  admin_id   uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  category   text not null,
  title      text not null,
  body       text,
  link       text,
  urgent     boolean not null default false,
  dedupe_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.admin_email_outbox enable row level security;
create unique index if not exists admin_email_outbox_key on private.admin_email_outbox (admin_id, dedupe_key);
create index if not exists admin_email_outbox_admin_idx on private.admin_email_outbox (admin_id, id);

create table if not exists private.admin_email_log (
  admin_id       uuid primary key references public.profiles(id) on delete cascade,
  last_digest_at timestamptz not null default now()
);
alter table private.admin_email_log enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Core: deliver one alert to every admin
-- ---------------------------------------------------------------------------
create or replace function private.admin_alert_category(p_kind text)
returns text language sql immutable set search_path = public
as $$
  select case
    when p_kind in ('signup', 'signup_burst') then 'signups'
    when p_kind in ('verify_submitted') then 'verification'
    when p_kind in ('verify_decision', 'verify_decision_burst') then 'decisions'
    when p_kind in ('report', 'message_report', 'ban', 'suspension', 'role_change') then 'safety'
    when p_kind in ('checkin_milestone', 'event_photo', 'event_photo_burst') then 'events'
    when p_kind in ('chapter_request', 'ig_failed', 'digest_failed', 'graduation_summary') then 'system'
    else null
  end;
$$;

-- Add one to a burst counter and return how many in the last ten minutes.
create or replace function private.admin_alert_tick(p_key text)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  m timestamptz := date_trunc('minute', now());
  total integer;
begin
  insert into private.admin_alert_ticks (key, minute, n) values (p_key, m, 1)
  on conflict (key, minute) do update set n = private.admin_alert_ticks.n + 1;
  select coalesce(sum(t.n), 0)::int into total
    from private.admin_alert_ticks t
   where t.key = p_key and t.minute > m - interval '10 minutes';
  -- Keep the table small.
  if random() < 0.02 then
    delete from private.admin_alert_ticks t where t.minute < now() - interval '1 day';
    delete from private.admin_alert_keys k where k.created_at < now() - interval '90 days';
  end if;
  return total;
end;
$$;

-- The ten-minute window a burst belongs to, as text for a dedupe key.
create or replace function private.admin_alert_bucket()
returns text language sql stable set search_path = public
as $$
  select to_char(date_bin('10 minutes', now(), timestamptz '2000-01-01 00:00+00') at time zone 'UTC', 'YYYYMMDDHH24MI');
$$;

create or replace function private.admin_alert_deliver(
  p_kind text, p_title text, p_body text, p_link text, p_subject uuid,
  p_dedupe text, p_rollup boolean, p_actor uuid
) returns void language plpgsql security definer set search_path = public
as $$
declare
  cat text := private.admin_alert_category(p_kind);
  is_security boolean := p_kind in ('role_change', 'ban');
  ntype text;
  a record;
  lvl text;
  existing bigint;
  nid bigint;
  t text := left(regexp_replace(coalesce(p_title, ''), '[\r\n]+', ' ', 'g'), 200);
  b text := left(p_body, 280);
begin
  if cat is null or t = '' then return; end if;
  ntype := case when is_security then 'admin_security' else 'admin_' || cat end;
  if p_dedupe is not null then
    perform pg_advisory_xact_lock(hashtext('admin_alert:' || p_dedupe));
  end if;

  for a in
    select p.id from public.profiles p where p.role = 'admin' and p.suspended_at is null
  loop
    -- Admins are not told about their own actions, except security alerts.
    if p_actor is not null and a.id = p_actor and not is_security then continue; end if;

    select case cat
             when 'signups' then x.signups
             when 'verification' then x.verification
             when 'decisions' then x.decisions
             when 'safety' then x.safety
             when 'events' then x.events
             else x.system
           end
      into lvl
      from public.admin_alert_prefs x where x.admin_id = a.id;
    lvl := coalesce(lvl, 'email');
    if is_security then lvl := 'email'; end if;

    if p_dedupe is not null then
      existing := null;
      select k.notification_id into existing
        from private.admin_alert_keys k where k.admin_id = a.id and k.dedupe_key = p_dedupe;
      if found then
        if not p_rollup then continue; end if;
        -- Rolling alert: refresh it in place and bring it back to the top.
        update public.notifications
           set title = t, body = b, link = p_link, read_at = null, created_at = now()
         where id = existing and user_id = a.id;
        if found then
          if lvl = 'email' then
            insert into private.admin_email_outbox (admin_id, kind, category, title, body, link, urgent, dedupe_key)
            values (a.id, p_kind, cat, t, b, p_link, false, p_dedupe)
            on conflict (admin_id, dedupe_key) do update
              set title = excluded.title, body = excluded.body, link = excluded.link, updated_at = now();
          end if;
          continue;
        end if;
        -- The admin deleted it: start a fresh one below.
        delete from private.admin_alert_keys k where k.admin_id = a.id and k.dedupe_key = p_dedupe;
      end if;
    end if;

    insert into public.notifications (user_id, type, actor_id, title, body, link)
    values (a.id, ntype, p_actor, t, b, p_link)
    returning id into nid;

    if p_dedupe is not null then
      insert into private.admin_alert_keys (admin_id, dedupe_key, notification_id)
      values (a.id, p_dedupe, nid)
      on conflict (admin_id, dedupe_key) do update set notification_id = excluded.notification_id;
    end if;

    if lvl in ('push', 'email')
       and exists (select 1 from public.push_subscriptions s where s.user_id = a.id) then
      insert into private.push_outbox (user_id, title, body, link)
      values (a.id, t, b, p_link);
    end if;

    if lvl = 'email' then
      if p_dedupe is null then
        insert into private.admin_email_outbox (admin_id, kind, category, title, body, link, urgent)
        values (a.id, p_kind, cat, t, b, p_link, is_security);
      else
        insert into private.admin_email_outbox (admin_id, kind, category, title, body, link, urgent, dedupe_key)
        values (a.id, p_kind, cat, t, b, p_link, is_security, p_dedupe)
        on conflict (admin_id, dedupe_key) do update
          set title = excluded.title, body = excluded.body, link = excluded.link, updated_at = now();
      end if;
    end if;
  end loop;
end;
$$;

-- The entry point every trigger uses. The actor is whoever is signed in.
create or replace function private.notify_admins(
  kind text, title text, body text, link text, subject_id uuid, dedupe_key text
) returns void language plpgsql security definer set search_path = public
as $$
begin
  perform private.admin_alert_deliver(kind, title, body, link, subject_id, dedupe_key, false, auth.uid());
end;
$$;

-- A rolling alert: one per dedupe key and admin, updated in place.
create or replace function private.notify_admins_rollup(
  kind text, title text, body text, link text, dedupe_key text
) returns void language plpgsql security definer set search_path = public
as $$
begin
  perform private.admin_alert_deliver(kind, title, body, link, null, dedupe_key, true, null);
end;
$$;

-- Admin alerts choose their own push (per preference above), so the generic
-- push trigger from 0035 leaves them alone. Same body otherwise.
create or replace function public.notifications_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.type like 'admin\_%' then return new; end if;
  if exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id) then
    insert into private.push_outbox (user_id, title, body, link)
    values (new.user_id, new.title, new.body, new.link);
  end if;
  return new;
end;
$$;

-- Display name for an alert: the name, else the sign-in email.
create or replace function private.admin_alert_who(p_id uuid)
returns text language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select nullif(trim(p.full_name), '') from public.profiles p where p.id = p_id),
    (select u.email::text from auth.users u where u.id = p_id),
    'Someone'
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Triggers on profiles: sign-ups, verification, decisions, roles, bans
-- ---------------------------------------------------------------------------
create or replace function public.admin_alert_profile_insert()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text;
  who text;
  college boolean;
  recent integer;
begin
  begin
    -- Imported alumni (invited) are not sign-ups; neither are rows with no
    -- sign-in account behind them.
    if new.verification_status = 'invited' then return new; end if;
    select lower(u.email) into em from auth.users u where u.id = new.id;
    if not found then return new; end if;
    who := coalesce(nullif(trim(new.full_name), ''), em, 'Someone');
    college := coalesce(em, '') like '%@bmsce.ac.in';

    if new.role = 'admin' then
      perform private.admin_alert_deliver(
        'role_change', who || ' signed up as an admin',
        'Their email is on the bootstrap admin list (private.app_config), so they became an admin on sign-up.',
        '/admin/members', new.id, 'role:' || new.id::text || ':bootstrap', false, null);
      return new;
    end if;

    recent := private.admin_alert_tick('signup');
    if recent > 20 then
      perform private.notify_admins_rollup(
        'signup_burst',
        recent || ' new sign-ups in the last 10 minutes',
        'Latest: ' || who || '. The verification queue has everyone waiting.',
        '/admin/review',
        'signup-burst:' || private.admin_alert_bucket());
    else
      perform private.notify_admins(
        'signup',
        'New sign-up: ' || who || ' (' || coalesce(new.user_type, 'alumni') || ', '
          || case when college then 'college email' else 'not a college email' end || ')',
        case when new.verification_status = 'verified'
             then 'Verified automatically.'
             else 'Waiting for verification.' end,
        '/admin/review', new.id, 'signup:' || new.id::text);
    end if;
  exception when others then
    raise warning 'admin_alert_profile_insert: %', sqlerrm;
  end;
  return new;
end;
$$;

create or replace function public.admin_alert_profile_update()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  who text;
  actor text;
  how text;
  recent integer;
begin
  begin
    who := coalesce(nullif(trim(new.full_name), ''), private.admin_alert_who(new.id));
    actor := case when auth.uid() is null then 'the system' else private.admin_alert_who(auth.uid()) end;

    -- Ready to review: LinkedIn linked or a document sent (0053).
    if new.verification_submitted_at is not null
       and new.verification_submitted_at is distinct from old.verification_submitted_at
       and new.verification_status in ('unverified', 'rejected') then
      perform private.notify_admins(
        'verify_submitted',
        who || ' sent ' || case when new.verification_method = 'linkedin' then 'LinkedIn' else 'a document' end
          || ' — ready to review',
        coalesce(new.user_type, 'alumni') || coalesce(', class of ' || new.graduation_year::text, ''),
        '/admin/review', new.id,
        'verify:' || new.id::text || ':' || extract(epoch from new.verification_submitted_at)::bigint::text);
    end if;

    -- A decision. Informational: the other admins see a colleague's call.
    if new.verification_status is distinct from old.verification_status
       and new.verification_status in ('verified', 'rejected')
       and old.verification_status <> 'invited' then
      how := case
        when new.verification_method = 'linkedin' then 'LinkedIn'
        when new.verification_method = 'document' then 'document'
        else 'no proof sent'
      end;
      recent := private.admin_alert_tick('decision:' || coalesce(auth.uid()::text, 'system'));
      if recent > 20 then
        perform private.notify_admins_rollup(
          'verify_decision_burst',
          actor || ' made ' || recent || ' verification decisions in the last 10 minutes',
          'Latest: ' || who || ' ' || new.verification_status || '.',
          '/admin/review?tab=verified',
          'decision-burst:' || coalesce(auth.uid()::text, 'system') || ':' || private.admin_alert_bucket());
      else
        perform private.notify_admins(
          'verify_decision',
          who || ' was ' || new.verification_status || ' by ' || actor,
          'Method: ' || how || '.',
          '/admin/review?tab=' || new.verification_status, new.id,
          'decision:' || new.id::text || ':' || new.verification_status || ':' || extract(epoch from now())::bigint::text);
      end if;
    end if;

    -- Security: someone made or removed as admin. Always emails, at once.
    if new.role is distinct from old.role then
      perform private.admin_alert_deliver(
        'role_change',
        case when new.role = 'admin' then who || ' was made an admin by ' || actor
             else who || ' was removed as an admin by ' || actor end,
        'If this was not expected, check the admin audit log and the members list now.',
        '/admin/members', new.id,
        'role:' || new.id::text || ':' || new.role || ':' || extract(epoch from now())::bigint::text,
        false, auth.uid());
    end if;

    -- Ban (also sets suspended_at, 0041) or a plain suspension.
    if new.banned_at is not null and old.banned_at is null then
      perform private.admin_alert_deliver(
        'ban', who || ' was banned by ' || actor,
        coalesce('Reason: ' || nullif(trim(new.banned_reason), ''), 'No reason recorded.'),
        '/admin/members', new.id,
        'ban:' || new.id::text || ':' || extract(epoch from new.banned_at)::bigint::text,
        false, auth.uid());
    elsif new.suspended_at is not null and old.suspended_at is null and new.banned_at is null then
      perform private.notify_admins(
        'suspension', who || ' was suspended by ' || actor, null,
        '/admin/members', new.id,
        'suspend:' || new.id::text || ':' || extract(epoch from new.suspended_at)::bigint::text);
    end if;
  exception when others then
    raise warning 'admin_alert_profile_update: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists admin_alert_profile_insert on public.profiles;
create trigger admin_alert_profile_insert
  after insert on public.profiles
  for each row execute function public.admin_alert_profile_insert();

drop trigger if exists admin_alert_profile_update on public.profiles;
create trigger admin_alert_profile_update
  after update of verification_submitted_at, verification_status, role, banned_at, suspended_at on public.profiles
  for each row execute function public.admin_alert_profile_update();

-- Another document from someone who already sent one (the first one sets
-- verification_submitted_at and is covered above). This trigger fires before
-- 0053's verification_documents_submitted (triggers run in name order).
create or replace function public.admin_alert_verification_document()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  p public.profiles%rowtype;
begin
  begin
    select * into p from public.profiles where id = new.member_id;
    if not found or p.verification_submitted_at is null
       or p.verification_status not in ('unverified', 'rejected') then
      return new;
    end if;
    perform private.notify_admins(
      'verify_submitted',
      coalesce(nullif(trim(p.full_name), ''), private.admin_alert_who(p.id)) || ' sent a document — ready to review',
      'Another file: ' || new.file_name,
      '/admin/review', p.id,
      'verify-doc:' || p.id::text || ':' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24'));
  exception when others then
    raise warning 'admin_alert_verification_document: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists verification_documents_admin_alert on public.verification_documents;
create trigger verification_documents_admin_alert
  after insert on public.verification_documents
  for each row execute function public.admin_alert_verification_document();

-- ---------------------------------------------------------------------------
-- 4. Everything else that matters
-- ---------------------------------------------------------------------------
-- Reports, including direct-message reports (0041).
create or replace function public.admin_alert_report()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    perform private.notify_admins(
      case when new.message_id is not null then 'message_report' else 'report' end,
      case when new.message_id is not null then 'A message was reported'
           else 'New report: ' || replace(new.target_type, '_', ' ') end
        || ' (by ' || coalesce(private.admin_alert_who(new.reporter_id), 'a member') || ')',
      coalesce('Reason: ' || nullif(trim(new.reason), ''), 'No reason given.'),
      '/admin/reports', new.id, 'report:' || new.id::text);
  exception when others then
    raise warning 'admin_alert_report: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_report on public.reports;
create trigger admin_alert_report
  after insert on public.reports
  for each row execute function public.admin_alert_report();

-- A request to join a chapter that has no active lead to approve it.
create or replace function public.admin_alert_chapter_request()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  cname text;
begin
  begin
    if new.status <> 'pending' then return new; end if;
    if exists (select 1 from public.chapter_members m
                where m.chapter_id = new.chapter_id and m.role = 'lead' and m.status = 'active') then
      return new;
    end if;
    select c.name into cname from public.chapters c where c.id = new.chapter_id;
    perform private.notify_admins(
      'chapter_request',
      private.admin_alert_who(new.profile_id) || ' asked to join ' || coalesce(cname, 'a chapter'),
      'This chapter has no lead, so an admin needs to approve it.',
      '/admin/chapters', new.profile_id,
      'chapter:' || new.chapter_id::text || ':' || new.profile_id::text);
  exception when others then
    raise warning 'admin_alert_chapter_request: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_chapter_request on public.chapter_members;
create trigger admin_alert_chapter_request
  after insert on public.chapter_members
  for each row execute function public.admin_alert_chapter_request();

-- Instagram sync failed.
create or replace function public.admin_alert_ig_failed()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    if new.status = 'failed' then
      perform private.notify_admins(
        'ig_failed', 'Instagram sync failed',
        coalesce(left(new.error, 200), 'No error message recorded.'),
        '/admin/instagram', null, 'ig:' || new.id::text);
    end if;
  exception when others then
    raise warning 'admin_alert_ig_failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_ig_failed on public.ig_sync_runs;
create trigger admin_alert_ig_failed
  after insert or update of status on public.ig_sync_runs
  for each row execute function public.admin_alert_ig_failed();

-- An email digest failed to send.
create or replace function public.admin_alert_digest_failed()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    if new.status = 'failed' and (tg_op = 'INSERT' or old.status is distinct from 'failed') then
      perform private.notify_admins(
        'digest_failed', 'Email digest failed: ' || new.subject,
        coalesce(left(new.last_error, 200), 'No error message recorded.'),
        '/admin/digests', null,
        'digest:' || new.id::text || ':' || extract(epoch from now())::bigint::text);
    end if;
  exception when others then
    raise warning 'admin_alert_digest_failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_digest_failed on public.newsletter_digests;
create trigger admin_alert_digest_failed
  after insert or update of status on public.newsletter_digests
  for each row execute function public.admin_alert_digest_failed();

-- Automatic graduations: one rolling summary per day, not one per person.
create or replace function public.admin_alert_graduation()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  n integer;
begin
  begin
    if new.reason <> 'auto_graduation' then return new; end if;
    select count(*)::int into n from public.membership_events e
     where e.reason = 'auto_graduation' and e.created_at >= day_start;
    perform private.notify_admins_rollup(
      'graduation_summary',
      n || case when n = 1 then ' student' else ' students' end || ' moved to alumni today',
      'The daily student-to-alumni run. Latest: ' || private.admin_alert_who(new.profile_id) || '.',
      '/admin/lifecycle',
      'graduation:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'));
  exception when others then
    raise warning 'admin_alert_graduation: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_graduation on public.membership_events;
create trigger admin_alert_graduation
  after insert on public.membership_events
  for each row execute function public.admin_alert_graduation();

-- Check-in milestones: the 1st, 50th, 100th and every 100 after.
create or replace function public.admin_alert_checkin()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  n integer;
  etitle text;
begin
  begin
    select count(*)::int into n from public.event_checkins c where c.event_id = new.event_id;
    if not (n = 1 or n = 50 or (n >= 100 and n % 100 = 0)) then return new; end if;
    select e.title into etitle from public.events e where e.id = new.event_id;
    perform private.admin_alert_deliver(
      'checkin_milestone',
      coalesce(etitle, 'Event') || ': ' || case when n = 1 then 'first check-in' else n || ' people checked in' end,
      case when n = 1 then private.admin_alert_who(new.member_id) || ' is the first one here.' else null end,
      '/admin/events/' || new.event_id::text || '/attendance', new.event_id,
      'checkin:' || new.event_id::text || ':' || n, false, null);
  exception when others then
    raise warning 'admin_alert_checkin: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_checkin on public.event_checkins;
create trigger admin_alert_checkin
  after insert on public.event_checkins
  for each row execute function public.admin_alert_checkin();

-- A member posted photos to an event: admins may want to moderate.
create or replace function public.admin_alert_event_photo()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  etitle text;
  recent integer;
  author text;
begin
  begin
    if new.event_id is null or cardinality(new.media) = 0 then return new; end if;
    select e.title into etitle from public.events e where e.id = new.event_id;
    author := private.admin_alert_who(new.author_id);
    recent := private.admin_alert_tick('photo:' || new.event_id::text);
    if recent > 20 then
      perform private.notify_admins_rollup(
        'event_photo_burst',
        recent || ' photo posts on ' || coalesce(etitle, 'an event') || ' in the last 10 minutes',
        'Latest from ' || author || '. Review them in Posts and replies.',
        '/admin/moderation',
        'photo-burst:' || new.event_id::text || ':' || private.admin_alert_bucket());
    else
      perform private.notify_admins(
        'event_photo',
        author || ' posted ' || cardinality(new.media)
          || case when cardinality(new.media) = 1 then ' photo' else ' photos' end
          || ' to ' || coalesce(etitle, 'an event'),
        left(new.body, 140),
        '/community/' || new.id::text, new.author_id, 'photo:' || new.id::text);
    end if;
  exception when others then
    raise warning 'admin_alert_event_photo: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists admin_alert_event_photo on public.posts;
create trigger admin_alert_event_photo
  after insert on public.posts
  for each row execute function public.admin_alert_event_photo();

-- ---------------------------------------------------------------------------
-- 5. Email: the app server collects what is due with the server secret.
--    Security alerts are always due. Everything else is due for an admin at
--    most once every ten minutes, so each admin gets one digest per run.
-- ---------------------------------------------------------------------------
create or replace function public.admin_alerts_claim(p_secret text, p_limit integer default 300)
returns table (
  admin uuid, email text, admin_name text, alert_kind text, alert_category text,
  alert_title text, alert_body text, alert_link text, alert_urgent boolean, alert_at timestamptz
)
language plpgsql security definer set search_path = public
as $$
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  delete from private.admin_email_outbox o where o.created_at < now() - interval '3 days';
  return query
  with due_admins as (
    select distinct o.admin_id as aid
      from private.admin_email_outbox o
      left join private.admin_email_log l on l.admin_id = o.admin_id
     where not o.urgent
       and (l.last_digest_at is null or l.last_digest_at <= now() - interval '9 minutes')
  ),
  taken as (
    delete from private.admin_email_outbox o
     where o.id in (
       select q.id from private.admin_email_outbox q
        where q.urgent or q.admin_id in (select d.aid from due_admins d)
        order by q.id
        limit greatest(1, least(coalesce(p_limit, 300), 1000))
        for update skip locked)
    returning o.admin_id, o.kind, o.category, o.title, o.body, o.link, o.urgent, o.updated_at
  ),
  logged as (
    insert into private.admin_email_log as lg (admin_id, last_digest_at)
    select distinct t.admin_id, now() from taken t where not t.urgent
    on conflict (admin_id) do update set last_digest_at = excluded.last_digest_at
    returning lg.admin_id
  )
  select t.admin_id,
         coalesce(nullif(lower(trim(c.personal_email)), ''), lower(u.email))::text,
         p.full_name::text,
         t.kind, t.category, t.title, t.body, t.link, t.urgent, t.updated_at
    from taken t
    join public.profiles p on p.id = t.admin_id and p.role = 'admin' and p.suspended_at is null
    join auth.users u on u.id = t.admin_id
    left join public.member_contacts c on c.member_id = t.admin_id
   where coalesce(nullif(lower(trim(c.personal_email)), ''), lower(u.email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
   order by t.admin_id, t.urgent desc, t.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Pending verification count, for the admin badge.
-- ---------------------------------------------------------------------------
create or replace function public.admin_pending_verifications()
returns integer language sql stable security definer set search_path = public
as $$
  select case when public.is_admin() then
    (select count(*)::int from public.profiles p where p.verification_status = 'unverified')
  else 0 end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Grants (0031 pattern): nothing here is callable by default.
-- ---------------------------------------------------------------------------
revoke all on function private.admin_alert_category(text) from public, anon, authenticated;
revoke all on function private.admin_alert_tick(text) from public, anon, authenticated;
revoke all on function private.admin_alert_bucket() from public, anon, authenticated;
revoke all on function private.admin_alert_deliver(text, text, text, text, uuid, text, boolean, uuid) from public, anon, authenticated;
revoke all on function private.notify_admins(text, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function private.notify_admins_rollup(text, text, text, text, text) from public, anon, authenticated;
revoke all on function private.admin_alert_who(uuid) from public, anon, authenticated;
revoke all on function public.notifications_push() from public, anon, authenticated;
revoke all on function public.admin_alert_profile_insert() from public, anon, authenticated;
revoke all on function public.admin_alert_profile_update() from public, anon, authenticated;
revoke all on function public.admin_alert_verification_document() from public, anon, authenticated;
revoke all on function public.admin_alert_report() from public, anon, authenticated;
revoke all on function public.admin_alert_chapter_request() from public, anon, authenticated;
revoke all on function public.admin_alert_ig_failed() from public, anon, authenticated;
revoke all on function public.admin_alert_digest_failed() from public, anon, authenticated;
revoke all on function public.admin_alert_graduation() from public, anon, authenticated;
revoke all on function public.admin_alert_checkin() from public, anon, authenticated;
revoke all on function public.admin_alert_event_photo() from public, anon, authenticated;
revoke all on function public.admin_alerts_claim(text, integer) from public;
revoke all on function public.admin_pending_verifications() from public, anon;
-- Called by the app server with the anon key plus the server secret.
grant execute on function public.admin_alerts_claim(text, integer) to anon, authenticated;
grant execute on function public.admin_pending_verifications() to authenticated;
