-- ============================================================
-- MineManager XPL — full database setup for a NEW Supabase project
-- Generated from: schema.sql, seed.sql, fix_profile_security.sql, harden_rls.sql
-- Run once in Supabase → SQL Editor, then run create_accounts.sql.
-- ============================================================

-- ======================== schema.sql ========================
-- ============================================================
-- MineManager XPL — Complete Supabase Schema v1.1
-- Celestium Corporate Ltd | Dande, Zimbabwe
-- Run this entire file in Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- ============================================================

-- ============================================================
-- EXTENSIONS
-- ============================================================
create extension if not exists "pgcrypto";
create extension if not exists "uuid-ossp";

-- ============================================================
-- CLEANUP (safe to re-run)
-- ============================================================
drop table if exists goldroom_custody   cascade;
drop table if exists goldroom_pours     cascade;
drop table if exists goldroom_cleanups  cascade;
drop table if exists si91_log           cascade;
drop table if exists visitor_log        cascade;
drop table if exists permits            cascade;
drop table if exists ppe_issuance       cascade;
drop table if exists first_aid_log      cascade;
drop table if exists toolbox_talks      cascade;
drop table if exists incidents          cascade;
drop table if exists spend_log          cascade;
drop table if exists purchase_requests  cascade;
drop table if exists hire_billing       cascade;
drop table if exists breakdowns         cascade;
drop table if exists fuel_log           cascade;
drop table if exists equipment_hours    cascade;
drop table if exists consumables        cascade;
drop table if exists fault_log          cascade;
drop table if exists disciplinary       cascade;
drop table if exists attendance         cascade;
drop table if exists leave_records      cascade;
drop table if exists payroll            cascade;
drop table if exists production_logs    cascade;
drop table if exists shift_handovers    cascade;
drop table if exists employees          cascade;
drop table if exists user_profiles      cascade;

-- ============================================================
-- USER PROFILES (links Supabase auth to role)
-- ============================================================
create table user_profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  role        text not null check (role in (
                'Manager','Engineer','Finance','Goldroom',
                'Owner','Mine Manager','Camp Manager','Shift Supervisor',
                'Metallurgist','HSE Officer','HR/Admin')),
  employee_id text,
  created_at  timestamptz default now()
);

-- ============================================================
-- EMPLOYEES
-- ============================================================
create table employees (
  id              text primary key,
  name            text not null,
  role            text not null,
  department      text,
  reports_to      text,
  employment_type text default 'Monthly'
                    check (employment_type in ('Monthly','Hourly','Outsourced')),
  start_date      date,
  end_date        date,
  monthly_rate    numeric(10,2) default 0,
  status          text default 'Active'
                    check (status in ('Active','Inactive','Outsourced')),
  created_at      timestamptz default now()
);

-- ============================================================
-- SHIFT MODULE
-- ============================================================
create table shift_handovers (
  id                      uuid primary key default gen_random_uuid(),
  date                    date not null,
  shift                   text not null check (shift in ('Day','Night')),
  outgoing_supervisor_id  text references employees(id),
  incoming_supervisor_id  text references employees(id),
  ore_processed           numeric(10,2),
  gold_recovered_g        numeric(10,4),
  workers_on_site         integer,
  incidents_summary       text,
  equipment_status        text,
  outstanding_tasks       text,
  safety_notes            text,
  overall_status          text default 'Normal'
                            check (overall_status in ('Normal','Caution','Critical')),
  submitted               boolean default false,
  submitted_by            text,
  submitted_at            timestamptz,
  created_by              text,
  created_at              timestamptz default now()
);

create table production_logs (
  id                    uuid primary key default gen_random_uuid(),
  date                  date not null,
  shift                 text not null check (shift in ('Day','Night')),
  ore_processed         numeric(10,2),
  plant_runtime_hrs     numeric(5,2),
  sluice_yield_g        numeric(10,4),
  concentrator_yield_g  numeric(10,4),
  table_yield_g         numeric(10,4),
  total_gold_g          numeric(10,4)
                          generated always as
                          (coalesce(sluice_yield_g,0) +
                           coalesce(concentrator_yield_g,0) +
                           coalesce(table_yield_g,0)) stored,
  downtime_entries      jsonb default '[]',
  submitted             boolean default false,
  created_by            text,
  created_at            timestamptz default now()
);

