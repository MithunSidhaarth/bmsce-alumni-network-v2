-- 0057 (was 0050 in PR #31): resumable email digests (+ event reminder reset).
--
-- Before: digest_claim flipped a digest to 'sending' and deliveries were only
-- written by digest_finish at the very end. If the function was killed part
-- way (timeout, deploy, crash) the digest sat in 'sending' forever, nothing
-- recorded who had already been emailed, and re-sending would email them all
-- again.
--
-- Now:
--   * newsletter_digests.claimed_at is a heartbeat: set on claim and on every
--     recorded batch, cleared when the sender pauses or finishes.
--   * digest_record() writes deliveries after every small batch.
--   * digest_pause() leaves a partly sent digest in 'sending' with no claim,
--     so the next cron run (or an admin "Resume") picks it up.
--   * digest_claim() also takes digests in 'sending' that are paused or whose
--     heartbeat is older than 15 minutes, and (as before) only returns
--     subscribers that have no 'sent' delivery for that digest, so a resume
--     never emails anyone twice.
--
-- Idempotent: safe to run more than once.

alter table public.newsletter_digests add column if not exists claimed_at timestamptz;

-- ---------------------------------------------------------------------------
-- digest_claim: latest definition was 0025. Same auth check and return shape.
-- ---------------------------------------------------------------------------
create or replace function public.digest_claim(p_secret text, p_digest uuid)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  d public.newsletter_digests%rowtype;
  stale constant interval := interval '15 minutes';
begin
  if not (public.is_admin() or private.server_ok(p_secret)) then raise exception 'Not authorized'; end if;
  if p_digest is null then
    -- Scheduled path: a due scheduled digest, or one left part-sent (paused
    -- or abandoned by a sender that stopped heart-beating).
    select * into d from public.newsletter_digests
     where (status = 'scheduled' and scheduled_at <= now())
        or (status = 'sending' and (claimed_at is null or claimed_at < now() - stale))
     order by (status = 'sending') desc, coalesce(scheduled_at, created_at)
     limit 1 for update skip locked;
  else
    select * into d from public.newsletter_digests
     where id = p_digest
       and (status in ('draft', 'scheduled', 'failed')
            or (status = 'sending' and (claimed_at is null or claimed_at < now() - stale)))
     for update;
  end if;
  if not found then return null; end if;
  update public.newsletter_digests
     set status = 'sending', last_error = null, claimed_at = now()
   where id = d.id;
  return jsonb_build_object(
    'id', d.id, 'subject', d.subject, 'preheader', d.preheader, 'intro', d.intro,
    'articles', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slug', a.slug, 'title', a.title, 'excerpt', a.excerpt, 'cover', a.cover_url,
        'category', a.category, 'author', a.author_name, 'minutes', a.reading_minutes
      ) order by array_position(d.article_ids, a.id)), '[]'::jsonb)
      from public.articles a where a.id = any (d.article_ids) and a.status = 'published'),
    'subscribers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'email', s.email, 'token', s.unsubscribe_token)), '[]'::jsonb)
      from public.newsletter_subscribers s
      where s.status = 'subscribed'
        and not exists (select 1 from public.newsletter_deliveries x
                        where x.digest_id = d.id and x.subscriber_id = s.id and x.status = 'sent'))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- digest_record: write one batch of results while the digest is sending.
