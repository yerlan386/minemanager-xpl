-- ============================================================
-- Role-based RLS hardening — run in Supabase Dashboard → SQL Editor
-- (after schema.sql and fix_profile_security.sql). Safe to re-run.
--
-- Before: almost every table had  FOR ALL USING (auth.role() = 'authenticated'),
-- so any signed-in user (e.g. HR/Admin) could read and rewrite production,
-- procurement, permits, fault logs, etc. through the API, whatever the UI showed.
-- After: writes follow the Role Access Matrix in the handoff spec (v1.0).
-- Reads stay open where the Dashboard / Reports need them for every role.
-- Also: submitted shift handovers are locked, Gold Room rows can't be deleted.
--
-- Roles: Manager, Engineer, Finance, Goldroom (current accounts) + legacy names.
-- Keep in step with src/lib/roles.js.
-- ============================================================

create or replace function has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role from user_profiles where id = auth.uid()) = any(roles), false)
$$;

-- Drop the blanket policies --------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'employees','shift_handovers','production_logs','si91_log','incidents','toolbox_talks',
    'first_aid_log','ppe_issuance','permits','visitor_log','fault_log','consumables',
    'equipment_hours','fuel_log','breakdowns','hire_billing','purchase_requests','spend_log'
  ] loop
    execute format('drop policy if exists "auth_read" on %I', t);
    execute format('drop policy if exists "auth_write" on %I', t);
    execute format('drop policy if exists "rbac_read" on %I', t);
    execute format('drop policy if exists "rbac_insert" on %I', t);
    execute format('drop policy if exists "rbac_update" on %I', t);
    execute format('drop policy if exists "rbac_delete" on %I', t);
  end loop;
end $$;

-- Helper to create the 4 policies for one table.
create or replace function pg_temp.rbac(t text, read_roles text[], write_roles text[], insert_roles text[] default null)
returns void language plpgsql as $$
declare
  r text := case when read_roles is null then 'auth.uid() is not null'
                 else format('has_role(variadic %L::text[])', read_roles) end;
  w text := format('has_role(variadic %L::text[])', write_roles);
  i text := format('has_role(variadic %L::text[])', coalesce(insert_roles, write_roles));
begin
  execute format('create policy "rbac_read"   on %I for select using (%s)', t, r);
  execute format('create policy "rbac_insert" on %I for insert with check (%s)', t, i);
  execute format('create policy "rbac_update" on %I for update using (%s) with check (%s)', t, w, w);
  execute format('create policy "rbac_delete" on %I for delete using (%s)', t, w);
end $$;

-- Role groups ------------------------------------------------------------------
-- Accounts today: Manager (full admin), Engineer (shift, plant, maintenance, HSE),
-- Finance (HR/payroll, procurement, spend, hire billing), Goldroom (Gold Room only).
-- Legacy role names stay in the lists so older profiles keep working.
--   ADMIN  = Owner, Mine Manager, Manager
-- (null read list = every signed-in user may read)

select pg_temp.rbac('employees',        null, array['Owner','Mine Manager','Manager','Camp Manager','HR/Admin','Finance']);
select pg_temp.rbac('shift_handovers',  null, array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor']);
select pg_temp.rbac('production_logs',  null, array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor']);
select pg_temp.rbac('si91_log',         null, array['Owner','Mine Manager','Manager'],
                    array['Owner','Mine Manager','Manager','Engineer','Finance','Goldroom','Camp Manager','Shift Supervisor','Metallurgist','HSE Officer','HR/Admin']);
select pg_temp.rbac('permits',          null, array['Owner','Mine Manager','Manager','Engineer','HSE Officer']);

select pg_temp.rbac('incidents',        array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer'], array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer']);
select pg_temp.rbac('toolbox_talks',    array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer'], array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer']);
select pg_temp.rbac('first_aid_log',    array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer'], array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer']);
select pg_temp.rbac('ppe_issuance',     array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer'], array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','HSE Officer']);
select pg_temp.rbac('visitor_log',      array['Owner','Mine Manager','Manager','Engineer','HSE Officer'], array['Owner','Mine Manager','Manager','Engineer','HSE Officer']);

