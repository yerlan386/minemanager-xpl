-- ============================================================================
-- Build instructions v1.0, step 7: HR, roster, attendance, leave, training, camp.
--
-- Run AFTER v1_step6_finance.sql, once, in Supabase -> SQL Editor.
-- Keeps data: employees, payroll and the November 2026 day codes stay. The
-- November day codes (roster_days) were the actual timesheet from the HR file,
-- so they are copied into attendance as approved. roster_days stays as the
-- planned roster from now on.
--   * Register: contact, ID, contract, bank or mobile money, emergency contact,
--     photo, medical notes, crew, cover flags, contractor company.
--   * Roster: one code per person per day; gaps (no shift manager, no Goldroom
--     on clean-up days) reported by roster_gaps().
--   * Attendance: status, reason, check-in/out, hours, overtime; HR enters,
--     approved attendance changes only through a correction with HR reason and
--     Finance approval.
--   * Leave: HR records the request, the Manager approves, roster updates.
--   * Training and medical dates with 60/30/7 day reminders; an expired machine
--     licence blocks the operator on that machine type.
--   * Payroll inputs per person per month from approved attendance only, with
--     allowances and deductions (HR reason, Finance approval).
--   * Camp: rooms, allocations, nights and meals, maintenance tasks, cost per
--     person per day.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Settings
-- ---------------------------------------------------------------------------
insert into site_settings (key, value) values ('overtime_after_hours', null), ('cleanup_weekday', null)
on conflict do nothing;
-- HR may set the overtime threshold; the clean-up weekday (0 = Sunday) is the Manager's or Engineer's
drop policy if exists m_write_hr on site_settings;
create policy m_write_hr on site_settings for update
  using (has_role('HR') and key in ('overtime_after_hours')) with check (has_role('HR') and key in ('overtime_after_hours'));

-- ---------------------------------------------------------------------------
-- 1. Employee register
-- ---------------------------------------------------------------------------
alter table employees add column if not exists phone text;
alter table employees add column if not exists id_number text;
alter table employees add column if not exists id_document text;          -- photo path
alter table employees add column if not exists contract_type text;
alter table employees add column if not exists bank_details text;
alter table employees add column if not exists mobile_money text;
alter table employees add column if not exists emergency_contact text;
alter table employees add column if not exists emergency_phone text;
alter table employees add column if not exists photo text;
alter table employees add column if not exists medical_notes text;
alter table employees add column if not exists crew text;
alter table employees add column if not exists company text;              -- contractors
alter table employees add column if not exists is_contractor boolean not null default false;
alter table employees add column if not exists shift_manager boolean not null default false;
alter table employees add column if not exists goldroom_cover boolean not null default false;
alter table employees drop constraint if exists chk_emp_dates;
alter table employees add constraint chk_emp_dates check (end_date is null or start_date is null or end_date >= start_date);
alter table employees drop constraint if exists chk_contractor_company;
alter table employees add constraint chk_contractor_company check (not is_contractor or length(trim(coalesce(company, ''))) > 0);
update employees set goldroom_cover = true where department ilike '%gold%' and not goldroom_cover;
update employees set shift_manager = true where (role ilike '%supervisor%' and role not ilike '%camp%') or role ilike '%technical director%';

-- the names list every role may see (no pay, no medical, no contact details)
create or replace view staff_directory with (security_barrier) as
  select id, name, role, department, status, crew, shift_manager, goldroom_cover, is_contractor, company
  from employees
  where auth.uid() is not null;
revoke all on staff_directory from anon;
grant select on staff_directory to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Day codes shared by the roster (plan) and attendance (actual)
-- ---------------------------------------------------------------------------
--  W day shift, N night shift, HD half day, H home day (off), S sick, L leave,
--  PH public holiday, T travel or training, A absent, U unpaid leave
create or replace function day_code_status(p_code text) returns text language sql immutable as $$
  select case p_code when 'W' then 'Present' when 'N' then 'Present' when 'HD' then 'Half day' when 'H' then 'Home day'
    when 'S' then 'Sick' when 'L' then 'Leave' when 'PH' then 'Public holiday' when 'T' then 'Travel'
    when 'A' then 'Absent' when 'U' then 'Unpaid leave' end