-- ============================================================
-- HR MODULE
-- ============================================================
create table payroll (
  id              uuid primary key default gen_random_uuid(),
  employee_id     text references employees(id) on delete cascade,
  month           text not null,
  year            integer not null,
  start_day       integer default 1,
  end_day         integer default 30,
  monthly_rate    numeric(10,2),
  gross_pay       numeric(10,2),
  nssa            numeric(10,2) default 0,
  paye            numeric(10,2) default 0,
  other_payments  numeric(10,2) default 0,
  other_memo      text,
  net_pay         numeric(10,2),
  paid_amount     numeric(10,2),
  payment_date    date,
  payment_method  text check (payment_method in ('Cash','Transfer','Mobile Money')),
  paid_from       text,
  status          text default 'Unpaid'
                    check (status in ('Unpaid','Partial','Paid')),
  created_at      timestamptz default now(),
  unique(employee_id, month, year)
);

create table leave_records (
  id          uuid primary key default gen_random_uuid(),
  employee_id text references employees(id) on delete cascade,
  leave_type  text,
  start_date  date not null,
  end_date    date not null,
  days_taken  integer generated always as
                (end_date - start_date + 1) stored,
  notes       text,
  created_at  timestamptz default now()
);

create table attendance (
  id           uuid primary key default gen_random_uuid(),
  date         date not null,
  shift        text check (shift in ('Day','Night')),
  employee_id  text references employees(id) on delete cascade,
  status       text default 'Present'
                 check (status in ('Present','Absent','Late','Half Day')),
  hours_worked numeric(5,2),
  notes        text,
  created_at   timestamptz default now()
);

create table disciplinary (
  id           uuid primary key default gen_random_uuid(),
  employee_id  text references employees(id) on delete cascade,
  date         date not null,
  type         text check (type in ('Verbal Warning','Written Warning','Incident','Commendation','Other')),
  description  text,
  manager_name text,
  manager_date date,
  created_at   timestamptz default now()
);

-- ============================================================
-- OPERATIONS MODULE
-- ============================================================
create table fault_log (
  id           uuid primary key default gen_random_uuid(),
  date         date,
  equipment_id text,
  description  text,
  severity     text default 'Medium' check (severity in ('Low','Medium','High')),
  photo_url    text,
  assigned_to  text,
  status       text default 'Open'
                 check (status in ('Open','In Progress','Closed')),
  notes        text,
  created_by   text,
  created_at   timestamptz default now()
);

create table consumables (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  unit               text default 'each',
  current_qty        numeric(10,2),
  reorder_threshold  numeric(10,2),
  last_replenished   date,
  notes              text,
  created_at         timestamptz default now()
);

create table equipment_hours (
  id           uuid primary key default gen_random_uuid(),
  equipment_id text not null,
  date         date not null,
  hours_run    numeric(5,2),
  operator     text,
  created_at   timestamptz default now()
);

create table fuel_log (
  id           uuid primary key default gen_random_uuid(),
  equipment_id text not null,
  date         date not null,
  litres       numeric(10,2),
  cost         numeric(10,2),
  notes        text,
  created_at   timestamptz default now()
);

create table breakdowns (
  id           uuid primary key default gen_random_uuid(),
  equipment_id text not null,
  date         date not null,
  description  text,
  downtime_hrs numeric(5,2),
  resolution   text,
  created_at   timestamptz default now()
);

create table hire_billing (
  id           uuid primary key default gen_random_uuid(),
  equipment_id text not null,
  date         date not null,
  hours        numeric(5,2),
  rate         numeric(10,2),
  amount       numeric(10,2) generated always as (hours * rate) stored,
  notes        text,
  created_at   timestamptz default now()
);

