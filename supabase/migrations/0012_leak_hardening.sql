-- Leak hardening.
--
-- 1. clinic_has_access(p_clinic_id) / clinic_access_ends_at(p_clinic_id) were
--    callable by any signed-in user for ANY clinic id, revealing whether
--    another clinic has paid. Revoke them from API roles; the billing
--    trigger keeps using them (it runs as the function owner). Signed-in
--    users get a no-argument version scoped to their own clinic.
-- 2. tables_without_rls(): lets the e2e suite assert that every table in
--    the public schema has row-level security enabled, so a new table can
--    never ship readable by every signed-in user by accident. Service role only.

revoke execute on function clinic_has_access(uuid) from public, anon, authenticated;
revoke execute on function clinic_access_ends_at(uuid) from public, anon, authenticated;

create or replace function my_clinic_has_access()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select clinic_has_access(my_clinic_id())
$$;

revoke execute on function my_clinic_has_access() from public, anon;
grant execute on function my_clinic_has_access() to authenticated;

create or replace function tables_without_rls()
returns setof text
language sql
security definer
set search_path = public, pg_catalog
stable
as $$
  select c.relname::text
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not c.relrowsecurity
$$;

revoke execute on function tables_without_rls() from public, anon, authenticated;
grant execute on function tables_without_rls() to service_role;