$$;
alter table roster_days drop constraint if exists chk_roster_code;
alter table roster_days add constraint chk_roster_code check (code in ('W', 'N', 'HD', 'H', 'S', 'L', 'PH', 'T', 'A', 'U'));
create unique index if not exists roster_days_emp_date on roster_days (employee_id, date);

-- ---------------------------------------------------------------------------
-- 3. Attendance (was empty: rebuilt). The November codes are copied in as approved.
-- ---------------------------------------------------------------------------
drop table if exists attendance cascade;
create table attendance (
  id             uuid primary key default gen_random_uuid(),
  date           date not null,
  employee_id    text not null references employees(id) on update cascade,
  shift          text not null default 'Day' check (shift in ('Day', 'Night')),
  status         text not null check (status in ('Present', 'Half day', 'Absent', 'Leave', 'Sick', 'Travel', 'Home day', 'Public holiday', 'Unpaid leave')),
  absent_reason  text,
  check_in       time,
  check_out      time,
  hours          numeric,                      -- calculated
  overtime_hours numeric not null default 0,   -- calculated
  paid_days      numeric,                      -- calculated: 1, 0.5 or 0
  approved       boolean not null default false,
  approved_by    text,
  approved_at    timestamptz,
  source         text not null default 'Entered' check (source in ('Entered', 'Imported', 'Leave')),
  notes          text,
  created_by     text default my_name(),
  created_at     timestamptz not null default now(),
  unique (employee_id, date)
);

create or replace function attendance_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ot numeric; v_std numeric; v_was boolean;
begin
  if tg_op = 'UPDATE' then
    if old.approved and current_setting('mm.att_change', true) is distinct from 'on' then
      if (new.date, new.employee_id, new.shift, new.status, new.check_in, new.check_out, new.absent_reason)
         is distinct from (old.date, old.employee_id, old.shift, old.status, old.check_in, old.check_out, old.absent_reason)
         or not new.approved then
        raise exception 'Approved attendance changes only through a correction: HR gives the reason, Finance approves';
      end if;
    end if;
    v_was := old.approved;
  else
    if new.approved and new.source <> 'Imported' then raise exception 'New attendance starts unapproved'; end if;
    v_was := false;
  end if;
  if new.status = 'Absent' and coalesce(trim(new.absent_reason), '') = '' then
    raise exception 'Absent: give the reason';
  end if;
  if new.status in ('Present', 'Half day') then
    if (new.check_in is null) <> (new.check_out is null) then raise exception 'Give both check-in and check-out times'; end if;
    if new.check_in is not null then
      if new.check_out <= new.check_in and new.shift = 'Day' then
        raise exception 'Check-out must be after check-in (a day shift cannot pass midnight)';
      end if;
      new.hours := round(extract(epoch from (new.check_out - new.check_in)) / 3600
                   + case when new.check_out <= new.check_in then 24 else 0 end, 2);
      if new.hours > 16 then raise exception 'Shift of % hours is too long: check the times', new.hours; end if;
    else
      select value into v_std from site_settings where key = 'shift_hours';
      new.hours := case when new.status = 'Half day' then round(coalesce(v_std, 12) / 2, 2) else coalesce(v_std, 12) end;
    end if;
  else
    new.check_in := null; new.check_out := null; new.hours := 0;
  end if;
  select value into v_ot from site_settings where key = 'overtime_after_hours';
  new.overtime_hours := case when v_ot is not null and new.hours > v_ot then round(new.hours - v_ot, 2) else 0 end;
  new.paid_days := case new.status when 'Present' then 1 when 'Half day' then 0.5 when 'Absent' then 0 when 'Unpaid leave' then 0 else 1 end;
  if new.approved and not v_was then
    if new.source <> 'Imported' and not has_role('HR', 'Manager') then raise exception 'HR or the Manager approves attendance'; end if;
    new.approved_by := coalesce(new.approved_by, my_name()); new.approved_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_attendance_calc on attendance;
create trigger trg_attendance_calc before insert or update on attendance for each row execute function attendance_calc();