create table purchase_requests (
  id            uuid primary key default gen_random_uuid(),
  item          text not null,
  qty           numeric(10,2),
  unit          text,
  urgency       text default 'Routine'
                  check (urgency in ('Routine','Urgent','Critical')),
  requested_by  text,
  date_needed   date,
  supplier_id   text,
  status        text default 'Draft'
                  check (status in ('Draft','Approved','Ordered','In Transit','Received','Invoiced')),
  po_number     text unique,
  notes         text,
  created_by    text,
  created_at    timestamptz default now()
);

create table spend_log (
  id        uuid primary key default gen_random_uuid(),
  category  text check (category in ('Fuel','Spares','Consumables','Services','Labour')),
  amount    numeric(10,2) not null,
  date      date not null,
  po_ref    text,
  notes     text,
  created_by text,
  created_at timestamptz default now()
);

-- ============================================================
-- COMPLIANCE MODULE
-- ============================================================
create table incidents (
  id                uuid primary key default gen_random_uuid(),
  date              date not null,
  time              time,
  type              text check (type in ('Incident','Near-Miss','Property Damage','Environmental')),
  severity          text default 'Low'
                      check (severity in ('Low','Medium','High','Critical')),
  location          text,
  description       text,
  persons_involved  text,
  witnesses         text,
  immediate_action  text,
  corrective_action text,
  follow_up_date    date,
  status            text default 'Open' check (status in ('Open','Closed')),
  created_by        text,
  created_at        timestamptz default now()
);

create table toolbox_talks (
  id         uuid primary key default gen_random_uuid(),
  date       date not null,
  shift      text check (shift in ('Day','Night')),
  topic      text not null,
  attendees  jsonb default '[]',
  supervisor text,
  notes      text,
  created_by text,
  created_at timestamptz default now()
);

create table first_aid_log (
  id                    uuid primary key default gen_random_uuid(),
  date                  date not null,
  employee_id           text references employees(id),
  nature                text,
  treated_by            text,
  referred_to_hospital  text default 'No' check (referred_to_hospital in ('Yes','No')),
  created_by            text,
  created_at            timestamptz default now()
);

create table ppe_issuance (
  id          uuid primary key default gen_random_uuid(),
  employee_id text references employees(id),
  ppe_item    text,
  date_issued date,
  size_spec   text,
  condition   text default 'New' check (condition in ('New','Used')),
  issued_by   text,
  created_at  timestamptz default now()
);

create table permits (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  authority      text,
  permit_number  text,
  issue_date     date,
  expiry_date    date,
  status         text default 'Active'
                   check (status in ('Active','Expired','Pending Renewal','Suspended')),
  notes          text,
  created_at     timestamptz default now()
);

create table visitor_log (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  organization text,
  purpose      text,
  date_in      date not null,
  time_in      time,
  time_out     time,
  escorted_by  text,
  created_at   timestamptz default now()
);

create table si91_log (
  id               text primary key,   -- format: si91_YYYY-MM-DD
  date             date not null unique,
  confirmed_by     text,
  confirmed_by_id  text,
  role             text,
  shift            text,
  timestamp        timestamptz,
  created_at       timestamptz default now()
);

-- ============================================================
-- GOLD ROOM (Restricted — immutable after insert)
-- ============================================================
create table goldroom_cleanups (
  id                     uuid primary key default gen_random_uuid(),
  date                   date not null,
  shift                  text check (shift in ('Day','Night')),
  sluice_cleaned_by      text not null,
  witness_1              text not null,
  witness_2              text not null,
  concentrate_weight_kg  numeric(10,4) not null,
  notes                  text,
  submitted_by           text not null,
  submitted_at           timestamptz default now(),
  locked                 boolean default true
);

