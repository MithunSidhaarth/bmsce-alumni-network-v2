-- 0062: admin console, phase 2.
--
--   1. Verifier role: volunteers who may work the verification queue and view
--      event attendance, nothing else. Stored in public.admin_roles (profiles.
--      role keeps its 'member' | 'admin' meaning everywhere else). Checked by
--      public.is_verifier(), which is also true for admins.
--   2. Audit trail: admin_audit_log gains details and a category, written by
--      the app through public.staff_audit() and by the RPCs below.
--   3. Admin floor: nobody removes their own admin role, and the last admin
--      cannot be demoted. Promotion refuses banned or suspended accounts.
--   4. Verification queue: one paged RPC for both sub-tabs, a bulk decision
--      RPC (reject needs a reason), the member is told in-app and by email,
--      and a rejected member who uploads again goes back to pending.
--   5. Admin alerts (0054): verifiers get verification-queue alerts only.
--   6. Members search by email or USN, for the members page and its CSV.
--   7. Reports: a "content hidden" outcome.
--   8. Event attendance: admin_event_attendance() opens to verifiers.
--
-- Idempotent. Requires 0024, 0041, 0045, 0046, 0052, 0053 and 0054.
-- Copies the latest definitions of the functions it replaces
-- (private.admin_alert_deliver and public.admin_alert_profile_update, 0054).