-- copy the November HR-file codes in as approved attendance
insert into attendance (date, employee_id, shift, status, absent_reason, approved, approved_by, source, notes)
select r.date, r.employee_id, case when r.code = 'N' then 'Night' else 'Day' end, day_code_status(r.code),
       case when r.code = 'A' then 'From HR file (reason not recorded)' end, true, 'Imported from HR file', 'Imported', r.notes
  from roster_days r join employees e on e.id = r.employee_id
 where r.date < date_trunc('month', current_date)
on conflict (employee_id, date) do nothing;

-- corrections to approved attendance: HR reason, Finance approval (never the requester)
create table if not exists attendance_changes (
  id            uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references attendance(id) on delete cascade,
  new_status    text not null check (new_status in ('Present', 'Half day', 'Absent', 'Leave', 'Sick', 'Travel', 'Home day', 'Public holiday', 'Unpaid leave')),
  new_shift     text check (new_shift in ('Day', 'Night')),
  new_check_in  time,
  new_check_out time,
  new_absent_reason text,
  reason        text not null check (length(trim(reason)) > 0),
  status        text not null default 'Requested' check (status in ('Requested', 'Approved', 'Rejected')),
  requested_by  text default my_name(),
  requested_uid uuid default auth.uid(),
  decided_by    text,
  decided_at    timestamptz,
  created_at    timestamptz not null default now()
);
create or replace function attendance_change_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not has_role('HR', 'Manager') then raise exception 'HR requests attendance corrections'; end if;
    if new.status <> 'Requested' then raise exception 'A correction starts as a request'; end if;
    if not exists (select 1 from attendance where id = new.attendance_id and approved) then
      raise exception 'This attendance is not approved yet: change it directly';
    end if;
    return new;
  end if;
  if old.status <> 'Requested' then raise exception 'This correction is already decided'; end if;
  if new.status <> old.status then
    if not has_role('Finance') then raise exception 'Finance approves attendance corrections'; end if;
    if old.requested_uid = auth.uid() then raise exception 'You cannot approve your own correction'; end if;
    new.decided_by := my_name(); new.decided_at := now();
    if new.status = 'Approved' then
      perform set_config('mm.att_change', 'on', true);
      update attendance set status = new.new_status, shift = coalesce(new.new_shift, shift), check_in = new.new_check_in,
             check_out = new.new_check_out, absent_reason = new.new_absent_reason,
             notes = trim(both ' ' from coalesce(notes, '') || ' Corrected: ' || new.reason)
       where id = new.attendance_id;
      perform set_config('mm.att_change', 'off', true);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_attendance_change_guard on attendance_changes;
create trigger trg_attendance_change_guard before insert or update on attendance_changes for each row execute function attendance_change_guard();

-- crew on site for the shift log: people present (or half day) on that date and shift
create or replace function crew_from_attendance(p_date date, p_shift text)
returns integer language sql stable security definer set search_path = public as $$
  select count(distinct employee_id)::int from attendance
   where date = p_date and shift = p_shift and status in ('Present', 'Half day')