create table goldroom_pours (
  id                   uuid primary key default gen_random_uuid(),
  date                 date not null,
  gross_weight_g       numeric(10,4) not null,
  fine_gold_estimate_g numeric(10,4) not null,
  pour_date            date not null,
  supervisor_present   text not null,
  witness_present      text not null,
  notes                text,
  submitted_by         text not null,
  submitted_at         timestamptz default now(),
  locked               boolean default true
);

create table goldroom_custody (
  id               uuid primary key default gen_random_uuid(),
  date             date not null,
  transfer_type    text not null
                     check (transfer_type in ('To Fidelity Printers','To Buyer','Internal Transfer')),
  weight_g         numeric(10,4) not null,
  recipient_name   text not null,
  receipt_reference text not null,
  handed_over_by   text not null,
  received_by      text not null,
  submitted_by     text not null,
  submitted_at     timestamptz default now(),
  locked           boolean default true
);

-- ============================================================
-- PREVENT EDITS ON GOLD ROOM RECORDS
-- ============================================================
create or replace function prevent_goldroom_update()
returns trigger language plpgsql as $$
begin
  raise exception 'Gold Room records are immutable after submission';
end;
$$;

create trigger no_update_cleanups
  before update on goldroom_cleanups for each row execute function prevent_goldroom_update();
create trigger no_update_pours
  before update on goldroom_pours for each row execute function prevent_goldroom_update();
create trigger no_update_custody
  before update on goldroom_custody for each row execute function prevent_goldroom_update();

-- ============================================================
-- AUTO-GENERATE PO NUMBERS
-- ============================================================
create sequence if not exists po_number_seq start 1001;

create or replace function assign_po_number()
returns trigger language plpgsql as $$
begin
  if new.po_number is null then
    new.po_number := 'PO-' || lpad(nextval('po_number_seq')::text, 6, '0');
  end if;
  return new;
end;
$$;

create trigger trg_po_number
  before insert on purchase_requests
  for each row execute function assign_po_number();

-- ============================================================
-- INDEXES
-- ============================================================
create index idx_handovers_date      on shift_handovers(date desc);
create index idx_handovers_submitted on shift_handovers(submitted, date desc);
create index idx_production_date     on production_logs(date desc);
create index idx_incidents_status    on incidents(status, date desc);
create index idx_incidents_date      on incidents(date desc);
create index idx_si91_date           on si91_log(date desc);
create index idx_payroll_emp_month   on payroll(employee_id, year desc, month);
create index idx_attendance_date     on attendance(date desc, employee_id);
create index idx_fault_status        on fault_log(status, date desc);
create index idx_hire_billing_date   on hire_billing(date desc, equipment_id);

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table user_profiles     enable row level security;
alter table employees         enable row level security;
alter table shift_handovers   enable row level security;
alter table production_logs   enable row level security;
alter table payroll           enable row level security;
alter table leave_records     enable row level security;
alter table attendance        enable row level security;
alter table disciplinary      enable row level security;
alter table fault_log         enable row level security;
alter table consumables       enable row level security;
alter table equipment_hours   enable row level security;
alter table fuel_log          enable row level security;
alter table breakdowns        enable row level security;
alter table hire_billing      enable row level security;
alter table purchase_requests enable row level security;
alter table spend_log         enable row level security;
alter table incidents         enable row level security;
alter table toolbox_talks     enable row level security;
alter table first_aid_log     enable row level security;
alter table ppe_issuance      enable row level security;
alter table permits           enable row level security;
alter table visitor_log       enable row level security;
alter table si91_log          enable row level security;
alter table goldroom_cleanups enable row level security;
alter table goldroom_pours    enable row level security;
alter table goldroom_custody  enable row level security;

-- Helper: get current user's role
create or replace function get_my_role()
returns text language sql security definer stable as $$
  select role from user_profiles where id = auth.uid()
$$;

