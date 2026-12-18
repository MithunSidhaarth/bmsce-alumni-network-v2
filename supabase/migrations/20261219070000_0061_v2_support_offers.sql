-- 0061: Support the Network (Give Back).
--
-- Members offer something to the Network or the college: sponsoring an event,
-- internships at their company, a guest lecture, a scholarship pledge or
-- mentoring. Each offer is one row here; the alumni office reads them in
-- /admin/support and follows up by email.
--
-- Access:
--   * a signed-in, onboarded member who is not banned or suspended can insert
--     their own row (status 'new', no admin fields set);
--   * a member can read their own offers (to show "we have your offer");
--   * admins (public.is_admin(): role admin and not suspended) read, update
--     and delete every row;
--   * anon has no access at all.
-- Rate limit: 5 offers per member per day, enforced in a BEFORE INSERT trigger
-- through public.check_rate_limit (the same buckets as every other feature).
--
-- Idempotent: safe to run more than once.

create table if not exists public.support_offers (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('event_sponsorship', 'internships', 'guest_lecture', 'scholarship_pledge', 'mentoring')),
  organisation    text check (organisation is null or char_length(organisation) <= 200),
  details         text not null check (char_length(btrim(details)) between 10 and 2000),
  contact_note    text check (contact_note is null or char_length(contact_note) <= 200),
  status          text not null default 'new' check (status in ('new', 'in_progress', 'done', 'declined')),
  admin_note      text check (admin_note is null or char_length(admin_note) <= 1000),
  handled_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists support_offers_created_idx on public.support_offers (created_at desc);
create index if not exists support_offers_profile_idx on public.support_offers (profile_id);
create index if not exists support_offers_status_idx on public.support_offers (status);

alter table public.support_offers enable row level security;

-- Table privileges: nothing for anon; members insert and read, admins (via RLS)
-- also update and delete.
revoke all on table public.support_offers from public, anon, authenticated;
grant select, insert, update, delete on table public.support_offers to authenticated;

drop policy if exists support_offers_insert_own on public.support_offers;
create policy support_offers_insert_own on public.support_offers
  for insert to authenticated
  with check (
    profile_id = auth.uid()
    and status = 'new'
    and admin_note is null
    and handled_by is null
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and coalesce(p.onboarded, false)
        and p.banned_at is null
        and p.suspended_at is null
    )
  );

drop policy if exists support_offers_select on public.support_offers;
create policy support_offers_select on public.support_offers
  for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());

drop policy if exists support_offers_update_admin on public.support_offers;
create policy support_offers_update_admin on public.support_offers
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists support_offers_delete_admin on public.support_offers;
create policy support_offers_delete_admin on public.support_offers
  for delete to authenticated
  using (public.is_admin());

-- Rate limit and housekeeping on insert; updated_at on update.
create or replace function public.support_offers_before_write()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Admins adding a row by hand are not limited; everyone else is.
    if not public.is_admin() then
      if auth.uid() is null then
        raise exception 'Sign in to offer support.' using errcode = '28000';
      end if;
      if not public.check_rate_limit('support_offer:' || auth.uid()::text, 5, 86400) then
        raise exception 'You have sent several offers today. Please try again tomorrow.' using errcode = 'P0001';
      end if;
    end if;
    new.details := btrim(new.details);
    new.organisation := nullif(btrim(coalesce(new.organisation, '')), '');
    new.contact_note := nullif(btrim(coalesce(new.contact_note, '')), '');
    new.created_at := now();
    new.updated_at := now();
  else
    -- Only the follow-up fields change after submission.
    new.id := old.id;
    new.profile_id := old.profile_id;
    new.kind := old.kind;
    new.organisation := old.organisation;
    new.details := old.details;
    new.contact_note := old.contact_note;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.support_offers_before_write() from public, anon, authenticated;

drop trigger if exists support_offers_before_write on public.support_offers;
create trigger support_offers_before_write
  before insert or update on public.support_offers
  for each row execute function public.support_offers_before_write();
