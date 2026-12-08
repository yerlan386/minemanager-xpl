-- ============================================================================
-- Build instructions v1.0, step 1: six roles, permission matrix, user
-- management, audit history.  Plus step 2 server-side number checks.
--
-- Run once in Supabase -> SQL Editor (safe to re-run).  Keeps all data.
-- Roles after this script: Manager, Engineer, HR, Finance, Goldroom, HSE.
-- No passwords in this file.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Roles: six only, accounts can be switched off
-- ---------------------------------------------------------------------------
alter table user_profiles add column if not exists active boolean not null default true;

alter table user_profiles drop constraint if exists user_profiles_role_check;
update user_profiles set role = 'HR'  where role = 'HR/Admin';
update user_profiles set role = 'HSE' where role = 'HSE Officer';
update user_profiles set role = 'Manager'  where role in ('Owner', 'Mine Manager', 'Camp Manager', 'Shift Supervisor');
update user_profiles set role = 'Goldroom' where role = 'Metallurgist';
alter table user_profiles add constraint user_profiles_role_check
  check (role in ('Manager', 'Engineer', 'HR', 'Finance', 'Goldroom', 'HSE'));

-- Role of the signed-in user; null when the account is switched off.
create or replace function get_my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from user_profiles where id = auth.uid() and active
$$;

create or replace function has_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role from user_profiles where id = auth.uid() and active) = any(roles), false)
$$;

-- ---------------------------------------------------------------------------
-- 2. Audit history: who did what, when.  Nobody can edit or delete it.
-- ---------------------------------------------------------------------------
create table if not exists audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_name  text,
  actor_role  text,
  action      text not null,          -- insert, update, delete, sign_in, sign_in_failed, account_locked, export, user_created ...
  table_name  text,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb,
  device      text,
  place       text
);
create index if not exists audit_log_at_idx on audit_log (at desc);
create index if not exists audit_log_table_idx on audit_log (table_name, record_id);
alter table audit_log enable row level security;

drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select using (has_role('Manager'));
-- no insert/update/delete policies: rows are written only by the functions below

create or replace function audit_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'Audit history cannot be changed or deleted';
end $$;
drop trigger if exists audit_no_change on audit_log;
create trigger audit_no_change before update or delete on audit_log
  for each row execute function audit_immutable();