-- ── Standard tables: all authenticated users can read ──────────────────────
create policy "auth_read"  on employees         for select using (auth.role() = 'authenticated');
create policy "auth_write" on employees         for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on shift_handovers   for select using (auth.role() = 'authenticated');
create policy "auth_write" on shift_handovers   for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on production_logs   for select using (auth.role() = 'authenticated');
create policy "auth_write" on production_logs   for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on si91_log          for select using (auth.role() = 'authenticated');
create policy "auth_write" on si91_log          for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on incidents         for select using (auth.role() = 'authenticated');
create policy "auth_write" on incidents         for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on toolbox_talks     for select using (auth.role() = 'authenticated');
create policy "auth_write" on toolbox_talks     for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on first_aid_log     for select using (auth.role() = 'authenticated');
create policy "auth_write" on first_aid_log     for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on ppe_issuance      for select using (auth.role() = 'authenticated');
create policy "auth_write" on ppe_issuance      for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on permits           for select using (auth.role() = 'authenticated');
create policy "auth_write" on permits           for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on visitor_log       for select using (auth.role() = 'authenticated');
create policy "auth_write" on visitor_log       for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on fault_log         for select using (auth.role() = 'authenticated');
create policy "auth_write" on fault_log         for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on consumables       for select using (auth.role() = 'authenticated');
create policy "auth_write" on consumables       for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on equipment_hours   for select using (auth.role() = 'authenticated');
create policy "auth_write" on equipment_hours   for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on fuel_log          for select using (auth.role() = 'authenticated');
create policy "auth_write" on fuel_log          for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on breakdowns        for select using (auth.role() = 'authenticated');
create policy "auth_write" on breakdowns        for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on hire_billing      for select using (auth.role() = 'authenticated');
create policy "auth_write" on hire_billing      for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on purchase_requests for select using (auth.role() = 'authenticated');
create policy "auth_write" on purchase_requests for all    using (auth.role() = 'authenticated');

create policy "auth_read"  on spend_log         for select using (auth.role() = 'authenticated');
create policy "auth_write" on spend_log         for all    using (auth.role() = 'authenticated');

-- ── Payroll + HR: Owner, Mine Manager, HR/Admin only ──────────────────────
create policy "hr_read"  on payroll      for select using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));
create policy "hr_write" on payroll      for all    using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));
create policy "hr_read"  on leave_records for select using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));
create policy "hr_write" on leave_records for all    using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));
create policy "hr_read"  on disciplinary for select using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));
create policy "hr_write" on disciplinary for all    using (get_my_role() in ('Owner','Mine Manager','HR/Admin'));

-- Attendance: all roles can write their own, managers see all
create policy "attendance_read_all"  on attendance for select using (auth.role() = 'authenticated');
create policy "attendance_write_own" on attendance for insert with check (auth.role() = 'authenticated');
create policy "attendance_update_mgr" on attendance for update using (get_my_role() in ('Owner','Mine Manager','HR/Admin','Shift Supervisor'));

-- User profiles: users can only see/edit their own
create policy "own_profile" on user_profiles for all using (id = auth.uid());

-- ── Gold Room: Owner, Mine Manager, Metallurgist ONLY ──────────────────────
create policy "goldroom_read"   on goldroom_cleanups for select using (get_my_role() in ('Owner','Mine Manager','Metallurgist'));
create policy "goldroom_insert" on goldroom_cleanups for insert with check (get_my_role() in ('Owner','Mine Manager','Metallurgist'));
-- No UPDATE policy = updates blocked at DB level (trigger also prevents it)

create policy "goldroom_read"   on goldroom_pours    for select using (get_my_role() in ('Owner','Mine Manager','Metallurgist'));
create policy "goldroom_insert" on goldroom_pours    for insert with check (get_my_role() in ('Owner','Mine Manager','Metallurgist'));

create policy "goldroom_read"   on goldroom_custody  for select using (get_my_role() in ('Owner','Mine Manager','Metallurgist'));
create policy "goldroom_insert" on goldroom_custody  for insert with check (get_my_role() in ('Owner','Mine Manager','Metallurgist'));

-- ======================== seed.sql ========================
-- ============================================================
-- MineManager XPL — Seed Data
-- Run AFTER schema.sql
-- ============================================================

