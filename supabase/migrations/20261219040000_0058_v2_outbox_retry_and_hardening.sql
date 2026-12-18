-- 0058 (was 0051 in PR #32): message-email and push outboxes that don't lose mail,
-- plus server hardening: photo_url only from our storage, and a job poster
-- may change only the status of an application.
--
-- Before:
--   * message_email_claim deleted every row it looked at, including ones it
--     then skipped (member mid-conversation, 3-hour throttle), so those
--     emails were silently dropped;
--   * the trigger did not queue anything during the 3-hour throttle, so a
--     message that was still unread afterwards was never emailed;
--   * a send that failed in the app (Resend 429/5xx) was lost, and so was a
--     push that failed on a device;
--   * the email was claimable ~1 s after the message (Thread.tsx flushes the
--     outbox right after sending), so people chatting live got emailed.
--
-- Now:
--   * each outbox row has not_before and attempts. Deferred rows stay queued
--     with a later not_before instead of being deleted;
--   * a new message email waits at least 2 minutes;
--   * the app hands failures back with message_email_requeue / push_requeue,
--     which back off and give up after 5 attempts.
--
-- Idempotent: safe to run more than once.

-- ---------------------------------------------------------------------------
-- Message emails
-- ---------------------------------------------------------------------------
alter table private.message_email_outbox
  add column if not exists not_before timestamptz not null default (now() + interval '2 minutes');
alter table private.message_email_outbox
  add column if not exists attempts integer not null default 0;
alter table private.message_email_outbox
  alter column not_before set default (now() + interval '2 minutes');
create index if not exists message_email_outbox_due on private.message_email_outbox (not_before);

-- Latest definition: 0043. Same checks, but a message during the throttle
-- window is queued for when the window ends instead of being dropped.
create or replace function public.dm_messages_email()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  other uuid;
  last_sent timestamptz;
begin
  select case when t.user_a = new.sender_id then t.user_b else t.user_a end into other
    from public.dm_threads t where t.id = new.thread_id;
  if other is null then return new; end if;
  if exists (select 1 from public.message_email_prefs p where p.member_id = other and not p.enabled) then
    return new;
  end if;
  select l.sent_at into last_sent from private.message_email_log l
   where l.recipient = other and l.thread_id = new.thread_id;
  insert into private.message_email_outbox (recipient, thread_id, not_before)
  values (other, new.thread_id,
          greatest(now() + interval '2 minutes', coalesce(last_sent + interval '3 hours', now())))
  on conflict (recipient, thread_id) do nothing;
  return new;
end;
$$;
revoke all on function public.dm_messages_email() from public, anon, authenticated;

-- The return type gains `attempts`, so the old function has to go first.
drop function if exists public.message_email_claim(text, integer);

-- The app server takes what is due. Each row is checked again here:
--   * switched off, read already, account suspended, no usable address:
--     the row is dropped (nothing to send);
--   * throttled (emailed in the last 3 hours) or the member is in the
--     conversation (wrote in the last 15 minutes): the row stays, with
--     not_before moved to when that stops being true;
--   * otherwise the row is taken, logged, and returned for sending.
create function public.message_email_claim(p_secret text, p_limit integer default 50)
returns table (
  email text, recipient_name text, sender_name text, sender_photo text,
  preview text, unread bigint, thread_id uuid, unsubscribe_token uuid, attempts integer
)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare
  lim integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;

  -- Too old, or given up on.
  delete from private.message_email_outbox o
   where o.created_at < now() - interval '1 day' or o.attempts >= 5;

  return query
  with picked as (
    select q.recipient, q.thread_id, q.attempts
      from private.message_email_outbox q
     where q.not_before <= now()
     order by q.not_before
     limit lim
     for update skip locked
  ),
  info as (
    select pk.recipient, pk.thread_id, pk.attempts,
           (select count(*) from public.dm_messages m
             where m.thread_id = pk.thread_id and m.sender_id <> pk.recipient and m.read_at is null) as unread,
           (select m.sender_id from public.dm_messages m
             where m.thread_id = pk.thread_id and m.sender_id <> pk.recipient and m.read_at is null
             order by m.id desc limit 1) as sender_id,
           (select left(m.body, 300) from public.dm_messages m
             where m.thread_id = pk.thread_id and m.sender_id <> pk.recipient and m.read_at is null
             order by m.id desc limit 1) as preview,
           -- When it may go out: after the 3-hour throttle and 15 minutes
           -- after the member last wrote in this conversation. Null = now.
           greatest(
             (select l.sent_at + interval '3 hours' from private.message_email_log l
               where l.recipient = pk.recipient and l.thread_id = pk.thread_id
                 and l.sent_at > now() - interval '3 hours'),
             (select max(m.created_at) + interval '15 minutes' from public.dm_messages m
               where m.thread_id = pk.thread_id and m.sender_id = pk.recipient
                 and m.created_at > now() - interval '15 minutes')) as wait_until,
           (exists (select 1 from public.message_email_prefs p where p.member_id = pk.recipient and not p.enabled)
            or not exists (select 1 from public.profiles rp where rp.id = pk.recipient and rp.suspended_at is null)) as muted
      from picked pk
  ),
  classified as (
    select i.*, (i.muted or coalesce(i.unread, 0) = 0) as drop_it from info i
  ),
  -- Not due yet: keep the row, try again later.
  deferred as (
    update private.message_email_outbox o
       set not_before = c.wait_until
      from classified c
     where o.recipient = c.recipient and o.thread_id = c.thread_id
       and not c.drop_it and c.wait_until is not null
    returning o.recipient
  ),
  -- Everything else leaves the outbox: dropped, or taken for sending.
  removed as (
    delete from private.message_email_outbox o
     using classified c
     where o.recipient = c.recipient and o.thread_id = c.thread_id
       and (c.drop_it or c.wait_until is null)
    returning o.recipient
  ),
  addressed as (
    select c.recipient, c.thread_id, c.attempts, c.unread, c.preview,
           coalesce(nullif(lower(trim(mc.personal_email)), ''), lower(u.email)) as addr,
           rp.full_name as recipient_name,
           coalesce(sp.full_name, 'A member') as sender_name,
           sp.photo_url as sender_photo
      from classified c
      join auth.users u on u.id = c.recipient and u.email_confirmed_at is not null
      join public.profiles rp on rp.id = c.recipient and rp.suspended_at is null
      left join public.member_contacts mc on mc.member_id = c.recipient
      left join public.profiles sp on sp.id = c.sender_id
     where not c.drop_it and c.wait_until is null
  ),
  valid as (
    select a.* from addressed a where a.addr ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  logged as (
    insert into private.message_email_log (recipient, thread_id, sent_at)
    select v.recipient, v.thread_id, now() from valid v
    on conflict on constraint message_email_log_pkey do update set sent_at = excluded.sent_at
    returning private.message_email_log.recipient
  ),
  prefs as (
    insert into public.message_email_prefs (member_id)
    select v.recipient from valid v
    on conflict (member_id) do update set member_id = excluded.member_id
    returning public.message_email_prefs.member_id, public.message_email_prefs.unsubscribe_token
  )
  select v.addr, v.recipient_name, v.sender_name, v.sender_photo, v.preview, v.unread,
         v.thread_id, p.unsubscribe_token, v.attempts
    from valid v
    join prefs p on p.member_id = v.recipient;
end;
$$;

-- Hand back emails the app could not send. Items: {thread_id, token, attempts}
-- where token is the recipient's unsubscribe token (it identifies them
-- without exposing their id). Backs off 2, 4, 8, 16 minutes; gives up after
-- 5 attempts. The throttle log entry written at claim time is undone so the
-- retry is not held back for 3 hours.
create or replace function public.message_email_requeue(p_secret text, p_items jsonb)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  n integer;
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  with raw as (
    select case when (i->>'thread_id') ~ '^[0-9a-fA-F-]{36}$' then (i->>'thread_id')::uuid end as thread_id,
           case when (i->>'token') ~ '^[0-9a-fA-F-]{36}$' then (i->>'token')::uuid end as token,
           case when (i->>'attempts') ~ '^[0-9]{1,3}$' then (i->>'attempts')::int else 0 end as attempts
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
  ),
  items as (
    select pr.member_id as recipient, r.thread_id, r.attempts + 1 as attempts
      from raw r
      join public.message_email_prefs pr on pr.unsubscribe_token = r.token and pr.enabled
     where r.thread_id is not null
  ),
  unlogged as (
    delete from private.message_email_log l
     using items it
     where l.recipient = it.recipient and l.thread_id = it.thread_id
       and l.sent_at > now() - interval '30 minutes'
    returning l.recipient
  ),
  queued as (
    insert into private.message_email_outbox (recipient, thread_id, attempts, not_before)
    select it.recipient, it.thread_id, it.attempts,
           now() + least(interval '2 minutes' * power(2, it.attempts - 1), interval '1 hour')
      from items it
     where it.attempts < 5
       and exists (select 1 from public.dm_threads t where t.id = it.thread_id)
    on conflict (recipient, thread_id) do update
      set attempts = greatest(private.message_email_outbox.attempts, excluded.attempts),
          not_before = greatest(private.message_email_outbox.not_before, excluded.not_before)
    returning 1
  )
  select count(*) into n from queued;
  return n;
end;
$$;

revoke all on function public.message_email_claim(text, integer) from public;
revoke all on function public.message_email_requeue(text, jsonb) from public;
-- Called by the app server with the anon key plus the server secret.
grant execute on function public.message_email_claim(text, integer) to anon, authenticated;
grant execute on function public.message_email_requeue(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Push
-- ---------------------------------------------------------------------------
alter table private.push_outbox add column if not exists not_before timestamptz not null default now();
alter table private.push_outbox add column if not exists attempts integer not null default 0;
-- A retry goes only to the device that failed, never again to the others.
alter table private.push_outbox add column if not exists endpoint text;
create index if not exists push_outbox_due on private.push_outbox (not_before);

-- The return type gains user_id and attempts, so the old function goes first.
drop function if exists public.push_claim(text, integer);

-- Latest definition: 0035. Same auth check; only takes rows that are due.
create function public.push_claim(p_secret text, p_limit integer default 50)
returns table (endpoint text, p256dh text, auth_key text, title text, body text, link text, user_id uuid, attempts integer)
language plpgsql security definer set search_path to 'public' as $$
#variable_conflict use_column
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  delete from private.push_outbox o where o.created_at < now() - interval '1 day' or o.attempts >= 5;
  return query
  with taken as (
    delete from private.push_outbox o
     where o.id in (
       select q.id from private.push_outbox q
        where q.not_before <= now()
        order by q.id
        limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked)
    returning o.user_id, o.title, o.body, o.link, o.endpoint, o.attempts
  )
  select s.endpoint, s.p256dh, s.auth_key, t.title, t.body, t.link, t.user_id, t.attempts
  from taken t join public.push_subscriptions s
    on s.user_id = t.user_id and (t.endpoint is null or s.endpoint = t.endpoint);
end;
$$;

-- Hand back pushes that failed on a device. Items:
-- {user_id, endpoint, title, body, link, attempts}. Backs off 1, 2, 4, 8
-- minutes; gives up after 5 attempts. Only for a device that still belongs
-- to that member.
create or replace function public.push_requeue(p_secret text, p_items jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  n integer;
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  with items as (
    select case when (i->>'user_id') ~ '^[0-9a-fA-F-]{36}$' then (i->>'user_id')::uuid end as user_id,
           i->>'endpoint' as endpoint,
           left(coalesce(i->>'title', ''), 300) as title, left(i->>'body', 1000) as body, left(i->>'link', 500) as link,
           (case when (i->>'attempts') ~ '^[0-9]{1,3}$' then (i->>'attempts')::int else 0 end) + 1 as attempts
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
     where coalesce(i->>'title', '') <> ''
  ),
  queued as (
    insert into private.push_outbox (user_id, title, body, link, endpoint, attempts, not_before)
    select it.user_id, it.title, it.body, it.link, it.endpoint, it.attempts,
           now() + least(interval '1 minute' * power(2, it.attempts - 1), interval '30 minutes')
      from items it
     where it.attempts < 5 and it.user_id is not null
       and exists (select 1 from public.push_subscriptions s
                    where s.user_id = it.user_id and s.endpoint = it.endpoint)
    returning 1
  )
  select count(*) into n from queued;
  return n;
end;
$$;

revoke all on function public.push_claim(text, integer) from public;
revoke all on function public.push_requeue(text, jsonb) from public;
-- Called by the app server with the anon key plus the server secret.
grant execute on function public.push_claim(text, integer) to anon, authenticated;
grant execute on function public.push_requeue(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- photo_url: only a picture in this project's own avatars bucket, in the
-- member's own folder (security-3 M5). It is drawn into CSS url("…") for
-- every viewer, so any other host lets a member track who looks at them.
--
-- Writes made without a member session (handle_new_user copying the Google
-- or LinkedIn picture at sign-up, admin SQL) are left alone. A member write
-- that is not allowed is dropped to null rather than failing the whole save,
-- so onboarding never breaks on it; the member just has no picture.
-- ---------------------------------------------------------------------------

-- The public storage origin. 0052's event_photo_add reads the same key.
-- Never overwrites a value that is already set.
insert into private.app_config (key, value)
values ('storage_public_base', 'https://skijunsfrspxmhdbrbva.supabase.co')
on conflict (key) do nothing;

create or replace function private.photo_url_ok(p_url text, p_owner uuid)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare
  base text;
begin
  if p_url is null then return true; end if;
  if p_url ~ '["''()\\[:space:]<>]' or length(p_url) > 600 then return false; end if;
  select rtrim(c.value, '/') into base from private.app_config c where c.key = 'storage_public_base';
  if base is null or base !~ '^https://[a-z0-9.-]+$' then
    -- Not configured: any Supabase project origin, but still only the
    -- avatars bucket and the owner's folder.
    return p_url ~ ('^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/avatars/' || p_owner::text || '/[^/]+$');
  end if;
  return left(p_url, length(base || '/storage/v1/object/public/avatars/' || p_owner::text || '/'))
           = base || '/storage/v1/object/public/avatars/' || p_owner::text || '/'
     and p_url !~ '\.\.'
     and position('/' in substr(p_url, length(base || '/storage/v1/object/public/avatars/' || p_owner::text || '/') + 1)) = 0;
end;
$$;
revoke all on function private.photo_url_ok(text, uuid) from public, anon, authenticated;

create or replace function public.profiles_photo_url_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.photo_url is null then return new; end if;
  if tg_op = 'UPDATE' and new.photo_url is not distinct from old.photo_url then return new; end if;
  if auth.uid() is null then return new; end if;
  if not private.photo_url_ok(new.photo_url, new.id) then
    new.photo_url := null;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_photo_url_guard() from public, anon, authenticated;

drop trigger if exists profiles_photo_url_guard on public.profiles;
create trigger profiles_photo_url_guard
  before insert or update of photo_url on public.profiles
  for each row execute function public.profiles_photo_url_guard();

-- One-off clean-up of values no sign-up or upload could have produced:
-- anything that is not our storage, a Google picture or a LinkedIn picture.
-- (Google and LinkedIn pictures from sign-up stay.) The old values are kept
-- in private.photo_url_cleanup so nothing is lost if one turns out to be
-- genuine; restore with an update from that table.
create table if not exists private.photo_url_cleanup (
  id uuid primary key,
  photo_url text not null,
  cleaned_at timestamptz not null default now()
);
revoke all on private.photo_url_cleanup from public, anon, authenticated;

with bad as (
  select p.id, p.photo_url from public.profiles p
   where p.photo_url is not null
     and not (
          p.photo_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/avatars/[^"''()\\[:space:]<>]+$'
       or p.photo_url ~ '^https://lh[0-9]\.googleusercontent\.com/[^"''()\\[:space:]<>]+$'
       or p.photo_url ~ '^https://media\.licdn\.com/[^"''()\\[:space:]<>]+$')
), saved as (
  insert into private.photo_url_cleanup (id, photo_url)
  select id, photo_url from bad
  on conflict (id) do nothing
  returning id
)
update public.profiles p
   set photo_url = null
  from bad
 where p.id = bad.id;

-- ---------------------------------------------------------------------------
-- job_applications: the poster may change only `status` (security-3 M4).
-- The 0002 update policy let a poster rewrite any column, e.g. point
-- applicant_id at someone else (their profile then became readable through
-- shares_application_with) or resume_url at another member's résumé.
-- Column privileges close that whatever the policy says. Applicants have no
-- update policy and keep none.
-- ---------------------------------------------------------------------------
revoke update on public.job_applications from public, anon, authenticated;
grant update (status) on public.job_applications to authenticated;

-- Same rule as a trigger, so a future blanket grant cannot reopen it:
-- only status may change, and only to one of the four states.
create or replace function public.job_applications_update_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;  -- server / SQL editor
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
    raise exception 'Only the status of an application can be changed.';
  end if;
  return new;
end;
$$;
revoke all on function public.job_applications_update_guard() from public, anon, authenticated;

drop trigger if exists job_applications_update_guard on public.job_applications;
create trigger job_applications_update_guard
  before update on public.job_applications
  for each row execute function public.job_applications_update_guard();