create or replace function write_audit(p_action text, p_table text, p_record text,
                                       p_old jsonb, p_new jsonb, p_device text default null, p_place text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_role text;
begin
  select name, role into v_name, v_role from user_profiles where id = auth.uid();
  insert into audit_log (actor_id, actor_name, actor_role, action, table_name, record_id, old_data, new_data, device, place)
  values (auth.uid(), v_name, v_role, p_action, p_table, p_record, p_old, p_new, p_device, p_place);
end $$;
revoke all on function write_audit(text, text, text, jsonb, jsonb, text, text) from public, anon, authenticated;

create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  v_id := coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id');
  perform write_audit(lower(tg_op), tg_table_name, v_id,
                      case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
                      case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables
           where schemaname = 'public' and tablename <> 'audit_log'
  loop
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
end $$;

-- Events the app reports itself (sign in, export, reset link sent ...)
create or replace function log_event(p_action text, p_details jsonb default null,
                                     p_device text default null, p_place text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_action not in ('sign_in', 'sign_out', 'export', 'reset_link_sent', 'screen_locked', 'screen_unlocked') then
    raise exception 'Unknown event';
  end if;
  perform write_audit(p_action, null, null, null, p_details, left(p_device, 300), left(p_place, 100));
end $$;
grant execute on function log_event(text, jsonb, text, text) to authenticated;

-- Failed sign-in: logged; five failures in 15 minutes lock the account for 15 minutes.
create or replace function log_signin_failure(p_email text, p_device text default null)
returns text language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid; v_fails int;
begin
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  insert into audit_log (actor_id, action, new_data, device)
  values (v_uid, 'sign_in_failed', jsonb_build_object('email', lower(trim(p_email))), left(p_device, 300));
  if v_uid is null then return 'ok'; end if;
  select count(*) into v_fails from audit_log
   where action = 'sign_in_failed' and actor_id = v_uid and at > now() - interval '15 minutes'
     and at > coalesce((select max(at) from audit_log where action in ('sign_in','account_locked') and actor_id = v_uid), '-infinity');
  if v_fails >= 5 then
    update auth.users set banned_until = now() + interval '15 minutes'
     where id = v_uid and (banned_until is null or banned_until < now() + interval '15 minutes')
       and exists (select 1 from user_profiles where id = v_uid and active);
    insert into audit_log (actor_id, action, new_data)
    values (v_uid, 'account_locked', jsonb_build_object('email', lower(trim(p_email)), 'until', now() + interval '15 minutes'));
    return 'locked';
  end if;
  return 'ok';
end $$;
grant execute on function log_signin_failure(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. User management: Manager only, enforced here.  New users get a
--    set-password link.  Manager may also set a temporary password
--    (Manager full access, Earl 8 Dec 2026); nobody can read a password.
-- ---------------------------------------------------------------------------
drop policy if exists owner_manage_profiles on user_profiles;
drop policy if exists read_profiles on user_profiles;
drop policy if exists update_own_profile on user_profiles;
drop policy if exists profiles_read on user_profiles;
create policy profiles_read on user_profiles for select
  using (id = auth.uid() or has_role('Manager'));
-- no insert/update/delete policies: changes go through the admin_* functions

create or replace function guard_user_profile_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- only the admin functions (running as the table owner) change role, link or active flag
  if current_setting('app.admin_change', true) is distinct from 'on'
     and auth.uid() is not null
     and (new.role is distinct from old.role or new.employee_id is distinct from old.employee_id
          or new.active is distinct from old.active) then
    raise exception 'Only the Manager can change a role, staff link or active status';
  end if;
  return new;
end $$;

create or replace function admin_list_users()
returns table (id uuid, name text, email text, role text, active boolean, employee_id text,
               last_sign_in_at timestamptz, locked_until timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not has_role('Manager') then raise exception 'Only the Manager can manage users'; end if;
  return query
    select p.id, p.name, u.email::text, p.role, p.active, p.employee_id, u.last_sign_in_at,
           case when u.banned_until > now() and p.active then u.banned_until end, p.created_at
    from user_profiles p join auth.users u on u.id = p.id
    order by p.active desc, p.role, p.name;
end $$;
grant execute on function admin_list_users() to authenticated;

create or replace function admin_create_user(p_email text, p_name text, p_role text, p_employee_id text default null)
returns uuid language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_id uuid := gen_random_uuid(); v_email text := lower(trim(p_email));
begin
  if not has_role('Manager') then raise exception 'Only the Manager can add users'; end if;
  if p_role not in ('Manager','Engineer','HR','Finance','Goldroom','HSE') then
    raise exception 'Role must be one of Manager, Engineer, HR, Finance, Goldroom, HSE';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Full name is required'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'A user with this email already exists';
  end if;
  -- random password nobody knows; the person sets their own through the reset link
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(encode(gen_random_bytes(24), 'base64'), gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', jsonb_build_object('name', trim(p_name)), now(), now(),
          '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now());
  perform set_config('app.admin_change', 'on', true);
  insert into user_profiles (id, name, role, employee_id, active)
  values (v_id, trim(p_name), p_role, nullif(p_employee_id, ''), true);
  return v_id;
end $$;
grant execute on function admin_create_user(text, text, text, text) to authenticated;

create or replace function admin_update_user(p_id uuid, p_name text, p_role text, p_active boolean, p_employee_id text default null)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not has_role('Manager') then raise exception 'Only the Manager can change users'; end if;
  if p_role not in ('Manager','Engineer','HR','Finance','Goldroom','HSE') then
    raise exception 'Role must be one of Manager, Engineer, HR, Finance, Goldroom, HSE';
  end if;
  if p_id = auth.uid() and (p_active is false or p_role <> 'Manager') then
    raise exception 'You cannot switch off or demote your own account';
  end if;
  perform set_config('app.admin_change', 'on', true);
  update user_profiles set name = coalesce(nullif(trim(p_name), ''), name), role = p_role,
         active = p_active, employee_id = nullif(p_employee_id, '')
   where id = p_id;
  if not found then raise exception 'User not found'; end if;
  if p_active then
    update auth.users set banned_until = null where id = p_id and banned_until = 'infinity';
  else
    -- access off the same day: block sign-in and end open sessions
    update auth.users set banned_until = 'infinity' where id = p_id;
    delete from auth.sessions where user_id = p_id;
  end if;
end $$;
grant execute on function admin_update_user(uuid, text, text, boolean, text) to authenticated;

create or replace function admin_set_password(p_id uuid, p_password text)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  if not has_role('Manager') then raise exception 'Only the Manager can set a password for someone else'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_id;
  if not found then raise exception 'User not found'; end if;
  delete from auth.sessions where user_id = p_id and p_id <> auth.uid();
  perform write_audit('password_set_by_manager', 'user_profiles', p_id::text, null, null);
end $$;
grant execute on function admin_set_password(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Permission matrix (section 1 of the build instructions)
-- ---------------------------------------------------------------------------
-- drop every existing policy on the app tables, then recreate from the matrix
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname = 'public' and tablename not in ('audit_log', 'user_profiles')
  loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

-- Manager has full access everywhere (Earl, 8 Dec 2026): Manager is added to every list.
create or replace function apply_matrix(p_table text, p_read text[], p_write text[], p_delete text[] default null)
returns void language plpgsql as $$
begin
  if p_read is not null and not 'Manager' = any(p_read) then p_read := p_read || 'Manager'::text; end if;
  if p_write is not null and not 'Manager' = any(p_write) then p_write := p_write || 'Manager'::text; end if;
  p_delete := case when p_delete is null then array['Manager'] when 'Manager' = any(p_delete) then p_delete
                   else p_delete || 'Manager'::text end;
  execute format('alter table %I enable row level security', p_table);
  if p_read is null then
    execute format('create policy m_read on %I for select using (auth.uid() is not null and get_my_role() is not null)', p_table);
  else
    execute format('create policy m_read on %I for select using (has_role(variadic %L::text[]))', p_table, p_read);
  end if;
  if p_write is null then
    execute format('create policy m_insert on %I for insert with check (get_my_role() is not null)', p_table);
  elsif cardinality(p_write) > 0 then
    execute format('create policy m_insert on %I for insert with check (has_role(variadic %L::text[]))', p_table, p_write);
    execute format('create policy m_update on %I for update using (has_role(variadic %L::text[])) with check (has_role(variadic %L::text[]))', p_table, p_write, p_write);
  end if;
  if coalesce(cardinality(p_delete), 0) > 0 then
    execute format('create policy m_delete on %I for delete using (has_role(variadic %L::text[]))', p_table, p_delete);
  end if;
end $$;

-- Gold: view Manager, Finance, Goldroom; enter Goldroom (and Manager).
-- Gold records stay undeletable and unchangeable after saving (existing triggers).
select apply_matrix('goldroom_cleanups', '{Manager,Finance,Goldroom}', '{Goldroom}');
select apply_matrix('goldroom_pours',    '{Manager,Finance,Goldroom}', '{Goldroom}');
select apply_matrix('goldroom_custody',  '{Manager,Finance,Goldroom}', '{Goldroom}');

-- Daily operations: view Manager, Engineer, HSE; Manager enters; Engineer checks volumes.
select apply_matrix('production_logs', '{Manager,Engineer,HSE}', '{Manager,Engineer}', '{Manager}');
select apply_matrix('shift_handovers', '{Manager,Engineer,HSE}', '{Manager}', '{Manager}');
select apply_matrix('security_daily',  '{Manager,Engineer,HSE,Finance}', '{Manager,Engineer}', '{Manager}');

-- Fleet, fuel, maintenance, stores: view Manager, Engineer, Finance; Engineer enters
-- (Manager may enter the daily machine log).
select apply_matrix('equipment',           '{Manager,Engineer,Finance}', '{Engineer}', '{Engineer}');
select apply_matrix('equipment_daily_log', '{Manager,Engineer,Finance}', '{Engineer,Manager}', '{Engineer}');
select apply_matrix('equipment_hours',     '{Manager,Engineer,Finance}', '{Engineer,Manager}', '{Engineer}');
select apply_matrix('fuel_log',            '{Manager,Engineer,Finance}', '{Engineer}', '{Engineer}');
select apply_matrix('breakdowns',          '{Manager,Engineer,Finance}', '{Engineer}', '{Engineer}');
select apply_matrix('fault_log',           '{Manager,Engineer,Finance}', '{Engineer,Manager}', '{Engineer}');
select apply_matrix('consumables',         '{Manager,Engineer,Finance}', '{Engineer}', '{Engineer}');
select apply_matrix('hire_billing',        '{Manager,Engineer,Finance}', '{Finance}', '{Finance}');

-- Finance: view Manager, Finance; Finance enters.
select apply_matrix('spend_log',           '{Manager,Finance}', '{Finance}', '{Finance}');
select apply_matrix('contractor_payments', '{Manager,Finance}', '{Finance}', '{Finance}');
select apply_matrix('security_payments',   '{Manager,Finance}', '{Finance}', '{Finance}');
select apply_matrix('security_rates',      '{Manager,Finance}', '{Finance}', '{Finance}');
-- Purchase requests: anyone may raise one and see them; Manager and Finance approve.
select apply_matrix('purchase_requests', null, null);
create policy m_update on purchase_requests for update
  using (has_role('Manager','Finance')) with check (has_role('Manager','Finance'));
drop policy if exists m_delete on purchase_requests;
create policy m_delete on purchase_requests for delete using (has_role('Manager','Finance'));

-- HR and camp: view Manager, HR (Finance sees pay inputs); HR enters.
select apply_matrix('employees',     '{Manager,HR,Finance}', '{HR}', '{HR}');
select apply_matrix('attendance',    '{Manager,HR,Finance}', '{HR}', '{HR}');
select apply_matrix('leave_records', '{Manager,HR,Finance}', '{HR}', '{HR}');
select apply_matrix('disciplinary',  '{Manager,HR}', '{HR}', '{HR}');
select apply_matrix('payroll',       '{Manager,HR,Finance}', '{HR,Finance}', '{HR}');
-- roster holds no pay data: everyone may read it (muster, cover checks); HR enters
select apply_matrix('roster_days',   null, '{HR}', '{HR}');

-- HSE and licences: view Manager, HSE, Engineer; HSE enters; Manager closes serious incidents.
select apply_matrix('incidents',     '{Manager,HSE,Engineer}', '{HSE}');
select apply_matrix('first_aid_log', '{Manager,HSE,Engineer}', '{HSE}', '{HSE}');
select apply_matrix('ppe_issuance',  '{Manager,HSE,Engineer}', '{HSE}', '{HSE}');
select apply_matrix('toolbox_talks', '{Manager,HSE,Engineer}', '{HSE}', '{HSE}');
select apply_matrix('visitor_log',   '{Manager,HSE,Engineer}', '{HSE}', '{HSE}');
select apply_matrix('permits',       '{Manager,HSE,Engineer,Finance}', '{HSE}', '{HSE}');
-- daily SI 91 confirmation: every role confirms and sees it; Manager corrects
select apply_matrix('si91_log', null, null);
create policy m_update on si91_log for update using (has_role('Manager')) with check (has_role('Manager'));

-- Start-up plan: everyone views; Manager and Engineer edit; Manager deletes.
select apply_matrix('plan_tasks', null, '{Manager,Engineer}', '{Manager}');

drop function apply_matrix(text, text[], text[], text[]);

-- staff_directory (names for pick-lists, no pay) only for active accounts
create or replace view staff_directory with (security_barrier) as
  select id, name, role, department, status
  from employees
  where get_my_role() is not null;
revoke all on staff_directory from anon;
grant select on staff_directory to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Gold out of Production Log and Handover (both tables are empty)
-- ---------------------------------------------------------------------------
-- total_gold_g is calculated from the other three, so it goes first
alter table production_logs drop column if exists total_gold_g;
alter table production_logs drop column if exists sluice_yield_g;
alter table production_logs drop column if exists concentrator_yield_g;
alter table production_logs drop column if exists table_yield_g;
alter table shift_handovers drop column if exists gold_recovered_g;

-- ---------------------------------------------------------------------------
-- 6. Number checks on the server (section 2).  The app shows the same rules
--    beside each field; these stop bad data from any other route.
-- ---------------------------------------------------------------------------
create or replace function add_check(p_table text, p_name text, p_expr text) returns void
language plpgsql as $$
begin
  execute format('alter table %I drop constraint if exists %I', p_table, p_name);
  execute format('alter table %I add constraint %I check (%s)', p_table, p_name, p_expr);
end $$;

select add_check('attendance', 'chk_hours_0_24', 'hours_worked is null or hours_worked between 0 and 24');
select add_check('breakdowns', 'chk_downtime_nonneg', 'downtime_hrs is null or downtime_hrs >= 0');
select add_check('consumables', 'chk_qty_nonneg', 'coalesce(current_qty,0) >= 0 and coalesce(reorder_threshold,0) >= 0');
select add_check('contractor_payments', 'chk_money_nonneg', 'coalesce(amount_invoiced,0) >= 0 and coalesce(amount_paid,0) >= 0');
select add_check('employees', 'chk_rates_nonneg', 'coalesce(monthly_rate,0) >= 0 and coalesce(daily_rate,0) >= 0 and coalesce(vacation_per_25,0) >= 0');
select add_check('employees', 'chk_end_after_start', 'end_date is null or start_date is null or end_date >= start_date');
select add_check('equipment', 'chk_rates_nonneg', 'coalesce(day_rate,0) >= 0 and coalesce(night_rate,0) >= 0 and coalesce(shift_rate,0) >= 0');
select add_check('equipment_daily_log', 'chk_hours_0_24',
  'coalesce(day_hours,0) between 0 and 24 and coalesce(night_hours,0) between 0 and 24 and coalesce(day_hours,0) + coalesce(night_hours,0) <= 24');
select add_check('equipment_daily_log', 'chk_downtime_le_day',
  'coalesce(downtime_hours,0) >= 0 and coalesce(day_hours,0) + coalesce(night_hours,0) + coalesce(downtime_hours,0) <= 24');
select add_check('equipment_daily_log', 'chk_money_nonneg',
  'coalesce(shifts,0) >= 0 and coalesce(day_rate,0) >= 0 and coalesce(night_rate,0) >= 0 and coalesce(shift_rate,0) >= 0 and coalesce(cost,0) >= 0');
select add_check('equipment_hours', 'chk_hours_0_24', 'hours_run is null or hours_run between 0 and 24');
select add_check('fuel_log', 'chk_litres_pos', 'litres is null or litres > 0');
select add_check('fuel_log', 'chk_money_nonneg', 'coalesce(cost,0) >= 0 and coalesce(price_per_litre,0) >= 0 and coalesce(meter_reading,0) >= 0');
select add_check('goldroom_cleanups', 'chk_weight_nonneg', 'concentrate_weight_kg is null or concentrate_weight_kg >= 0');
select add_check('goldroom_pours', 'chk_weight_nonneg', 'coalesce(gross_weight_g,0) >= 0 and coalesce(fine_gold_estimate_g,0) >= 0');
select add_check('goldroom_custody', 'chk_weight_nonneg', 'weight_g is null or weight_g >= 0');
select add_check('hire_billing', 'chk_hours_0_24', 'hours is null or hours between 0 and 24');
select add_check('hire_billing', 'chk_money_nonneg', 'coalesce(rate,0) >= 0 and coalesce(amount,0) >= 0');
select add_check('leave_records', 'chk_days_nonneg', 'days_taken is null or days_taken >= 0');
select add_check('leave_records', 'chk_end_after_start', 'end_date is null or start_date is null or end_date >= start_date');
select add_check('payroll', 'chk_money_nonneg',
  'coalesce(monthly_rate,0) >= 0 and coalesce(gross_pay,0) >= 0 and coalesce(nssa,0) >= 0 and coalesce(paye,0) >= 0
   and coalesce(paid_amount,0) >= 0 and coalesce(basic_pay,0) >= 0 and coalesce(night_allowance,0) >= 0');
select add_check('payroll', 'chk_days_range',
  'coalesce(days_in_service,0) between 0 and 31 and coalesce(days_paid,0) between 0 and 31');
select add_check('permits', 'chk_end_after_start', 'expiry_date is null or issue_date is null or expiry_date >= issue_date');
select add_check('plan_tasks', 'chk_end_after_start', 'end_date is null or start_date is null or end_date >= start_date');
select add_check('production_logs', 'chk_nonneg', 'coalesce(ore_processed,0) >= 0');
select add_check('production_logs', 'chk_runtime_0_24', 'plant_runtime_hrs is null or plant_runtime_hrs between 0 and 24');
select add_check('purchase_requests', 'chk_qty_pos', 'qty is null or qty > 0');
select add_check('security_daily', 'chk_counts_nonneg',
  'coalesce(day_guards,0) >= 0 and coalesce(night_guards,0) >= 0 and coalesce(dogs,0) >= 0 and coalesce(weapons,0) >= 0');
select add_check('security_payments', 'chk_money_nonneg', 'amount is null or amount >= 0');
select add_check('security_rates', 'chk_money_nonneg', 'monthly_rate is null or monthly_rate >= 0');
select add_check('shift_handovers', 'chk_nonneg', 'coalesce(ore_processed,0) >= 0 and coalesce(workers_on_site,0) >= 0');
select add_check('shift_handovers', 'chk_people_differ',
  'outgoing_supervisor_id is null or incoming_supervisor_id is null or outgoing_supervisor_id <> incoming_supervisor_id');
select add_check('shift_handovers', 'chk_people_on_submit',
  'not coalesce(submitted,false) or (outgoing_supervisor_id is not null and incoming_supervisor_id is not null)');
select add_check('spend_log', 'chk_money_nonneg', 'amount is null or amount >= 0');

drop function add_check(text, text, text);

-- Production log: plant run time cannot be less than the downtime entered,
-- and downtime end must be after start (entries are JSON on the log).
create or replace function check_production_log() returns trigger language plpgsql as $$
declare e jsonb; v_mins int := 0; v_s time; v_e time;
begin
  for e in select * from jsonb_array_elements(coalesce(new.downtime_entries, '[]'::jsonb)) loop
    if coalesce(e->>'start_time','') = '' or coalesce(e->>'end_time','') = '' then
      if new.submitted then raise exception 'Each downtime entry needs a start and end time'; end if;
      continue;
    end if;
    v_s := (e->>'start_time')::time; v_e := (e->>'end_time')::time;
    if v_e <= v_s then raise exception 'Downtime end time must be after start time'; end if;
    if new.submitted and coalesce(e->>'reason','') = '' then raise exception 'Each downtime entry needs a reason'; end if;
    v_mins := v_mins + extract(epoch from (v_e - v_s))::int / 60;
  end loop;
  if v_mins > 12 * 60 then raise exception 'Downtime cannot be more than the 12-hour shift'; end if;
  if new.plant_runtime_hrs is not null and new.plant_runtime_hrs * 60 + v_mins > 12 * 60 then
    raise exception 'Plant run time plus downtime cannot be more than the 12-hour shift';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_production_log on production_logs;
create trigger trg_check_production_log before insert or update on production_logs
  for each row execute function check_production_log();

-- One production log per date and shift
create unique index if not exists production_logs_date_shift_uniq on production_logs (date, shift);

-- Future dates blocked on records of work done (plans, rosters, licences, due dates are exempt)
create or replace function block_future_date() returns trigger language plpgsql as $$
begin
  if (to_jsonb(new)->>'date')::date > (now() at time zone 'Africa/Harare')::date then
    raise exception 'Date cannot be in the future';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['production_logs','shift_handovers','equipment_daily_log','equipment_hours','fuel_log',
                           'attendance','breakdowns','incidents','first_aid_log','goldroom_cleanups','goldroom_pours',
                           'goldroom_custody','spend_log','security_daily','toolbox_talks','hire_billing','security_payments',
                           'contractor_payments','fault_log']
  loop
    execute format('drop trigger if exists trg_no_future_date on %I', t);
    execute format('create trigger trg_no_future_date before insert or update of date on %I for each row execute function block_future_date()', t);
  end loop;
end $$;

-- Hour-meter cannot go backwards for a machine
create or replace function check_meter_reading() returns trigger language plpgsql as $$
declare v_last numeric;
begin
  if new.meter_reading is null or new.equipment_id is null then return new; end if;
  select max(meter_reading) into v_last from fuel_log
   where equipment_id = new.equipment_id and date <= new.date and id <> new.id;
  if v_last is not null and new.meter_reading < v_last then
    raise exception 'Hour-meter reading % is lower than the last reading % for this machine', new.meter_reading, v_last;
  end if;
  return new;
end $$;
drop trigger if exists trg_check_meter on fuel_log;
create trigger trg_check_meter before insert or update on fuel_log
  for each row execute function check_meter_reading();

-- Records cannot be created already Closed
create or replace function block_create_closed() returns trigger language plpgsql as $$
begin
  if lower(coalesce(new.status, '')) in ('closed', 'done') then
    raise exception 'A new record cannot start as Closed';
  end if;
  return new;
end $$;
drop trigger if exists trg_no_create_closed on incidents;
create trigger trg_no_create_closed before insert on incidents for each row execute function block_create_closed();
drop trigger if exists trg_no_create_closed on fault_log;
create trigger trg_no_create_closed before insert on fault_log for each row execute function block_create_closed();

-- Purchase requests: start as Draft or Submitted; nobody approves their own request.
alter table purchase_requests drop constraint if exists purchase_requests_status_check;
alter table purchase_requests add constraint purchase_requests_status_check
  check (status in ('Draft','Submitted','Approved','Rejected','Ordered','In Transit','Received','Invoiced'));
create or replace function guard_purchase_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and coalesce(new.status, 'Draft') not in ('Draft', 'Submitted') then
    raise exception 'A new purchase request starts as Draft or Submitted, never approved';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('Approved', 'Rejected')
     and new.created_by = (select name from user_profiles where id = auth.uid()) then
    raise exception 'You cannot approve or reject your own request';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_purchase_status on purchase_requests;
create trigger trg_guard_purchase_status before insert or update on purchase_requests
  for each row execute function guard_purchase_status();

-- Check result
select role, count(*) from user_profiles group by role order by role;