$$;
grant execute on function crew_from_attendance(date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Leave: HR records, Manager approves, roster updates
-- ---------------------------------------------------------------------------
alter table leave_records add column if not exists status text not null default 'Requested';
alter table leave_records add column if not exists reason text;
alter table leave_records add column if not exists requested_by text default my_name();
alter table leave_records add column if not exists approved_by text;
alter table leave_records add column if not exists approved_at timestamptz;
alter table leave_records add column if not exists reject_reason text;
alter table leave_records drop constraint if exists chk_leave_status;
alter table leave_records add constraint chk_leave_status check (status in ('Requested', 'Approved', 'Rejected', 'Cancelled'));
alter table leave_records drop constraint if exists chk_leave_type;
alter table leave_records add constraint chk_leave_type check (leave_type in ('Annual', 'Sick', 'Compassionate', 'Unpaid', 'Maternity', 'Study', 'Other'));
alter table leave_records drop constraint if exists chk_leave_dates;
alter table leave_records add constraint chk_leave_dates check (end_date >= start_date);

create or replace function leave_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  new.days_taken := (new.end_date - new.start_date) + 1;
  if tg_op = 'INSERT' then
    if new.status <> 'Requested' then raise exception 'Leave starts as a request recorded by HR'; end if;
    if exists (select 1 from leave_records where employee_id = new.employee_id and status in ('Requested', 'Approved')
                and daterange(start_date, end_date, '[]') && daterange(new.start_date, new.end_date, '[]')) then
      raise exception 'This person already has leave in those dates';
    end if;
    return new;
  end if;
  if old.status in ('Approved', 'Rejected', 'Cancelled') and new.status is distinct from old.status and not (old.status = 'Approved' and new.status = 'Cancelled') then
    raise exception 'This leave is already decided';
  end if;
  if old.status <> 'Requested' and (new.start_date, new.end_date, new.leave_type, new.employee_id) is distinct from (old.start_date, old.end_date, old.leave_type, old.employee_id) then
    raise exception 'Decided leave cannot be changed: cancel it and record a new request';
  end if;
  if new.status in ('Approved', 'Rejected') and old.status = 'Requested' then
    if not has_role('Manager') then raise exception 'The Manager approves leave'; end if;
    if new.status = 'Rejected' and coalesce(trim(new.reject_reason), '') = '' then raise exception 'Give the reason for rejecting'; end if;
    new.approved_by := my_name(); new.approved_at := now();
  end if;
  if new.status = 'Cancelled' and old.status = 'Approved' and not has_role('Manager', 'HR') then
    raise exception 'HR or the Manager cancels leave';
  end if;
  return new;
end $$;
drop trigger if exists trg_leave_guard on leave_records;
create trigger trg_leave_guard before insert or update on leave_records for each row execute function leave_guard();

-- approved leave writes the roster (L, S or U per day); cancelled leave clears those days
create or replace function leave_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text := case new.leave_type when 'Sick' then 'S' when 'Unpaid' then 'U' else 'L' end;
begin
  if new.status = 'Approved' and old.status = 'Requested' then
    insert into roster_days (employee_id, date, code, notes)
    select new.employee_id, d::date, v_code, 'Leave approved by ' || new.approved_by
      from generate_series(new.start_date, new.end_date, interval '1 day') d
    on conflict (employee_id, date) do update set code = excluded.code, notes = excluded.notes;
  elsif new.status = 'Cancelled' and old.status = 'Approved' then
    delete from roster_days where employee_id = new.employee_id and date between new.start_date and new.end_date
       and code = v_code and date >= current_date;
  end if;
  return null;
end $$;
drop trigger if exists trg_leave_after on leave_records;
create trigger trg_leave_after after update on leave_records for each row execute function leave_after();

-- ---------------------------------------------------------------------------
-- 5. Roster gaps and headcount
-- ---------------------------------------------------------------------------
create or replace function roster_gaps(p_from date, p_to date)
returns table (date date, shift text, problem text)
language sql stable security definer set search_path = public as $$
  with days as (select d::date as date from generate_series(p_from, p_to, interval '1 day') d),
  shifts as (select date, s.shift, s.code from days cross join (values ('Day', 'W'), ('Night', 'N')) s(shift, code)),
  worked as (select s.date, s.shift,
                    count(r.*) as people,
                    count(r.*) filter (where e.shift_manager) as managers,
                    count(r.*) filter (where e.goldroom_cover) as goldroom
               from shifts s
               left join roster_days r on r.date = s.date and r.code = s.code
               left join employees e on e.id = r.employee_id and e.status = 'Active'
              group by s.date, s.shift),
  cleanup as (select d.date from days d
               where extract(dow from d.date) = (select value from site_settings where key = 'cleanup_weekday'))
  select w.date, w.shift, 'No shift manager on the roster' from worked w where w.people > 0 and w.managers = 0
  union all
  select w.date, w.shift, 'Clean-up day with no Goldroom cover' from worked w
   where w.shift = 'Day' and w.goldroom = 0 and w.date in (select date from cleanup)
  order by 1, 2
$$;
grant execute on function roster_gaps(date, date) to authenticated;


-- ---------------------------------------------------------------------------
-- 6. Training, licences and medical dates
-- ---------------------------------------------------------------------------
create table if not exists training_records (
  id            uuid primary key default gen_random_uuid(),
  employee_id   text not null references employees(id) on update cascade on delete cascade,
  kind          text not null check (kind in ('Induction', 'Safety training', 'First aid', 'Machine licence', 'Medical', 'Other')),
  machine_type  text,                          -- for a machine licence: e.g. Excavator, Dump truck
  title         text,
  issued_on     date,
  expiry_date   date,
  document      text,                          -- photo path
  notes         text,
  created_by    text default my_name(),
  created_at    timestamptz not null default now(),
  constraint chk_licence_type check (kind <> 'Machine licence' or length(trim(coalesce(machine_type, ''))) > 0),
  constraint chk_training_dates check (expiry_date is null or issued_on is null or expiry_date >= issued_on)
);
create or replace view training_due with (security_invoker = true) as
  select t.*, e.name as employee_name, (t.expiry_date - current_date) as days_left,
         case when t.expiry_date is null then 'No expiry'
              when t.expiry_date < current_date then 'Expired'
              when t.expiry_date - current_date <= 7 then '7 days'
              when t.expiry_date - current_date <= 30 then '30 days'
              when t.expiry_date - current_date <= 60 then '60 days'
              else 'OK' end as reminder
    from training_records t join employees e on e.id = t.employee_id;
grant select on training_due to authenticated;

-- an expired machine licence blocks the operator on that machine type
create or replace function machine_licence_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_type text; v_exp date;
begin
  if new.operator is null then return new; end if;
  select type into v_type from equipment where id = new.equipment_id;
  select max(t.expiry_date) into v_exp
    from training_records t join employees e on e.id = t.employee_id
   where t.kind = 'Machine licence' and lower(trim(e.name)) = lower(trim(new.operator))
     and lower(trim(t.machine_type)) = lower(trim(v_type));
  if v_exp is not null and v_exp < new.date then
    raise exception '%''s licence for % expired on %: renew it before assigning this machine', new.operator, v_type, v_exp;
  end if;
  return new;
end $$;
drop trigger if exists trg_machine_licence on equipment_daily_log;
create trigger trg_machine_licence before insert or update of operator, equipment_id, date on equipment_daily_log
  for each row execute function machine_licence_check();

-- ---------------------------------------------------------------------------
-- 7. Pay inputs: allowances and deductions; per-person export from approved attendance
-- ---------------------------------------------------------------------------
create table if not exists pay_adjustments (
  id            uuid primary key default gen_random_uuid(),
  employee_id   text not null references employees(id) on update cascade,
  month         date not null,
  kind          text not null check (kind in ('Allowance', 'Deduction')),
  description   text not null check (length(trim(description)) > 0),
  currency      text not null default 'USD' check (currency in ('USD', 'ZiG', 'ZAR')),
  amount        numeric not null check (amount > 0),
  exchange_rate numeric check (exchange_rate is null or exchange_rate > 0),
  amount_usd    numeric,                       -- calculated
  reason        text not null check (length(trim(reason)) > 0),
  status        text not null default 'Requested' check (status in ('Requested', 'Approved', 'Rejected')),
  entered_by    text default my_name(),
  entered_uid   uuid default auth.uid(),
  approved_by   text,
  approved_at   timestamptz,
  created_at    timestamptz not null default now()
);
create or replace function pay_adjustment_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.month := date_trunc('month', new.month)::date;
  if new.currency <> 'USD' and new.exchange_rate is null then raise exception 'Give the exchange rate for %', new.currency; end if;
  new.amount_usd := money_usd(new.currency, new.amount, new.exchange_rate);
  if tg_op = 'INSERT' then
    if not has_role('HR', 'Manager') then raise exception 'HR records allowances and deductions'; end if;
    if new.status <> 'Requested' then raise exception 'An adjustment starts unapproved'; end if;
    return new;
  end if;
  if old.status <> 'Requested' then raise exception 'This adjustment is already decided'; end if;
  if new.status <> old.status then
    if not has_role('Finance') then raise exception 'Finance approves allowances and deductions'; end if;
    if old.entered_uid = auth.uid() then raise exception 'You cannot approve your own entry'; end if;
    new.approved_by := my_name(); new.approved_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_pay_adjustment_guard on pay_adjustments;
create trigger trg_pay_adjustment_guard before insert or update on pay_adjustments for each row execute function pay_adjustment_guard();

create or replace function payroll_inputs(p_month date)
returns table (employee_id text, name text, job_title text, days_present numeric, half_days integer, leave_days integer, sick_days integer,
               travel_days integer, home_days integer, holidays integer, absent_days integer, unpaid_days integer, paid_days numeric,
               hours numeric, overtime_hours numeric, allowances_usd numeric, deductions_usd numeric, unapproved_days integer, currency text)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not has_role('Manager', 'HR', 'Finance') then raise exception 'Pay inputs are for the Manager, HR and Finance'; end if;
  return query
  select emp.id, emp.name, emp.role,
         coalesce(sum(case when a.status = 'Present' then 1 when a.status = 'Half day' then 0.5 else 0 end) filter (where a.approved), 0)::numeric,
         (count(*) filter (where a.approved and a.status = 'Half day'))::int,
         (count(*) filter (where a.approved and a.status = 'Leave'))::int,
         (count(*) filter (where a.approved and a.status = 'Sick'))::int,
         (count(*) filter (where a.approved and a.status = 'Travel'))::int,
         (count(*) filter (where a.approved and a.status = 'Home day'))::int,
         (count(*) filter (where a.approved and a.status = 'Public holiday'))::int,
         (count(*) filter (where a.approved and a.status = 'Absent'))::int,
         (count(*) filter (where a.approved and a.status = 'Unpaid leave'))::int,
         coalesce(sum(a.paid_days) filter (where a.approved), 0)::numeric,
         coalesce(sum(a.hours) filter (where a.approved), 0)::numeric,
         coalesce(sum(a.overtime_hours) filter (where a.approved), 0)::numeric,
         coalesce((select sum(p.amount_usd) from pay_adjustments p where p.employee_id = emp.id and p.month = m and p.kind = 'Allowance' and p.status = 'Approved'), 0),
         coalesce((select sum(p.amount_usd) from pay_adjustments p where p.employee_id = emp.id and p.month = m and p.kind = 'Deduction' and p.status = 'Approved'), 0),
         (count(*) filter (where a.id is not null and not a.approved))::int,
         'USD'::text
    from employees emp
    left join attendance a on a.employee_id = emp.id and a.date between m and e
   where emp.status <> 'Inactive' or a.id is not null
   group by emp.id, emp.name, emp.role
  having count(a.id) > 0 or emp.status = 'Active'
   order by emp.name;
end $$;
grant execute on function payroll_inputs(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Camp
-- ---------------------------------------------------------------------------
create table if not exists camp_rooms (
  id      uuid primary key default gen_random_uuid(),
  name    text not null unique check (length(trim(name)) > 0),
  beds    integer not null default 1 check (beds > 0),
  notes   text,
  active  boolean not null default true
);
create table if not exists camp_allocations (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references camp_rooms(id),
  employee_id text references employees(id) on update cascade,
  guest_name  text,                            -- visitors and contractors not in the register
  from_date   date not null,
  to_date     date,
  created_by  text default my_name(),
  created_at  timestamptz not null default now(),
  constraint chk_alloc_who check (employee_id is not null or length(trim(coalesce(guest_name, ''))) > 0),
  constraint chk_alloc_dates check (to_date is null or to_date >= from_date)
);
create or replace function camp_alloc_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_beds int; v_used int;
begin
  select beds into v_beds from camp_rooms where id = new.room_id;
  select count(*) into v_used from camp_allocations
   where room_id = new.room_id and id <> new.id
     and daterange(from_date, coalesce(to_date, 'infinity'::date), '[]') && daterange(new.from_date, coalesce(new.to_date, 'infinity'::date), '[]');
  if v_used >= v_beds then raise exception 'The room has % bed(s) and they are all allocated in those dates', v_beds; end if;
  if new.employee_id is not null and exists (select 1 from camp_allocations where employee_id = new.employee_id and id <> new.id
       and daterange(from_date, coalesce(to_date, 'infinity'::date), '[]') && daterange(new.from_date, coalesce(new.to_date, 'infinity'::date), '[]')) then
    raise exception 'This person already has a bed in those dates';
  end if;
  return new;
end $$;
drop trigger if exists trg_camp_alloc_guard on camp_allocations;
create trigger trg_camp_alloc_guard before insert or update on camp_allocations for each row execute function camp_alloc_guard();

create table if not exists camp_nights (
  id          uuid primary key default gen_random_uuid(),
  date        date not null unique,
  people      integer not null check (people >= 0),
  allocated   integer,                         -- calculated from allocations
  breakfasts  integer not null default 0 check (breakfasts >= 0),
  lunches     integer not null default 0 check (lunches >= 0),
  dinners     integer not null default 0 check (dinners >= 0),
  difference_reason text,
  recorded_by text default my_name(),
  created_at  timestamptz not null default now()
);
create or replace function camp_night_calc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select count(*) into new.allocated from camp_allocations
   where new.date between from_date and coalesce(to_date, 'infinity'::date);
  if new.people <> new.allocated and coalesce(trim(new.difference_reason), '') = '' then
    raise exception '% people allocated beds for this night but % counted: give the reason', new.allocated, new.people;
  end if;
  if greatest(new.breakfasts, new.lunches, new.dinners) > new.people * 2 then
    raise exception 'More than two meals of one kind per person: check the meal counts';
  end if;
  return new;
end $$;
drop trigger if exists trg_camp_night_calc on camp_nights;
create trigger trg_camp_night_calc before insert or update on camp_nights for each row execute function camp_night_calc();

create table if not exists camp_tasks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) > 0),
  room_id     uuid references camp_rooms(id),
  priority    text not null default 'Medium' check (priority in ('Low', 'Medium', 'High')),
  due_date    date,
  assigned_to text,
  status      text not null default 'Open' check (status in ('Open', 'Done')),
  done_note   text,
  done_by     text,
  done_at     timestamptz,
  created_by  text default my_name(),
  created_at  timestamptz not null default now()
);
create or replace function camp_task_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and new.status <> 'Open' then raise exception 'A task starts open'; end if;
  if tg_op = 'UPDATE' and new.status = 'Done' and old.status = 'Open' then
    if coalesce(trim(new.done_note), '') = '' then raise exception 'Say what was done'; end if;
    new.done_by := my_name(); new.done_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_camp_task_guard on camp_tasks;
