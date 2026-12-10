-- Moderation: banning members, and reporting a single direct message.
--
-- Ban: an admin-set flag on top of suspension. Banning also sets suspended_at,
-- so every existing rule that keys on suspension (RLS helpers is_admin and
-- is_verified, people lists, posting, messaging) applies at once. Posts and
-- history stay, as they do for a suspension. The app additionally blocks a
-- banned member from the signed-in app and shows them a notice.
alter table public.profiles
  add column if not exists banned_at timestamptz,
  add column if not exists banned_reason text;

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
  return new;
end;
$$;
drop trigger if exists profiles_ban_guard on public.profiles;
create trigger profiles_ban_guard before update on public.profiles
  for each row execute function public.enforce_ban_guard();

-- Reports: what the admin team needs to verify a flagged message.
-- A direct-message report keeps target_id = the conversation and adds the
-- message itself plus a snapshot of the surrounding messages taken at report
-- time. Admins therefore see the context without being able to read private
-- conversations that nobody reported.
alter table public.reports
  add column if not exists message_id bigint,
  add column if not exists subject_id uuid references public.profiles(id) on delete set null,
  add column if not exists context jsonb,
  add column if not exists resolution text
    check (resolution in ('dismissed', 'no_action', 'warned', 'suspended', 'banned')),
  add column if not exists resolution_note text,
  add column if not exists resolved_by uuid references public.profiles(id) on delete set null;

create unique index if not exists reports_one_open_per_message
  on public.reports (reporter_id, message_id) where message_id is not null and status = 'open';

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
  if exists (
    select 1 from public.reports
    where reporter_id = auth.uid() and message_id = p_message and status = 'open'
  ) then
    raise exception 'You have already reported this message.';
  end if;

  -- Up to five messages before and two after, oldest first.
  select jsonb_agg(
           jsonb_build_object(
             'id', c.id,
             'sender_id', c.sender_id,
             'sender', p.full_name,
             'body', c.body,
             'created_at', c.created_at,
             'reported', c.id = p_message
           ) order by c.id)
    into ctx
  from (
    (select * from public.dm_messages where thread_id = m.thread_id and id <= p_message order by id desc limit 6)
    union all
    (select * from public.dm_messages where thread_id = m.thread_id and id > p_message order by id limit 2)
  ) c
  join public.profiles p on p.id = c.sender_id;

  insert into public.reports (reporter_id, target_type, target_id, message_id, subject_id, reason, context)
  values (auth.uid(), 'message', m.thread_id, p_message, m.sender_id, nullif(left(trim(p_reason), 1000), ''), ctx)
  returning id into rid;
  return rid;
end;
$$;
revoke all on function public.report_dm_message(bigint, text) from public, anon;
grant execute on function public.report_dm_message(bigint, text) to authenticated;

-- A formal warning from the admin team: arrives as a notification.
create or replace function public.admin_warn_member(p_user uuid, p_message text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Not authorised.'; end if;
  if p_user = auth.uid() then raise exception 'You cannot warn yourself.'; end if;
  if length(trim(coalesce(p_message, ''))) < 3 then raise exception 'Write the warning first.'; end if;
  perform private.notify(p_user, 'warning', auth.uid(), 'A note from the admin team', trim(p_message), null);
end;
$$;
revoke all on function public.admin_warn_member(uuid, text) from public, anon;
grant execute on function public.admin_warn_member(uuid, text) to authenticated;
