-- Email a member when someone sends them a direct message, the way LinkedIn
-- does. On by default; switched off in Messages or with the link in any of
-- these emails.
--
-- Not every message becomes an email:
--   * at most one email per conversation every 3 hours,
--   * none while the member is clearly in the conversation (they wrote in it
--     in the last 15 minutes),
--   * none once the message has been read.
-- Delivery follows the push outbox: a trigger leaves a row, the app server
-- collects it with the server secret and sends it through Resend.

create table if not exists public.message_email_prefs (
  member_id         uuid primary key references public.profiles(id) on delete cascade,
  enabled           boolean not null default true,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at        timestamptz not null default now()
);
alter table public.message_email_prefs enable row level security;
create policy message_email_prefs_select on public.message_email_prefs
  for select using (member_id = auth.uid());
revoke insert, update, delete on public.message_email_prefs from anon, authenticated;

create table if not exists private.message_email_outbox (
  recipient  uuid not null references public.profiles(id) on delete cascade,
  thread_id  uuid not null references public.dm_threads(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (recipient, thread_id)
);
alter table private.message_email_outbox enable row level security;

create table if not exists private.message_email_log (
  recipient uuid not null references public.profiles(id) on delete cascade,
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  sent_at   timestamptz not null default now(),
  primary key (recipient, thread_id)
);
alter table private.message_email_log enable row level security;

-- A new message leaves at most one waiting email per member and conversation.
create or replace function public.dm_messages_email()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  other uuid;
begin
  select case when t.user_a = new.sender_id then t.user_b else t.user_a end into other
    from public.dm_threads t where t.id = new.thread_id;
  if other is null then return new; end if;
  if exists (select 1 from public.message_email_prefs p where p.member_id = other and not p.enabled) then
    return new;
  end if;
  if exists (select 1 from private.message_email_log l
              where l.recipient = other and l.thread_id = new.thread_id
                and l.sent_at > now() - interval '3 hours') then
    return new;
  end if;
  insert into private.message_email_outbox (recipient, thread_id)
  values (other, new.thread_id)
  on conflict (recipient, thread_id) do nothing;
  return new;
end;
$$;
drop trigger if exists dm_messages_email on public.dm_messages;
create trigger dm_messages_email after insert on public.dm_messages
  for each row execute function public.dm_messages_email();

-- The app server takes what is waiting. Each row is checked again here, so a
-- message read in the meantime, or a reply from the member, sends nothing.
create or replace function public.message_email_claim(p_secret text, p_limit integer default 50)
returns table (
  email text, recipient_name text, sender_name text, sender_photo text,
  preview text, unread bigint, thread_id uuid, unsubscribe_token uuid
)
language plpgsql security definer set search_path = public
as $$
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  delete from private.message_email_outbox o where o.created_at < now() - interval '1 day';
  return query
  with taken as (
    delete from private.message_email_outbox o
     where (o.recipient, o.thread_id) in (
       select q.recipient, q.thread_id from private.message_email_outbox q
        order by q.created_at
        limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked)
    returning o.recipient, o.thread_id
  ),
  due as (
    select t.recipient, t.thread_id,
           (select count(*) from public.dm_messages m
             where m.thread_id = t.thread_id and m.sender_id <> t.recipient and m.read_at is null) as unread,
           (select m.sender_id from public.dm_messages m
             where m.thread_id = t.thread_id and m.sender_id <> t.recipient and m.read_at is null
             order by m.id desc limit 1) as sender_id,
           (select left(m.body, 300) from public.dm_messages m
             where m.thread_id = t.thread_id and m.sender_id <> t.recipient and m.read_at is null
             order by m.id desc limit 1) as preview
      from taken t
     where not exists (select 1 from public.message_email_prefs p where p.member_id = t.recipient and not p.enabled)
       and not exists (select 1 from private.message_email_log l
                        where l.recipient = t.recipient and l.thread_id = t.thread_id
                          and l.sent_at > now() - interval '3 hours')
       and not exists (select 1 from public.dm_messages m
                        where m.thread_id = t.thread_id and m.sender_id = t.recipient
                          and m.created_at > now() - interval '15 minutes')
  ),
  addressed as (
    select d.*,
           coalesce(nullif(lower(trim(c.personal_email)), ''), lower(u.email)) as email,
           rp.full_name as recipient_name,
           coalesce(sp.full_name, 'A member') as sender_name,
           sp.photo_url as sender_photo
      from due d
      join auth.users u on u.id = d.recipient and u.email_confirmed_at is not null
      join public.profiles rp on rp.id = d.recipient and rp.suspended_at is null
      left join public.member_contacts c on c.member_id = d.recipient
      left join public.profiles sp on sp.id = d.sender_id
     where d.unread > 0
  ),
  logged as (
    insert into private.message_email_log (recipient, thread_id, sent_at)
    select a.recipient, a.thread_id, now() from addressed a
    on conflict on constraint message_email_log_pkey do update set sent_at = excluded.sent_at
    returning private.message_email_log.recipient, private.message_email_log.thread_id
  ),
  prefs as (
    insert into public.message_email_prefs (member_id)
    select a.recipient from addressed a
    on conflict (member_id) do update set member_id = excluded.member_id
    returning public.message_email_prefs.member_id, public.message_email_prefs.unsubscribe_token
  )
  select a.email, a.recipient_name, a.sender_name, a.sender_photo, a.preview, a.unread, a.thread_id, p.unsubscribe_token
    from addressed a
    join prefs p on p.member_id = a.recipient
   where a.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
end;
$$;

-- The member's own switch, shown in Messages.
create or replace function public.message_email_set(p_on boolean)
returns boolean language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  insert into public.message_email_prefs (member_id, enabled, updated_at)
  values (auth.uid(), coalesce(p_on, true), now())
  on conflict (member_id) do update set enabled = excluded.enabled, updated_at = now();
  if not p_on then
    delete from private.message_email_outbox o where o.recipient = auth.uid();
  end if;
  return coalesce(p_on, true);
end;
$$;

create or replace function public.message_email_mine()
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((select p.enabled from public.message_email_prefs p where p.member_id = auth.uid()), true);
$$;

-- One click from the email; the token is unique per member.
create or replace function public.message_email_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  who uuid;
begin
  update public.message_email_prefs
     set enabled = false, updated_at = now()
   where unsubscribe_token = p_token
  returning member_id into who;
  if who is null then return false; end if;
  delete from private.message_email_outbox o where o.recipient = who;
  return true;
end;
$$;

revoke all on function public.dm_messages_email() from public, anon, authenticated;
revoke all on function public.message_email_claim(text, integer) from public;
revoke all on function public.message_email_set(boolean) from public, anon;
revoke all on function public.message_email_mine() from public, anon;
revoke all on function public.message_email_unsubscribe(uuid) from public;
-- Called by the app server with the anon key plus the server secret.
grant execute on function public.message_email_claim(text, integer) to anon, authenticated;
grant execute on function public.message_email_set(boolean) to authenticated;
grant execute on function public.message_email_mine() to authenticated;
grant execute on function public.message_email_unsubscribe(uuid) to anon, authenticated;