create trigger trg_camp_task_guard before insert or update on camp_tasks for each row execute function camp_task_guard();

-- camp cost per person per day = camp-category spending / person-nights in camp
create or replace function camp_month(p_month date)
returns table (month date, camp_cost numeric, person_nights integer, meals integer, cost_per_person_day numeric)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
        v_cost numeric; v_n int; v_meals int;
begin
  if not has_role('Manager', 'HR', 'Finance') then raise exception 'Camp cost is for the Manager, HR and Finance'; end if;
  select coalesce(sum(c.amount), 0) into v_cost from cost_entries c where c.category = 'camp' and c.date between m and e;
  select coalesce(sum(n.people), 0), coalesce(sum(n.breakfasts + n.lunches + n.dinners), 0) into v_n, v_meals
    from camp_nights n where n.date between m and e;
  return query select m, v_cost, v_n, v_meals, case when v_n > 0 then round(v_cost / v_n, 2) end;
end $$;
grant execute on function camp_month(date) to authenticated;

-- headcount now: present today against the roster, and people in camp tonight
create or replace function site_headcount(p_date date default current_date)
returns table (rostered integer, present integer, absent integer, not_marked integer, in_camp integer, names_present text)
language sql stable security definer set search_path = public as $$
  select
    (select count(*)::int from roster_days where date = p_date and code in ('W', 'N', 'HD')),
    (select count(*)::int from attendance where date = p_date and status in ('Present', 'Half day')),
    (select count(*)::int from attendance where date = p_date and status = 'Absent'),
    (select count(*)::int from roster_days r where r.date = p_date and r.code in ('W', 'N', 'HD')
        and not exists (select 1 from attendance a where a.employee_id = r.employee_id and a.date = p_date)),
    coalesce((select people from camp_nights where date = p_date), 0),
    (select string_agg(e.name, ', ' order by e.name) from attendance a join employees e on e.id = a.employee_id
      where a.date = p_date and a.status in ('Present', 'Half day'))