-- Maintenance & fleet: Engineer runs it; supervisors may log faults; Finance can see costs
select pg_temp.rbac('fault_log',        array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor'], array['Owner','Mine Manager','Manager','Engineer'],
                    array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor']);
select pg_temp.rbac('consumables',      array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','Finance'], array['Owner','Mine Manager','Manager','Engineer']);
select pg_temp.rbac('equipment_hours',  array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','Finance'], array['Owner','Mine Manager','Manager','Engineer']);
select pg_temp.rbac('fuel_log',         array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','Finance'], array['Owner','Mine Manager','Manager','Engineer']);
select pg_temp.rbac('breakdowns',       array['Owner','Mine Manager','Manager','Engineer','Shift Supervisor','Finance'], array['Owner','Mine Manager','Manager','Engineer']);
select pg_temp.rbac('hire_billing',     array['Owner','Mine Manager','Manager','Engineer','Finance'], array['Owner','Mine Manager','Manager','Finance']);

-- Procurement: anyone can raise a request; Finance + admins approve and run POs and spend
select pg_temp.rbac('purchase_requests', null, array['Owner','Mine Manager','Manager','Finance'],
                    array['Owner','Mine Manager','Manager','Engineer','Finance','Goldroom','Camp Manager','Shift Supervisor','Metallurgist','HSE Officer','HR/Admin']);
select pg_temp.rbac('spend_log',        array['Owner','Mine Manager','Manager','Finance'], array['Owner','Mine Manager','Manager','Finance']);

-- HR: payroll, leave, notes — admins, Finance, HR/Admin
do $$
declare t text;
begin
  foreach t in array array['payroll','leave_records','disciplinary'] loop
    execute format('drop policy if exists "hr_read" on %I', t);
    execute format('drop policy if exists "hr_write" on %I', t);
    execute format('create policy "hr_read" on %I for select using (has_role(%L, %L, %L, %L, %L))', t, 'Owner','Mine Manager','Manager','Finance','HR/Admin');
    execute format('create policy "hr_write" on %I for all using (has_role(%L, %L, %L, %L, %L)) with check (has_role(%L, %L, %L, %L, %L))', t,
                   'Owner','Mine Manager','Manager','Finance','HR/Admin','Owner','Mine Manager','Manager','Finance','HR/Admin');
  end loop;
end $$;

-- Gold Room: Owner, Mine Manager, Manager, Metallurgist, Goldroom. Insert + read only.
do $$
declare t text;
begin
  foreach t in array array['goldroom_cleanups','goldroom_pours','goldroom_custody'] loop
    execute format('drop policy if exists "goldroom_read" on %I', t);
    execute format('drop policy if exists "goldroom_insert" on %I', t);
    execute format('create policy "goldroom_read" on %I for select using (has_role(%L, %L, %L, %L, %L))', t, 'Owner','Mine Manager','Manager','Metallurgist','Goldroom');
    execute format('create policy "goldroom_insert" on %I for insert with check (has_role(%L, %L, %L, %L, %L))', t, 'Owner','Mine Manager','Manager','Metallurgist','Goldroom');
  end loop;
end $$;

-- Attendance: corrections by admins, Engineer (crews), Finance (payroll) and legacy supervisors
drop policy if exists "attendance_update_mgr" on attendance;
create policy "attendance_update_mgr" on attendance for update
  using (has_role('Owner','Mine Manager','Manager','Engineer','Finance','HR/Admin','Shift Supervisor'));

-- Submitted handovers are locked --------------------------------------------
create or replace function lock_submitted_handover() returns trigger language plpgsql as $$
begin
  if old.submitted then
    raise exception 'This handover was submitted and is locked';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_lock_submitted_handover on shift_handovers;
create trigger trg_lock_submitted_handover before update or delete on shift_handovers
  for each row execute function lock_submitted_handover();

-- Gold Room: block deletes too (updates were already blocked) -----------------
drop trigger if exists no_delete_cleanups on goldroom_cleanups;
drop trigger if exists no_delete_pours    on goldroom_pours;
drop trigger if exists no_delete_custody  on goldroom_custody;
create trigger no_delete_cleanups before delete on goldroom_cleanups for each row execute function prevent_goldroom_update();
create trigger no_delete_pours    before delete on goldroom_pours    for each row execute function prevent_goldroom_update();
create trigger no_delete_custody  before delete on goldroom_custody  for each row execute function prevent_goldroom_update();