-- ---------------------------------------------------------------------------
-- 0. Running a write as "the system"
--    The profile guards (0024 enforce_profile_guard, 0041 enforce_ban_guard,
--    0053 guard_verification_choice) let through writes with no signed-in
--    user. The two trusted writers below (a verifier's decision and a
--    rejected member's re-upload) clear the JWT claims for one statement and
--    put them back. app.staff_actor keeps who did it, for alerts and the log.
-- ---------------------------------------------------------------------------
create or replace function private.as_system_begin()
returns text language plpgsql security definer set search_path = public
as $$
declare
  saved text;
begin
  saved := coalesce(current_setting('request.jwt.claims', true), '') || chr(1)
        || coalesce(current_setting('request.jwt.claim.sub', true), '');
  perform set_config('app.staff_actor', coalesce(auth.uid()::text, ''), true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return saved;
end;
$$;

create or replace function private.as_system_end(p_saved text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('request.jwt.claims', split_part(coalesce(p_saved, ''), chr(1), 1), true);
  perform set_config('request.jwt.claim.sub', split_part(coalesce(p_saved, ''), chr(1), 2), true);
  perform set_config('app.staff_actor', '', true);
end;
$$;

-- Whoever is acting: the signed-in user, or the staff member behind a
-- system write above.
create or replace function private.current_actor()
returns uuid language plpgsql stable security definer set search_path = public
as $$
declare
  s text := nullif(current_setting('app.staff_actor', true), '');
begin
  if auth.uid() is not null then return auth.uid(); end if;
  if s is not null and s ~ '^[0-9a-f-]{36}$' then return s::uuid; end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Verifier role
-- ---------------------------------------------------------------------------
create table if not exists public.admin_roles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  role       text not null default 'verifier' check (role in ('verifier')),
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.admin_roles enable row level security;
drop policy if exists admin_roles_select on public.admin_roles;
create policy admin_roles_select on public.admin_roles
  for select to authenticated using (profile_id = auth.uid() or public.is_admin());
revoke all on table public.admin_roles from anon, authenticated;
grant select on table public.admin_roles to authenticated;

-- Admins, plus verified, active members holding the verifier role.
create or replace function public.is_verifier()
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1
      from public.admin_roles r
      join public.profiles p on p.id = r.profile_id
     where r.profile_id = auth.uid()
       and r.role = 'verifier'
       and p.suspended_at is null
       and p.banned_at is null
       and p.verification_status = 'verified'
  );
$$;

-- Admin only. Grant or remove the verifier role.
create or replace function public.admin_set_verifier(p_profile uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare
  t public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  select * into t from public.profiles where id = p_profile;
  if not found then raise exception 'That member no longer exists.'; end if;
  if p_on then
    if t.role = 'admin' then raise exception 'Admins can already use the verification queue.'; end if;
    if t.banned_at is not null or t.suspended_at is not null then
      raise exception 'Restore this account before giving it the verifier role.';
    end if;
    if t.verification_status <> 'verified' then
      raise exception 'Only verified members can be verifiers.';
    end if;
    insert into public.admin_roles (profile_id, role, granted_by)
    values (p_profile, 'verifier', auth.uid())
    on conflict (profile_id) do nothing;
  else
    delete from public.admin_roles where profile_id = p_profile;
  end if;
  insert into public.admin_audit_log (admin_id, action, target)
  values (auth.uid(), 'member.verifier:' || case when p_on then 'on' else 'off' end, p_profile::text);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Audit trail
-- ---------------------------------------------------------------------------
alter table public.admin_audit_log add column if not exists details jsonb;
alter table public.admin_audit_log
  add column if not exists category text generated always as (split_part(action, '.', 1)) stored;
create index if not exists admin_audit_log_admin_idx on public.admin_audit_log (admin_id, created_at desc);
create index if not exists admin_audit_log_category_idx on public.admin_audit_log (category, created_at desc);

-- The app's audit writer (src/lib/audit.ts). Staff only; the action is a
-- short dotted name, never free prose.
create or replace function public.staff_audit(p_action text, p_target text, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_verifier() then raise exception 'Not authorized'; end if;
  if p_action is null or length(p_action) > 80
     or p_action !~ '^[a-z][a-z0-9_]*\.[a-z0-9_.:-]+$' then
    raise exception 'Bad audit action';
  end if;
  insert into public.admin_audit_log (admin_id, action, target, details)
  values (
    auth.uid(), p_action, left(p_target, 300),
    case when p_details is null then null
         when octet_length(p_details::text) > 4000 then jsonb_build_object('truncated', true)
         else p_details end);
end;
$$;

-- Events are edited from src/app/admin/events (its own files), so their
-- create, update and delete are logged here, in the database.
create or replace function public.audit_event_change()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    if auth.uid() is not null and public.is_admin()
       and not (tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at')) then
      insert into public.admin_audit_log (admin_id, action, target, details)
      values (
        auth.uid(),
        'event.' || case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end,
        case when tg_op = 'DELETE' then old.id::text else new.id::text end,
        jsonb_build_object('title', case when tg_op = 'DELETE' then old.title else new.title end));
    end if;
  exception when others then
    raise warning 'audit_event_change: %', sqlerrm;
  end;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists events_audit on public.events;
create trigger events_audit
  after insert or update or delete on public.events
  for each row execute function public.audit_event_change();

-- ---------------------------------------------------------------------------
-- 3. Admin floor
-- ---------------------------------------------------------------------------
create or replace function public.guard_admin_floor()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if old.role = 'admin' and new.role is distinct from 'admin' then
    if auth.uid() is not null and auth.uid() = old.id then
      raise exception 'You cannot remove your own admin role. Ask another admin to do it.';
    end if;
    if not exists (
      select 1 from public.profiles p
       where p.role = 'admin' and p.id <> old.id
         and p.suspended_at is null and p.banned_at is null
    ) then
      raise exception 'This is the last admin. Make someone else an admin first.';
    end if;
  end if;
  -- Promotion by a signed-in admin: never to a banned or suspended account.
  if auth.uid() is not null and new.role = 'admin' and old.role is distinct from 'admin'
     and (new.banned_at is not null or new.suspended_at is not null) then
    raise exception 'Restore this account before making it an admin.';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_admin_floor on public.profiles;
create trigger profiles_admin_floor
  before update of role on public.profiles
  for each row execute function public.guard_admin_floor();

-- ---------------------------------------------------------------------------
-- 4. Verification
-- ---------------------------------------------------------------------------
-- 4a. Verifiers read and remove proof files (additive policies: 0046's own
--     policies are left as they are).
drop policy if exists verification_documents_select_verifier on public.verification_documents;
create policy verification_documents_select_verifier on public.verification_documents
  for select to authenticated using (public.is_verifier());
drop policy if exists verification_documents_delete_verifier on public.verification_documents;
create policy verification_documents_delete_verifier on public.verification_documents
  for delete to authenticated using (public.is_verifier());

drop policy if exists "verification-proofs read verifier" on storage.objects;
create policy "verification-proofs read verifier" on storage.objects
  for select to authenticated using (bucket_id = 'verification-proofs' and public.is_verifier());
drop policy if exists "verification-proofs verifier delete" on storage.objects;
create policy "verification-proofs verifier delete" on storage.objects
  for delete to authenticated using (bucket_id = 'verification-proofs' and public.is_verifier());

-- 4b. Counts for the queue's tabs.
create or replace function public.admin_verification_counts()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_verifier() then raise exception 'Not authorized'; end if;
  return (
    select jsonb_build_object(
      'ready', count(*) filter (where p.verification_status = 'unverified' and x.ready),
      'not_done', count(*) filter (where p.verification_status = 'unverified' and not x.ready),
      'rejected', count(*) filter (where p.verification_status = 'rejected'),
      'verified', count(*) filter (where p.verification_status = 'verified' and p.user_type = 'alumni'))
      from public.profiles p
      cross join lateral (
        select (p.verification_submitted_at is not null
                or exists (select 1 from public.verification_documents d where d.member_id = p.id)) as ready
      ) x
     where p.verification_status in ('unverified', 'rejected', 'verified'));
end;
$$;

-- 4c. One page of the queue, with everything a card needs. Views:
--     ready     pending, and LinkedIn linked or a document sent (oldest first)
--     not_done  pending, step not done yet (oldest first)
--     rejected  most recent first
--     verified  alumni, most recent first
create or replace function public.admin_verification_queue(
  p_view text, p_q text default null, p_offset integer default 0, p_limit integer default 50
)
returns table (
  id uuid, full_name text, photo_url text, user_type text, role text, verification_status text,
  graduation_year integer, branch text, current_city text, company text, job_title text, bio text,
  linkedin_url text, usn text, rejection_reason text, created_at timestamptz, updated_at timestamptz,
  personal_email text, college_email text, provider text, signin_email text, email_confirmed boolean,
  method text, submitted_at timestamptz, linkedin_linked boolean, linkedin_name text, linkedin_email text,
  doc_count integer, ready boolean, total bigint
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v text := coalesce(p_view, 'ready');
  q text := nullif(trim(coalesce(p_q, '')), '');
  pat text;
begin
  if not public.is_verifier() then raise exception 'Not authorized'; end if;
  if v not in ('ready', 'not_done', 'rejected', 'verified') then v := 'ready'; end if;
  if q is not null then
    pat := '%' || replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
  with base as (
    select p.*,
           (p.verification_submitted_at is not null
            or exists (select 1 from public.verification_documents d where d.member_id = p.id)) as is_ready
      from public.profiles p
     where case v
             when 'verified' then p.verification_status = 'verified' and p.user_type = 'alumni'
             when 'rejected' then p.verification_status = 'rejected'
             else p.verification_status = 'unverified'
           end
  ),
  filtered as (
    select b.*
      from base b
     where (v not in ('ready', 'not_done') or b.is_ready = (v = 'ready'))
       and (pat is null
            or b.full_name ilike pat
            or b.usn ilike pat
            or exists (select 1 from auth.users u where u.id = b.id and u.email ilike pat)
            or exists (select 1 from public.member_contacts c
                        where c.member_id = b.id and (c.personal_email ilike pat or c.college_email ilike pat)))
  )
  select f.id, f.full_name::text, f.photo_url::text, f.user_type::text, f.role::text, f.verification_status::text,
         f.graduation_year::integer, f.branch::text, f.current_city::text, f.company::text, f.job_title::text, f.bio::text,
         f.linkedin_url::text, f.usn::text, f.rejection_reason::text, f.created_at, f.updated_at,
         c.personal_email::text, c.college_email::text,
         coalesce(u.raw_app_meta_data->>'provider', 'email')::text, u.email::text, u.email_confirmed_at is not null,
         f.verification_method::text, f.verification_submitted_at,
         i.user_id is not null,
         left(coalesce(i.identity_data->>'name',
                       nullif(trim(concat_ws(' ', i.identity_data->>'given_name', i.identity_data->>'family_name')), '')), 200)::text,
         left(i.identity_data->>'email', 320)::text,
         (select count(*)::int from public.verification_documents d where d.member_id = f.id),
         f.is_ready,
         count(*) over ()
    from filtered f
    left join auth.users u on u.id = f.id
    left join public.member_contacts c on c.member_id = f.id
    left join lateral (
      select x.user_id, x.identity_data
        from auth.identities x
       where x.user_id = f.id and x.provider = 'linkedin_oidc'
       order by x.created_at desc
       limit 1
    ) i on true
   order by
     case when v in ('ready', 'not_done') then coalesce(f.verification_submitted_at, f.created_at) end asc,
     case when v in ('rejected', 'verified') then f.updated_at end desc,
     f.id
   offset greatest(coalesce(p_offset, 0), 0)
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;

-- 4d. Approve, reject or move back to pending, one member or many.
--     Reject needs a reason (the member sees it). Approve returns the proof
--     files to delete; the app removes them from storage and then the rows.
--     Nobody decides on their own account; verifiers cannot touch admins or
--     members who are already verified.
create or replace function public.admin_decide_verification(p_ids uuid[], p_status text, p_note text default null)
returns table (member uuid, outcome text, proof_paths text[])
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  is_adm boolean := public.is_admin();
  note text := nullif(trim(coalesce(p_note, '')), '');
  saved text;
  r record;
begin
  if not public.is_verifier() then raise exception 'Not authorized'; end if;
  if p_status is null or p_status not in ('verified', 'rejected', 'unverified') then
    raise exception 'Choose approve, reject or move to pending.';
  end if;
  if p_status = 'rejected' and (note is null or char_length(note) < 5) then
    raise exception 'Give a reason for the rejection. The member sees it.';
  end if;
  if note is not null and char_length(note) > 500 then
    raise exception 'Keep the note under 500 characters.';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'Choose at least one member.'; end if;
  if cardinality(p_ids) > 100 then raise exception 'Choose at most 100 members at a time.'; end if;
  if p_status = 'unverified' and not is_adm then
    raise exception 'Only admins can move a member back to pending.';
  end if;

  if not is_adm then saved := private.as_system_begin(); end if;

  for r in
    select p.id as pid, p.verification_status::text as vs, p.role as prole
      from public.profiles p
     where p.id = any(p_ids)
     order by p.id
       for update
  loop
    member := r.pid;
    proof_paths := null;
    if r.pid = me then
      outcome := 'skipped_self';
    elsif r.vs = 'invited' or r.vs = p_status then
      outcome := 'skipped';
    elsif not is_adm and (r.prole = 'admin' or r.vs = 'verified') then
      outcome := 'skipped_not_allowed';
    else
      update public.profiles p
         set verification_status = p_status,
             rejection_reason = case when p_status = 'rejected' then note else null end
       where p.id = r.pid;
      insert into public.admin_audit_log (admin_id, action, target, details)
      values (me,
              'verification.' || case p_status when 'verified' then 'approve' when 'rejected' then 'reject' else 'unverify' end,
              r.pid::text,
              jsonb_build_object('note', note, 'from', r.vs, 'batch', cardinality(p_ids)));
      outcome := 'done';
      if p_status = 'verified' then
        proof_paths := array(select d.path from public.verification_documents d where d.member_id = r.pid);
      end if;
    end if;
    return next;
  end loop;

  if not is_adm then perform private.as_system_end(saved); end if;
end;
$$;

-- 4e. Tell the member: in-app now, and by email through the outbox below.
create table if not exists private.member_email_outbox (
  id         bigint generated always as identity primary key,
  member_id  uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('verified', 'rejected')),
  note       text,
  created_at timestamptz not null default now()
);
alter table private.member_email_outbox enable row level security;
create index if not exists member_email_outbox_member_idx on private.member_email_outbox (member_id);

create or replace function public.notify_member_verification()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  begin
    if new.verification_status is not distinct from old.verification_status
       or old.verification_status = 'invited'
       or new.verification_status not in ('verified', 'rejected') then
      return new;
    end if;
    insert into public.notifications (user_id, type, actor_id, title, body, link)
    values (
      new.id, 'verification', null,
      case when new.verification_status = 'verified'
           then 'You are verified'
           else 'Your verification was not approved' end,
      left(case when new.verification_status = 'verified'
                then 'Welcome to the BMSCE Alumni Network. The directory, messages and chapters are open to you now.'
                else 'Reason: ' || coalesce(nullif(trim(new.rejection_reason), ''), 'none given')
                     || '. Upload a clearer document or link LinkedIn and you go back to the queue.' end, 280),
      case when new.verification_status = 'verified' then '/directory' else '/profile' end);
    -- One email per member: a quick change of mind replaces the waiting one.
    delete from private.member_email_outbox o where o.member_id = new.id;
    insert into private.member_email_outbox (member_id, kind, note)
    values (new.id, new.verification_status::text, left(new.rejection_reason, 500));
  exception when others then
    raise warning 'notify_member_verification: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists profiles_notify_member_verification on public.profiles;
create trigger profiles_notify_member_verification
  after update of verification_status on public.profiles
  for each row execute function public.notify_member_verification();

-- The app server collects waiting emails with the server secret. Sent only
-- if the decision still stands.
create or replace function public.member_emails_claim(p_secret text, p_limit integer default 50)
returns table (member uuid, email text, full_name text, kind text, note text)
language plpgsql security definer set search_path = public
as $$
begin
  if not private.server_ok(p_secret) then raise exception 'Not authorized'; end if;
  delete from private.member_email_outbox o where o.created_at < now() - interval '3 days';
  return query
  with taken as (
    delete from private.member_email_outbox o
     where o.id in (
       select q.id from private.member_email_outbox q
        order by q.id
        limit least(greatest(coalesce(p_limit, 50), 1), 200)
        for update skip locked)
    returning o.member_id, o.kind, o.note
  )
  select t.member_id,
         coalesce(nullif(lower(trim(c.personal_email)), ''), lower(u.email))::text,
         p.full_name::text,
         t.kind,
         t.note
    from taken t
    join public.profiles p on p.id = t.member_id and p.verification_status::text = t.kind and p.banned_at is null
    join auth.users u on u.id = t.member_id
    left join public.member_contacts c on c.member_id = t.member_id
   where coalesce(nullif(lower(trim(c.personal_email)), ''), lower(u.email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
end;
$$;

-- 4f. A rejected member who uploads another document goes back to pending.
--     Named to run before 0054's verification_documents_admin_alert (AFTER
--     triggers fire in name order), so that alert sees them as pending and
--     tells the admins once. 0053's verification_documents_submitted is
--     unaffected (it only fills verification_method / submitted_at).
create or replace function public.verification_document_resubmit()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  saved text;
begin
  begin
    if exists (select 1 from public.profiles p
                where p.id = new.member_id and p.verification_status = 'rejected') then
      saved := private.as_system_begin();
      update public.profiles p
         set verification_status = 'unverified'
       where p.id = new.member_id and p.verification_status = 'rejected';
      perform private.as_system_end(saved);
    end if;
  exception when others then
    -- The block's set_config calls roll back with it: the claims are intact.
    raise warning 'verification_document_resubmit: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists verification_documents_a0_resubmit on public.verification_documents;
create trigger verification_documents_a0_resubmit
  after insert on public.verification_documents
  for each row execute function public.verification_document_resubmit();

-- ---------------------------------------------------------------------------
-- 5. Admin alerts (0054): verifiers get the verification queue alerts only,
--    in-app (and push through the ordinary push trigger), never email.
--    Copied from 0054; the changes are marked "0062".
-- ---------------------------------------------------------------------------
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
    select p.id, (p.role = 'admin') as is_adm
      from public.profiles p
     where p.suspended_at is null
       and (p.role = 'admin'
            -- 0062: verifiers hear about the verification queue, nothing else.
            or (cat = 'verification' and p.banned_at is null and p.verification_status = 'verified'
                and exists (select 1 from public.admin_roles r where r.profile_id = p.id and r.role = 'verifier')))
  loop
    -- Admins are not told about their own actions, except security alerts.
    if p_actor is not null and a.id = p_actor and not is_security then continue; end if;

    -- 0062: a verifier gets a plain notification (their notifications page
    -- lists it with the rest; the ordinary push trigger sends the push).
    if not a.is_adm then
      if p_dedupe is not null then
        if exists (select 1 from private.admin_alert_keys k where k.admin_id = a.id and k.dedupe_key = p_dedupe) then
          continue;
        end if;
      end if;
      insert into public.notifications (user_id, type, actor_id, title, body, link)
      values (a.id, 'staff_verification', p_actor, t, b, p_link)
      returning id into nid;
      if p_dedupe is not null then
        insert into private.admin_alert_keys (admin_id, dedupe_key, notification_id)
        values (a.id, p_dedupe, nid)
        on conflict (admin_id, dedupe_key) do nothing;
      end if;
      continue;
    end if;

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

-- Copied from 0054. 0062: the actor is private.current_actor(), so a
-- verifier's decision (written as the system, see section 0) is still
-- credited to them.
create or replace function public.admin_alert_profile_update()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  who text;
  actor text;
  actor_id uuid := private.current_actor();
  how text;
  recent integer;
begin
  begin
    who := coalesce(nullif(trim(new.full_name), ''), private.admin_alert_who(new.id));
    actor := case when actor_id is null then 'the system' else private.admin_alert_who(actor_id) end;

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
      recent := private.admin_alert_tick('decision:' || coalesce(actor_id::text, 'system'));
      if recent > 20 then
        perform private.notify_admins_rollup(
          'verify_decision_burst',
          actor || ' made ' || recent || ' verification decisions in the last 10 minutes',
          'Latest: ' || who || ' ' || new.verification_status || '.',
          '/admin/review?tab=verified',
          'decision-burst:' || coalesce(actor_id::text, 'system') || ':' || private.admin_alert_bucket());
      else
        perform private.admin_alert_deliver(
          'verify_decision',
          who || ' was ' || new.verification_status || ' by ' || actor,
          'Method: ' || how || '.',
          '/admin/review?tab=' || new.verification_status, new.id,
          'decision:' || new.id::text || ':' || new.verification_status || ':' || extract(epoch from now())::bigint::text,
          false, actor_id);
      end if;
    end if;

    -- Security: someone made or removed as admin. Always emails, at once.
    if new.role is distinct from old.role then
      perform private.admin_alert_deliver(
        'role_change',
        case when new.role = 'admin' then who || ' was made an admin by ' || actor
             else who || ' was removed as an admin by ' || actor end,
        'If this was not expected, check Admin activity and the members list now.',
        '/admin/activity', new.id,
        'role:' || new.id::text || ':' || new.role || ':' || extract(epoch from now())::bigint::text,
        false, actor_id);
    end if;

    -- Ban (also sets suspended_at, 0041) or a plain suspension.
    if new.banned_at is not null and old.banned_at is null then
      perform private.admin_alert_deliver(
        'ban', who || ' was banned by ' || actor,
        coalesce('Reason: ' || nullif(trim(new.banned_reason), ''), 'No reason recorded.'),
        '/admin/members', new.id,
        'ban:' || new.id::text || ':' || extract(epoch from new.banned_at)::bigint::text,
        false, actor_id);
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

-- ---------------------------------------------------------------------------
-- 6. Members: search by name, company, email or USN; filtered and paged.
--    Also feeds the CSV export (up to 5,000 rows).
-- ---------------------------------------------------------------------------
create or replace function public.admin_members_search(
  p_q text default null, p_type text default null, p_status text default null,
  p_batch integer default null, p_chapter uuid default null,
  p_offset integer default 0, p_limit integer default 40
)
returns table (
  id uuid, full_name text, user_type text, role text, verification_status text,
  graduation_year integer, branch text, current_city text, company text, job_title text,
  suspended_at timestamptz, suspended_reason text, banned_at timestamptz,
  created_at timestamptz, last_seen_at timestamptz, email text, usn text, verifier boolean, total bigint
)
language plpgsql stable security definer set search_path = public
as $$
declare
  q text := nullif(trim(coalesce(p_q, '')), '');
  pat text;
begin
  if not public.is_admin() then raise exception 'Not authorized'; end if;
  if q is not null then
    pat := '%' || replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
  select p.id, p.full_name::text, p.user_type::text, p.role::text, p.verification_status::text,
         p.graduation_year::integer, p.branch::text, p.current_city::text, p.company::text, p.job_title::text,
         p.suspended_at, p.suspended_reason::text, p.banned_at,
         p.created_at, p.last_seen_at,
         coalesce(nullif(c.personal_email, ''), u.email)::text,
         p.usn::text,
         exists (select 1 from public.admin_roles r where r.profile_id = p.id),
         count(*) over ()
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.member_contacts c on c.member_id = p.id
   where (pat is null
          or p.full_name ilike pat or p.company ilike pat or p.usn ilike pat
          or u.email ilike pat or c.personal_email ilike pat or c.college_email ilike pat)
     and (p_type is null or p.user_type = p_type)
     and (p_batch is null or p.graduation_year = p_batch)
     and (p_chapter is null or exists (
           select 1 from public.chapter_members m
            where m.chapter_id = p_chapter and m.profile_id = p.id and m.status = 'active'))
     and (case coalesce(p_status, '')
            when '' then true
            when 'banned' then p.banned_at is not null
            when 'suspended' then p.suspended_at is not null
            when 'admin' then p.role = 'admin'
            when 'verifier' then exists (select 1 from public.admin_roles r where r.profile_id = p.id)
            when 'invited' then p.verification_status = 'invited'
            when 'verified' then p.verification_status = 'verified'
            when 'unverified' then p.verification_status = 'unverified'
            when 'rejected' then p.verification_status = 'rejected'
            else true
          end)
   order by p.created_at desc, p.id
   offset greatest(coalesce(p_offset, 0), 0)
   limit least(greatest(coalesce(p_limit, 40), 1), 5000);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Reports: "hide the content and close".
-- ---------------------------------------------------------------------------
-- Drop whatever check currently constrains reports.resolution (its auto name
-- is reports_resolution_check, but drop any check mentioning the column to be
-- safe), then re-add it with 'content_hidden' allowed.
do $$
declare c text;
begin
  for c in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.reports'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%resolution%'
  loop
    execute format('alter table public.reports drop constraint %I', c);
  end loop;
end;
$$;
alter table public.reports add constraint reports_resolution_check
  check (resolution is null or resolution in ('dismissed', 'no_action', 'warned', 'suspended', 'banned', 'content_hidden'));

-- ---------------------------------------------------------------------------
-- 8. Event attendance: verifiers may view it. Patches whatever the latest
--    admin_event_attendance() is (0052, or a later events migration) by
--    swapping its is_admin() check for is_verifier(), so nothing else in it
--    is lost. A no-op once applied.
-- ---------------------------------------------------------------------------
do $$
declare
  f record;
  def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'admin_event_attendance'
  loop
    def := pg_get_functiondef(f.oid);
    if position('public.is_admin()' in def) > 0 then
      execute replace(def, 'public.is_admin()', 'public.is_verifier()');
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants (0031 pattern)
-- ---------------------------------------------------------------------------
revoke all on function private.as_system_begin() from public, anon, authenticated;
revoke all on function private.as_system_end(text) from public, anon, authenticated;
revoke all on function private.current_actor() from public, anon, authenticated;
revoke all on function public.is_verifier() from public, anon;
revoke all on function public.admin_set_verifier(uuid, boolean) from public, anon;
revoke all on function public.staff_audit(text, text, jsonb) from public, anon;
revoke all on function public.guard_admin_floor() from public, anon, authenticated;
revoke all on function public.audit_event_change() from public, anon, authenticated;
revoke all on function public.admin_verification_counts() from public, anon;
revoke all on function public.admin_verification_queue(text, text, integer, integer) from public, anon;
revoke all on function public.admin_decide_verification(uuid[], text, text) from public, anon;
revoke all on function public.notify_member_verification() from public, anon, authenticated;
revoke all on function public.member_emails_claim(text, integer) from public;
revoke all on function public.verification_document_resubmit() from public, anon, authenticated;
revoke all on function private.admin_alert_deliver(text, text, text, text, uuid, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.admin_alert_profile_update() from public, anon, authenticated;
revoke all on function public.admin_members_search(text, text, text, integer, uuid, integer, integer) from public, anon;

-- RLS helper, used by the policies above (all scoped to authenticated).
grant execute on function public.is_verifier() to authenticated;
grant execute on function public.admin_set_verifier(uuid, boolean) to authenticated;
grant execute on function public.staff_audit(text, text, jsonb) to authenticated;
grant execute on function public.admin_verification_counts() to authenticated;
grant execute on function public.admin_verification_queue(text, text, integer, integer) to authenticated;
grant execute on function public.admin_decide_verification(uuid[], text, text) to authenticated;
grant execute on function public.admin_members_search(text, text, text, integer, uuid, integer, integer) to authenticated;
-- Called by the app server with the anon key plus the server secret.
grant execute on function public.member_emails_claim(text, integer) to anon, authenticated;