-- ============================================================
-- EMPLOYEES (all 24 staff from Celestium HR file)
-- ============================================================
insert into employees (id, name, role, department, employment_type, monthly_rate, status, start_date) values
  ('e001', 'Earl',                  'Owner',             'Production Leadership', 'Monthly',    0,    'Active',     '2024-01-01'),
  ('e002', 'Piyo Chiradza',         'Mine Manager',      'Production Leadership', 'Monthly',    1200, 'Active',     '2024-01-01'),
  ('e003', 'Kenneth Matombo',       'Shift Supervisor',  'Production Leadership', 'Monthly',    800,  'Active',     '2024-01-01'),
  ('e004', 'Johnson',               'Shift Supervisor',  'Production Leadership', 'Monthly',    800,  'Active',     '2024-01-01'),
  ('e005', 'Thomas Chikore',        'HSE Officer',       'HSE',                   'Monthly',    700,  'Active',     '2024-01-01'),
  ('e006', 'Tirika Faresi',         'Metallurgist',      'Plant Operations',      'Monthly',    900,  'Active',     '2024-01-01'),
  ('e007', 'Calvin',                'Plant Operator',    'Plant Operations',      'Monthly',    500,  'Active',     '2024-01-01'),
  ('e008', 'Andrew Kavhala',        'Plant Operator',    'Plant Operations',      'Monthly',    500,  'Active',     '2024-01-01'),
  ('e009', 'Morgan Mutenda',        'Artisan',           'Maintenance',           'Monthly',    600,  'Active',     '2024-01-01'),
  ('e010', 'Blessing Mbizi',        'General Worker',    'Plant Operations',      'Monthly',    380,  'Active',     '2024-01-01'),
  ('e011', 'Dyesolodge Kutyauripo', 'General Worker',    'Plant Operations',      'Monthly',    380,  'Active',     '2024-01-01'),
  ('e012', 'Obert Chingondo',       'General Worker',    'Mining & Earthmoving',  'Monthly',    380,  'Active',     '2024-01-01'),
  ('e013', 'Isiah Chidhana',        'General Worker',    'Mining & Earthmoving',  'Monthly',    380,  'Active',     '2024-01-01'),
  ('e014', 'Cloudias Musoni',       'HR/Admin',          'Admin & Support',       'Monthly',    550,  'Active',     '2024-01-01'),
  ('e015', 'Ernest Nyakudya',       'General Worker',    'Plant Operations',      'Monthly',    380,  'Active',     '2024-01-01'),
  ('e016', 'Webbester Kupera',      'General Worker',    'Plant Operations',      'Monthly',    380,  'Active',     '2024-01-01'),
  ('e017', 'Bvunye Chiwayo',        'General Worker',    'Mining & Earthmoving',  'Monthly',    380,  'Active',     '2024-01-01'),
  ('e018', 'Excavator Operator 1',  'Excavator Operator','Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e019', 'Excavator Operator 2',  'Excavator Operator','Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e020', 'Dump Truck Driver 1',   'Dump Truck Driver', 'Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e021', 'Dump Truck Driver 2',   'Dump Truck Driver', 'Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e022', 'Dump Truck Driver 3',   'Dump Truck Driver', 'Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e023', 'Dozer Operator',        'Dozer Operator',    'Mining & Earthmoving',  'Outsourced', 0,    'Outsourced', '2024-01-01'),
  ('e024', 'Security 1',            'Security',          'Admin & Support',       'Outsourced', 0,    'Outsourced', '2024-01-01')
on conflict (id) do nothing;

-- Set reports_to separately (avoids ordering issues)
update employees set reports_to = 'e001' where id = 'e002';
update employees set reports_to = 'e002' where id in ('e003','e004','e005','e006','e009','e014','e018','e019','e020','e021','e022','e023','e024');
update employees set reports_to = 'e003' where id in ('e007','e008','e010','e011','e015','e016');
update employees set reports_to = 'e004' where id in ('e012','e013','e017');

