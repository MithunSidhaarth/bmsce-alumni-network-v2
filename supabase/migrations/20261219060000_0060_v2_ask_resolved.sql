-- 0060: asks and offers can be marked answered (or filled).
--
-- posts.resolved_at is set by the post's author from the post menu
-- (app/posts/actions.ts setResolved). Post editing needs no schema change:
-- posts_update already lets authors update their own rows, and posts_guard
-- (latest in 0033) freezes everything except the title, body, kind and the
-- moderation flags, and stamps updated_at when the title or body changes.
-- That guard is not replaced here; a separate trigger looks after the new
-- column so none of posts_guard's hardening is touched.
--
-- Idempotent: safe to run twice.

alter table public.posts add column if not exists resolved_at timestamptz;

-- Only the author may mark their own ask or offer, and only asks and offers
-- carry the mark. Anyone else's change to the column is quietly undone, and a
-- new post always starts open.
create or replace function public.posts_resolved_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.resolved_at := null;
    end if;
    return new;
  end if;
  if new.resolved_at is distinct from old.resolved_at then
    if auth.uid() is not null
       and (auth.uid() is distinct from old.author_id or old.kind not in ('ask', 'offer')) then
      new.resolved_at := old.resolved_at;
    elsif new.resolved_at is not null then
      new.resolved_at := now();
    end if;
  end if;
  return new;
end;
$$;

-- Trigger functions are never called through the API (the 0031 pattern).
revoke execute on function public.posts_resolved_guard() from public, anon, authenticated;

drop trigger if exists posts_resolved_guard on public.posts;
create trigger posts_resolved_guard
  before insert or update of resolved_at on public.posts
  for each row execute function public.posts_resolved_guard();

-- Open asks are what members look for.
create index if not exists posts_open_asks_idx
  on public.posts (created_at desc)
  where kind in ('ask', 'offer') and resolved_at is null;
