-- 0046: proof of being a BMSCE student or alum, for members who did not sign
-- up with a college address. These are identity documents (ID cards, fee
-- receipts, transcripts), so:
--   * the bucket is PRIVATE: no public URLs; admins read through short-lived
--     signed URLs, and members can only see their own files;
--   * every file sits in the uploader's own folder: <uid>/<random>.<ext>;
--   * the bucket itself rejects anything over 10 MB or not an image/PDF;
--   * a member holds at most 5 files, and approving a member deletes them
--     (see approveMember in src/app/admin/actions.ts).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'verification-proofs', 'verification-proofs', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

drop policy if exists "verification-proofs read own or admin" on storage.objects;
create policy "verification-proofs read own or admin" on storage.objects
  for select using (
    bucket_id = 'verification-proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- Files already in a member's folder, so the bucket caps uploads too, not
-- just the rows that describe them.
create or replace function public.verification_proof_files(p_member uuid)
returns integer language sql stable security definer set search_path = public, storage
as $$
  select count(*)::int from storage.objects
  where bucket_id = 'verification-proofs' and (storage.foldername(name))[1] = p_member::text;
$$;
revoke all on function public.verification_proof_files(uuid) from public, anon;
grant execute on function public.verification_proof_files(uuid) to authenticated;

drop policy if exists "verification-proofs owner write" on storage.objects;
create policy "verification-proofs owner write" on storage.objects
  for insert with check (
    bucket_id = 'verification-proofs'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.verification_proof_files(auth.uid()) < 5
  );

-- No update policy: a file is replaced by deleting it and uploading again.

drop policy if exists "verification-proofs owner or admin delete" on storage.objects;
create policy "verification-proofs owner or admin delete" on storage.objects
  for delete using (
    bucket_id = 'verification-proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- One row per uploaded file, so the admin queue knows what each one is.
create table if not exists public.verification_documents (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.profiles(id) on delete cascade,
  kind        text not null check (kind in ('id_card', 'fee_receipt', 'transcript', 'other')),
  path        text not null unique,
  file_name   text not null check (char_length(file_name) between 1 and 200),
  mime_type   text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf')),
  size_bytes  integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_at  timestamptz not null default now(),
  -- The file must live in the member's own folder of the private bucket.
  constraint verification_documents_path_owner check (split_part(path, '/', 1) = member_id::text)
);

create index if not exists verification_documents_member_idx
  on public.verification_documents (member_id, created_at);

alter table public.verification_documents enable row level security;

drop policy if exists verification_documents_select on public.verification_documents;
create policy verification_documents_select on public.verification_documents
  for select using (member_id = auth.uid() or public.is_admin());

drop policy if exists verification_documents_insert on public.verification_documents;
create policy verification_documents_insert on public.verification_documents
  for insert with check (member_id = auth.uid());

drop policy if exists verification_documents_delete on public.verification_documents;
create policy verification_documents_delete on public.verification_documents
  for delete using (member_id = auth.uid() or public.is_admin());

-- At most 5 files per member, so the bucket cannot be used as free storage.
create or replace function public.limit_verification_documents()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.verification_documents where member_id = new.member_id) >= 5 then
    raise exception 'You can upload up to 5 files. Remove one first.';
  end if;
  return new;
end;
$$;

drop trigger if exists verification_documents_limit on public.verification_documents;
create trigger verification_documents_limit
  before insert on public.verification_documents
  for each row execute function public.limit_verification_documents();

revoke all on public.verification_documents from anon;
grant select, insert, delete on public.verification_documents to authenticated;
