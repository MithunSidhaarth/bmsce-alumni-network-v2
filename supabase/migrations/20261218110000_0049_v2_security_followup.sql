-- 0049_v2_security_followup.sql
--
-- Follow-up to 0048_v2_security_hardening (PR #24): the holes from the
-- 2026-12-18 review that 0048 does not close. Apply 0048 FIRST, then this.
--
-- No begin/commit here: the CLI wraps each migration in one transaction.
-- Idempotent: create or replace / drop ... if exists. The only data change is
-- §1's backfill (banned rows with no suspension get suspended_at = banned_at).
--
-- Every function replaced here was copied from its latest definition:
--   is_admin, is_verified, is_chapter_lead   0024
--   enforce_ban_guard                         0041
--   posts_guard                               0033 (0024 before it)
--   suggest_for_noticeboard                   0025
--   push_subscribe, realtime_topic_ok         0035
-- 0048 does not redefine any of them.
--
-- As in 0048, auth.uid() IS NULL (cron, GoTrue, server flushers) is trusted
-- system context.

-- ===========================================================================
-- 1. Bans hold on their own, not only through suspended_at
--    Before: is_verified()/is_admin() looked only at suspended_at, and the
--    admin "Restore" button cleared suspended_at on a banned member, who
--    could then post and message again.
-- ===========================================================================
update public.profiles
   set suspended_at = banned_at,
       suspended_reason = coalesce(suspended_reason, banned_reason)
 where banned_at is not null and suspended_at is null;

-- A banned row is always a suspended row. Lifting the ban (applyBan in
-- src/app/admin/manage.ts) clears both columns in one update.
alter table public.profiles drop constraint if exists profiles_ban_implies_suspension;
alter table public.profiles add constraint profiles_ban_implies_suspension
  check (banned_at is null or suspended_at is not null);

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
-- is_admin / is_verified / is_chapter_lead keep their existing grants
-- (anon + authenticated): RLS policies evaluate them as the calling role, and
-- they only ever answer "false" for a visitor.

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
-- 2. Chapter leads: only while in good standing, only in their own chapter,
--    and only moderation (pin / hide / announce), never someone else's words.
-- ===========================================================================
-- A suspended or banned lead keeps the chapter_members row (an admin can
-- restore them) but loses lead powers while suspended.
create or replace function public.is_chapter_lead(p_chapter uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_verified() and exists (
    select 1 from public.chapter_members
    where chapter_id = p_chapter and profile_id = auth.uid() and status = 'active' and role = 'lead'
  );
$$;

-- Link previews: the server fetches the card for the first link in the body
-- (src/app/posts/actions.ts). A direct REST insert could store any title for
-- any URL, so the stored card must point at the body's first https link, keeps
-- only title / description, and its site label is the link's own host.
-- Mirrors firstUrl() in src/lib/linkPreview.ts.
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
  -- https only, plain host name, no credentials or port (safeTarget() refuses
  -- those too, so the server never stores a card for them).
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
  -- Lead powers come from the chapter the post is IN. On UPDATE that is the
  -- old row's chapter (chapter_id is reset below); computing it from
  -- new.chapter_id let a lead pin a forum post site-wide by "moving" it.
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
    new.link_preview := private.clean_link_preview(new.link_preview, new.body);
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
  new.link_preview := old.link_preview;
  new.mentions := old.mentions;
  if not privileged then
    if new.is_pinned is distinct from old.is_pinned or new.is_hidden is distinct from old.is_hidden then
      raise exception 'Only admins and chapter leads can pin or hide posts';
    end if;
    if new.kind is distinct from old.kind and (new.kind = 'announcement' or old.kind = 'announcement') then
      raise exception 'Only admins and chapter leads can change announcements';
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

-- ===========================================================================
-- 3. Push: endpoints must belong to a real browser push service (the app
--    server POSTs to whatever is stored, so any https URL was an SSRF).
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

-- ===========================================================================
-- 4. is_verified() on the last member-only entry points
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

-- Live DM channels (typing, read receipts): both people must still be members
-- in good standing on the reading side; a suspended or banned member keeps
-- read access to their history over REST but not the live channel.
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