-- Never downgrades a 'sent' delivery to 'failed'. Refreshes the heartbeat and
-- the running totals so the admin list shows progress.
-- ---------------------------------------------------------------------------
create or replace function public.digest_record(p_secret text, p_digest uuid, p_results jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  ok int; bad int;
begin
  if not (public.is_admin() or private.server_ok(p_secret)) then raise exception 'Not authorized'; end if;
  if not exists (select 1 from public.newsletter_digests where id = p_digest and status = 'sending') then
    raise exception 'Digest is not being sent';
  end if;
  insert into public.newsletter_deliveries (digest_id, subscriber_id, status, provider_id, error)
  select p_digest, (r->>'id')::uuid, r->>'status', r->>'provider_id', left(r->>'error', 500)
  from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
  where r->>'status' in ('sent', 'failed')
    and exists (select 1 from public.newsletter_subscribers s where s.id = (r->>'id')::uuid)
  on conflict (digest_id, subscriber_id) do update
    set status = excluded.status, provider_id = excluded.provider_id, error = excluded.error, created_at = now()
    where public.newsletter_deliveries.status <> 'sent';
  update public.newsletter_subscribers s set status = 'bounced'
   from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
   where s.id = (r->>'id')::uuid and r->>'bounced' = 'true';
  select count(*) filter (where status = 'sent'), count(*) filter (where status = 'failed')
    into ok, bad from public.newsletter_deliveries where digest_id = p_digest;
  update public.newsletter_digests
     set claimed_at = now(), recipients = ok + bad, delivered = ok, failed = bad
   where id = p_digest;
end;
$$;

-- ---------------------------------------------------------------------------
-- digest_pause: the sender ran out of time. Leave the digest in 'sending'
-- with no claim so the next run resumes it straight away.
-- ---------------------------------------------------------------------------
create or replace function public.digest_pause(p_secret text, p_digest uuid, p_note text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not (public.is_admin() or private.server_ok(p_secret)) then raise exception 'Not authorized'; end if;
  update public.newsletter_digests
     set claimed_at = null,
         last_error = left(coalesce(p_note, 'Paused part-way; the rest go out on the next run.'), 1000)
   where id = p_digest and status = 'sending';
end;
$$;

-- ---------------------------------------------------------------------------
-- digest_finish: latest definition was 0025. Same signature and behaviour,
-- plus: clears the heartbeat, never downgrades a 'sent' delivery, and only
-- touches a digest that is actually sending.
-- ---------------------------------------------------------------------------
create or replace function public.digest_finish(p_secret text, p_digest uuid, p_results jsonb, p_error text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  ok int; bad int;
begin
  if not (public.is_admin() or private.server_ok(p_secret)) then raise exception 'Not authorized'; end if;
  insert into public.newsletter_deliveries (digest_id, subscriber_id, status, provider_id, error)
  select p_digest, (r->>'id')::uuid, r->>'status', r->>'provider_id', left(r->>'error', 500)
  from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
  where r->>'status' in ('sent', 'failed')
    and exists (select 1 from public.newsletter_subscribers s where s.id = (r->>'id')::uuid)
  on conflict (digest_id, subscriber_id) do update
    set status = excluded.status, provider_id = excluded.provider_id, error = excluded.error, created_at = now()
    where public.newsletter_deliveries.status <> 'sent';
  update public.newsletter_subscribers s set status = 'bounced'
   from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
   where s.id = (r->>'id')::uuid and r->>'bounced' = 'true';
  select count(*) filter (where status = 'sent'), count(*) filter (where status = 'failed')
    into ok, bad from public.newsletter_deliveries where digest_id = p_digest;
  update public.newsletter_digests
     set status = case when p_error is not null and ok = 0 then 'failed' else 'sent' end,
         sent_at = case when ok > 0 then now() else sent_at end,
         recipients = ok + bad, delivered = ok, failed = bad, last_error = left(p_error, 1000),
         claimed_at = null
   where id = p_digest and status = 'sending';
end;
$$;

-- Same exposure as digest_claim / digest_finish (0031): no blanket PUBLIC
-- grant; callable by the server routes (anon key + server secret) and by
-- admins, and every function checks is_admin() or the server secret itself.
revoke execute on function public.digest_record(text, uuid, jsonb) from public;
revoke execute on function public.digest_pause(text, uuid, text) from public;
grant execute on function public.digest_record(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.digest_pause(text, uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Event reminders: when an event's date changes, everyone who was already
-- reminded about the old date is reminded again about the new one.
-- (Admins cannot update other members' RSVPs under RLS, so this is a
-- definer trigger rather than an app-side update.)
-- ---------------------------------------------------------------------------
create or replace function public.events_reset_reminders()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.event_date is distinct from old.event_date then
    update public.event_rsvps set reminded_at = null
     where event_id = new.id and reminded_at is not null;
  end if;
  return null;
end;
$$;
revoke execute on function public.events_reset_reminders() from public, anon, authenticated;

drop trigger if exists events_reset_reminders on public.events;
create trigger events_reset_reminders
  after update of event_date on public.events
  for each row execute function public.events_reset_reminders();