$$;

grant execute on function site_headcount(date) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Permissions, audit, dates
--    HR and camp: Manager and HR enter; Finance sees and approves pay inputs.
--    Training (not medical) is also visible to Engineer and HSE.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['attendance', 'attendance_changes', 'training_records', 'pay_adjustments',
                           'camp_rooms', 'camp_allocations', 'camp_nights', 'camp_tasks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists m_read on %I', t);
    execute format('drop policy if exists m_insert on %I', t);
    execute format('drop policy if exists m_update on %I', t);
    execute format('drop policy if exists m_delete on %I', t);
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
end $$;
create policy m_read on attendance for select using (has_role('Manager', 'HR', 'Finance'));
create policy m_insert on attendance for insert with check (has_role('Manager', 'HR'));
create policy m_update on attendance for update using (has_role('Manager', 'HR')) with check (has_role('Manager', 'HR'));
create policy m_delete on attendance for delete using (has_role('Manager', 'HR') and not approved);
create policy m_read on attendance_changes for select using (has_role('Manager', 'HR', 'Finance'));
create policy m_insert on attendance_changes for insert with check (has_role('Manager', 'HR'));
create policy m_update on attendance_changes for update using (has_role('Finance')) with check (has_role('Finance'));
create policy m_read on training_records for select using (has_role('Manager', 'HR', 'Finance') or (kind <> 'Medical' and has_role('Engineer', 'HSE')));
create policy m_insert on training_records for insert with check (has_role('Manager', 'HR') or (kind <> 'Medical' and has_role('HSE')));
create policy m_update on training_records for update using (has_role('Manager', 'HR') or (kind <> 'Medical' and has_role('HSE')))
  with check (has_role('Manager', 'HR') or (kind <> 'Medical' and has_role('HSE')));
