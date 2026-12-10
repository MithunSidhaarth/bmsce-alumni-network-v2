-- Email and password sign-up is open to anyone (Hotmail, Yahoo, any address),
-- so admins need to see how each pending member signed up. Accounts that did
-- not come through Google, LinkedIn or a college address are reviewed by
-- hand: handle_new_user already leaves them unverified, and nothing here
-- changes that.

create or replace function public.admin_signin_methods(p_ids uuid[])
returns table (id uuid, provider text, email text, email_confirmed boolean, providers text[])
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;
  return query
  select u.id,
         coalesce(u.raw_app_meta_data->>'provider', 'email'),
         u.email::text,
         u.email_confirmed_at is not null,
         coalesce(array(select jsonb_array_elements_text(u.raw_app_meta_data->'providers')), array[]::text[])
    from auth.users u
   where u.id = any(p_ids)
   limit 200;
end;
$$;
revoke all on function public.admin_signin_methods(uuid[]) from public, anon;
grant execute on function public.admin_signin_methods(uuid[]) to authenticated;
