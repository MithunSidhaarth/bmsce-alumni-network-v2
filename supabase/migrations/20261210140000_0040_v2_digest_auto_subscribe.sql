-- Members are on the digest list by default. The public signup form is gone:
-- every account with a confirmed email address is subscribed once, and keeps
-- the one-click unsubscribe link in every email plus a switch in Edit profile.
--
-- Someone who has already unsubscribed (or bounced) is never put back by this
-- file or by the trigger: only the member's own switch re-subscribes them.

-- Subscribe a member whose email address is confirmed. Runs after
-- handle_new_user (trigger names fire in alphabetical order), so the profile
-- row exists. Fires on insert (Google and LinkedIn sign-ins arrive confirmed)
-- and when an email/password sign-up confirms its address.
create or replace function public.digest_auto_subscribe()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  em text := lower(trim(coalesce(new.email, '')));
begin
  if new.email_confirmed_at is null or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;
  insert into public.newsletter_subscribers (email, profile_id, consent_source)
  values (em, (select p.id from public.profiles p where p.id = new.id), 'member-signup')
  on conflict (email) do update
    set profile_id = coalesce(public.newsletter_subscribers.profile_id, excluded.profile_id);
  return new;
end;
$$;
revoke execute on function public.digest_auto_subscribe() from public, anon, authenticated;

drop trigger if exists on_auth_user_digest on auth.users;
create trigger on_auth_user_digest
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.digest_auto_subscribe();

-- The member's own switch in Edit profile. Uses the sign-in email address.
create or replace function public.digest_set_mine(p_on boolean)
returns text language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  em text;
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  select lower(trim(u.email)) into em from auth.users u where u.id = uid and u.email_confirmed_at is not null;
  if em is null or em = '' then
    raise exception 'Confirm your email address first.';
  end if;
  if not public.check_rate_limit('digest_set_mine:' || uid::text, 10, 3600) then
    raise exception 'Too many changes. Try again later.';
  end if;
  if p_on then
    insert into public.newsletter_subscribers (email, profile_id, consent_source)
    values (em, uid, 'member-settings')
    on conflict (email) do update
      set status = 'subscribed', consent_at = now(), unsubscribed_at = null,
          consent_source = 'member-settings',
          profile_id = coalesce(public.newsletter_subscribers.profile_id, uid);
    return 'subscribed';
  end if;
  update public.newsletter_subscribers
     set status = 'unsubscribed', unsubscribed_at = now()
   where email = em and status = 'subscribed';
  return 'unsubscribed';
end;
$$;
revoke execute on function public.digest_set_mine(boolean) from public, anon;
grant execute on function public.digest_set_mine(boolean) to authenticated;

-- Whether the signed-in member currently gets the digest.
create or replace function public.digest_mine()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
      from public.newsletter_subscribers s
      join auth.users u on lower(u.email) = s.email
     where u.id = auth.uid() and s.status = 'subscribed'
  );
$$;
revoke execute on function public.digest_mine() from public, anon;
grant execute on function public.digest_mine() to authenticated;

-- The public form is gone, so nobody calls this any more.
revoke execute on function public.newsletter_subscribe(text, text) from anon, authenticated;

-- One-time backfill: every existing member with a confirmed address, except
-- anyone already on the list in any state (so unsubscribes stand).
insert into public.newsletter_subscribers (email, profile_id, consent_source)
select distinct on (lower(trim(u.email))) lower(trim(u.email)), p.id, 'member-backfill'
  from auth.users u
  join public.profiles p on p.id = u.id
 where u.email_confirmed_at is not null
   and lower(trim(u.email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
 order by lower(trim(u.email)), u.created_at
on conflict (email) do nothing;
