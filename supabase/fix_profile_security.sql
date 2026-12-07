-- ============================================================
-- Profile security fix — run in Supabase Dashboard → SQL Editor
-- Replaces supabase/fix_rls_user_profiles.sql.
--
-- Before: "write_own_profile" (FOR ALL USING id = auth.uid()) let any signed-in
-- user UPDATE their own row, including role → e.g. a Shift Supervisor could make
-- themselves Owner and open the Gold Room.
-- After:  users read their own row; admins (Owner, Manager) read and manage every row;
--         nobody but an admin can change role or employee_id.
-- ============================================================

drop policy if exists "own_profile"       on user_profiles;
drop policy if exists "read_own_profile"  on user_profiles;
drop policy if exists "write_own_profile" on user_profiles;
drop policy if exists "read_profiles"         on user_profiles;
drop policy if exists "owner_manage_profiles" on user_profiles;
drop policy if exists "update_own_profile"    on user_profiles;

create policy "read_profiles" on user_profiles for select
  using (id = auth.uid() or get_my_role() in ('Owner','Manager'));

create policy "owner_manage_profiles" on user_profiles for all
  using (get_my_role() in ('Owner','Manager')) with check (get_my_role() in ('Owner','Manager'));

-- Users may update their own name only.
create policy "update_own_profile" on user_profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

create or replace function guard_user_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null                      -- SQL editor / service role are exempt
     and coalesce(get_my_role(), '') not in ('Owner','Manager')
     and (new.role is distinct from old.role or new.employee_id is distinct from old.employee_id) then
    raise exception 'Only an admin (Owner/Manager) can change role or employee link';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_user_profile_role on user_profiles;
create trigger trg_guard_user_profile_role before update on user_profiles
  for each row execute function guard_user_profile_role();