create policy m_read on pay_adjustments for select using (has_role('Manager', 'HR', 'Finance'));
create policy m_insert on pay_adjustments for insert with check (has_role('Manager', 'HR'));
create policy m_update on pay_adjustments for update using (has_role('Manager', 'HR', 'Finance')) with check (has_role('Manager', 'HR', 'Finance'));
do $$
declare t text;
begin
  foreach t in array array['camp_rooms', 'camp_allocations', 'camp_nights', 'camp_tasks'] loop
    execute format('create policy m_read on %I for select using (has_role(''Manager'', ''HR'', ''Finance''))', t);
    execute format('create policy m_insert on %I for insert with check (has_role(''Manager'', ''HR''))', t);
    execute format('create policy m_update on %I for update using (has_role(''Manager'', ''HR'')) with check (has_role(''Manager'', ''HR''))', t);
  end loop;
end $$;
-- leave: HR records; the Manager approves (the trigger checks who does what)
drop policy if exists m_insert on leave_records;
create policy m_insert on leave_records for insert with check (has_role('Manager', 'HR'));
-- roster: HR and the Manager write; everyone signed in reads (unchanged)
drop policy if exists m_insert on roster_days;
create policy m_insert on roster_days for insert with check (has_role('Manager', 'HR'));

do $$
declare t text;
begin
  foreach t in array array['attendance', 'camp_nights'] loop
    execute format('drop trigger if exists trg_no_future_date on %I', t);
    execute format('create trigger trg_no_future_date before insert or update of date on %I for each row execute function block_future_date()', t);
  end loop;
end $$;

select 'step 7 ready' as result, (select count(*) from attendance) as attendance_imported,
       (select count(*) from employees where shift_manager) as shift_managers, (select count(*) from employees where goldroom_cover) as goldroom_cover;