-- ============================================================
-- PERMITS (3 standard regulatory permits)
-- ============================================================
insert into permits (name, authority, permit_number, issue_date, expiry_date, status) values
  ('MMSD Mining Block Permit',       'MMSD',  'MIN/2024/0847',   '2024-01-15', '2026-12-31', 'Active'),
  ('EMA Environmental Certificate',  'EMA',   'EMA/ZW/2024/1122','2024-03-01', '2026-09-15', 'Active'),
  ('ZINWA Water Rights',             'ZINWA', 'ZW/WR/2025/0033', '2025-01-10', '2026-07-01', 'Active')
on conflict do nothing;

-- ============================================================
-- CONSUMABLES (initial stock levels)
-- ============================================================
insert into consumables (name, unit, current_qty, reorder_threshold, last_replenished, notes) values
  ('Donaldson Filter P550169',     'each',  8,    4,    current_date, 'Primary scrubber filter — HP Lubes supplier'),
  ('Donaldson Filter P822686',     'each',  6,    3,    current_date, 'Secondary filter'),
  ('Hydraulic Oil 46 (200L drum)', 'drums', 4,    2,    current_date, 'D7 Dozer + Excavators'),
  ('Grease Cartridges 400g',       'each',  20,   10,   current_date, 'All rotating equipment'),
  ('Diesel (site tank)',           'L',     3500, 1000, current_date, 'Earthmoving + generator'),
  ('Wear Plates (scrubber)',       'each',  4,    2,    current_date, 'Scrubber drum liners'),
  ('V-Belts (assorted)',           'each',  12,   4,    current_date, 'Conveyor + pump drives'),
  ('Fuse Links 16A',               'each',  30,   10,   current_date, 'Electrical panel spares'),
  ('Bearing 6205-2RS',             'each',  8,    4,    current_date, 'Conveyor idlers'),
  ('Cable Ties (bag)',             'bag',   5,    2,    current_date, 'General maintenance')
on conflict do nothing;

-- ============================================================
-- PAYROLL — May 2026 (pre-loaded as per spec)
-- ============================================================
insert into payroll (employee_id, month, year, start_day, end_day, monthly_rate, gross_pay, nssa, paye, net_pay, status) values
  ('e002', 'May', 2026, 1, 31, 1200.00, 1240.00, 50.00,  100.00, 1090.00, 'Paid'),
  ('e003', 'May', 2026, 1, 31,  800.00,  826.67, 33.60,   60.00,  733.07, 'Paid'),
  ('e004', 'May', 2026, 1, 31,  800.00,  826.67, 33.60,   60.00,  733.07, 'Unpaid'),
  ('e005', 'May', 2026, 1, 31,  700.00,  723.33, 29.40,   45.00,  648.93, 'Paid'),
  ('e006', 'May', 2026, 1, 31,  900.00,  930.00, 37.80,   75.00,  817.20, 'Paid'),
  ('e007', 'May', 2026, 1, 31,  500.00,  516.67, 21.00,   20.00,  475.67, 'Paid'),
  ('e008', 'May', 2026, 1, 31,  500.00,  516.67, 21.00,   20.00,  475.67, 'Paid'),
  ('e009', 'May', 2026, 1, 31,  600.00,  620.00, 25.20,   30.00,  564.80, 'Unpaid'),
  ('e010', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Paid'),
  ('e011', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Paid'),
  ('e012', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Paid'),
  ('e013', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Unpaid'),
  ('e014', 'May', 2026, 1, 31,  550.00,  568.33, 23.10,   25.00,  520.23, 'Paid'),
  ('e015', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Paid'),
  ('e016', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Paid'),
  ('e017', 'May', 2026, 1, 31,  380.00,  393.00, 15.96,    0.00,  377.04, 'Unpaid')
on conflict (employee_id, month, year) do nothing;

-- ======================== fix_profile_security.sql ========================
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

-- ======================== harden_rls.sql ========================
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
