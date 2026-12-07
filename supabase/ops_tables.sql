-- ============================================================
-- MineManager XPL — Security, Equipment tracker and HR roster tables
-- Modelled on the site spreadsheets (security roster, equipment tracker,
-- HR & payroll file). Run after setup_all.sql (or harden_rls.sql). Safe to re-run.
-- Holds NO personal data: imports are run separately and never committed.
--
-- Access (keep in step with src/lib/roles.js):
--   ADMIN = Owner, Mine Manager, Manager  (full access everywhere)
--   Security costs/payments: ADMIN + Finance; daily guard counts also Engineer
--   Equipment register / daily log: ADMIN + Engineer write; Finance + supervisors read
--   Contractor payments: ADMIN + Finance write; Engineer read
--   Roster (daily attendance codes): ADMIN + Finance + HR/Admin write; Engineer read
--   Payroll stays ADMIN + Finance + HR/Admin only. Employees (with pay rates) are
--   no longer readable by Goldroom/Metallurgist.
-- ============================================================

-- ---------- HR: employee fields from the Staff sheet ----------
alter table employees drop constraint if exists employees_employment_type_check;
alter table employees add constraint employees_employment_type_check
  check (employment_type in ('Monthly','Daily','Hourly','Outsourced'));
alter table employees add column if not exists daily_rate      numeric(10,2);
alter table employees add column if not exists shift           text;
alter table employees add column if not exists payment_method  text;
alter table employees add column if not exists rotation_start  date;
alter table employees add column if not exists vacation_per_25 numeric(4,1);
alter table employees add column if not exists notes           text;

-- ---------- HR: payroll fields from the Monthly/Daily Payroll sheets ----------
alter table payroll add column if not exists days_in_service  numeric(5,1);
alter table payroll add column if not exists days_paid        numeric(5,1);
alter table payroll add column if not exists basic_pay        numeric(10,2);
alter table payroll add column if not exists night_allowance  numeric(10,2) default 0;
alter table payroll add column if not exists prior_adjustment numeric(10,2) default 0;
alter table payroll add column if not exists adjustment_memo  text;

-- ---------- HR: daily roster codes (Monthly Employee / Daily Labour Roster) ----------
-- W day shift, N night shift, HD half day, H home day, S sick, L paid leave,
-- PH public holiday, T travel/training, A absent, U unpaid leave
create table if not exists roster_days (
  id          uuid primary key default gen_random_uuid(),
  employee_id text not null references employees(id) on delete cascade,
  date        date not null,
  code        text not null check (code in ('W','N','HD','H','S','L','PH','T','A','U')),
  notes       text,
  created_at  timestamptz default now(),
  unique (employee_id, date)
);
create index if not exists roster_days_date_idx on roster_days(date);

-- ---------- Security roster ----------
create table if not exists security_rates (
  id             uuid primary key default gen_random_uuid(),
  item           text not null check (item in ('Guard','Dog','Weapon')),
  monthly_rate   numeric(10,2) not null,
  effective_from date not null,
  created_at     timestamptz default now(),
  unique (item, effective_from)
);

create table if not exists security_daily (
  id           uuid primary key default gen_random_uuid(),
  date         date not null unique,
  entry_type   text default 'Actual' check (entry_type in ('Actual','Planned')),
  day_guards   integer default 0,
  night_guards integer default 0,
  dogs         integer default 0,
  weapons      integer default 0,
  notes        text,
  created_at   timestamptz default now()
);

create table if not exists security_payments (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  paid_to     text not null,
  amount      numeric(10,2) not null,
  payment_for text,
  method      text,
  created_at  timestamptz default now()
);

-- ---------- Equipment tracker ----------
create table if not exists equipment (
  id           text primary key,              -- e.g. EX-01
  type         text not null,
  description  text,
  reg_no       text,
  ownership    text default 'Hired' check (ownership in ('Owned','Hired')),
  contractor   text,
  paid_per     text default 'Hour' check (paid_per in ('Hour','Shift','Day','Month')),
  day_rate     numeric(10,2) default 0,
  night_rate   numeric(10,2) default 0,
  shift_rate   numeric(10,2) default 0,
  fuel_by      text default 'Mine' check (fuel_by in ('Mine','Contractor')),
  status       text default 'Active' check (status in ('Active','Standby','Off-hired','Broken down')),
  notes        text,
  created_at   timestamptz default now()
);

create table if not exists equipment_daily_log (
  id             uuid primary key default gen_random_uuid(),
  date           date not null,
  equipment_id   text not null references equipment(id) on update cascade,
  day_hours      numeric(5,2) default 0,
  night_hours    numeric(5,2) default 0,
  shifts         numeric(5,2) default 0,
  downtime_hours numeric(5,2) default 0,
  work_done      text,
  day_rate       numeric(10,2) default 0,   -- copied from the register when logged
  night_rate     numeric(10,2) default 0,
  shift_rate     numeric(10,2) default 0,
  cost           numeric(10,2) generated always as
                   (coalesce(day_hours,0)*coalesce(day_rate,0) + coalesce(night_hours,0)*coalesce(night_rate,0)
                    + coalesce(shifts,0)*coalesce(shift_rate,0)) stored,
  notes          text,
  created_at     timestamptz default now(),
  unique (date, equipment_id)
);

alter table fuel_log add column if not exists price_per_litre numeric(10,3);
alter table fuel_log add column if not exists paid_by         text;
alter table fuel_log add column if not exists meter_reading   numeric(12,1);
alter table fuel_log add column if not exists fuelled_by      text;

create table if not exists contractor_payments (
  id             uuid primary key default gen_random_uuid(),
  date           date not null,
  contractor     text not null,
  invoice_no     text,
  period_covered text,
  description    text,
  amount_invoiced numeric(10,2) default 0,
  amount_paid    numeric(10,2) default 0,
  balance        numeric(10,2) generated always as (coalesce(amount_invoiced,0) - coalesce(amount_paid,0)) stored,
  method         text,
  notes          text,
  created_at     timestamptz default now()
);

-- Seed the register from the app's equipment list (only if empty)
insert into equipment (id, type, description, ownership, contractor, paid_per, day_rate, night_rate)
select * from (values
  ('eq001','Plant','140 TPH Alluvial Scrubber','Owned','Njeni (own)','Hour',0,0),
  ('eq002','Plant','Centrifugal Concentrator','Owned','Njeni (own)','Hour',0,0),
  ('eq003','Plant','Shaking Table','Owned','Njeni (own)','Hour',0,0),
  ('eq004','Dozer','D7 Dozer','Hired','Mandebvu Contracting','Hour',65,65),
  ('eq005','Excavator','Excavator 1','Hired',null,'Hour',0,0),
  ('eq006','Excavator','Excavator 2','Hired',null,'Hour',0,0),
  ('eq007','Tipper','Dump Truck 1','Hired',null,'Shift',0,0),
  ('eq008','Tipper','Dump Truck 2','Hired',null,'Shift',0,0),
  ('eq009','Tipper','Dump Truck 3','Hired',null,'Shift',0,0)
) v(id,type,description,ownership,contractor,paid_per,day_rate,night_rate)
where not exists (select 1 from equipment);

-- ---------- RLS ----------
alter table roster_days         enable row level security;
alter table security_rates      enable row level security;
alter table security_daily      enable row level security;
alter table security_payments   enable row level security;
alter table equipment           enable row level security;
alter table equipment_daily_log enable row level security;
alter table contractor_payments enable row level security;

do $$
declare
  t text;
  spec record;
begin
  for spec in select * from (values
    -- table,               read roles,                                                                write roles
    ('roster_days',         '{Owner,Mine Manager,Manager,Finance,HR/Admin,Engineer}',                 '{Owner,Mine Manager,Manager,Finance,HR/Admin}'),
    ('security_rates',      '{Owner,Mine Manager,Manager,Finance,Engineer}',                          '{Owner,Mine Manager,Manager,Finance}'),
    ('security_daily',      '{Owner,Mine Manager,Manager,Finance,Engineer}',                          '{Owner,Mine Manager,Manager,Finance,Engineer}'),
    ('security_payments',   '{Owner,Mine Manager,Manager,Finance}',                                   '{Owner,Mine Manager,Manager,Finance}'),
    ('equipment',           '{Owner,Mine Manager,Manager,Engineer,Finance,Shift Supervisor}',         '{Owner,Mine Manager,Manager,Engineer}'),
    ('equipment_daily_log', '{Owner,Mine Manager,Manager,Engineer,Finance,Shift Supervisor}',         '{Owner,Mine Manager,Manager,Engineer}'),
    ('contractor_payments', '{Owner,Mine Manager,Manager,Finance,Engineer}',                          '{Owner,Mine Manager,Manager,Finance}'),
    ('employees',           '{Owner,Mine Manager,Manager,Engineer,Finance,HR/Admin,Camp Manager,Shift Supervisor,HSE Officer}',
                            '{Owner,Mine Manager,Manager,Camp Manager,HR/Admin,Finance}')
  ) s(tbl, r, w) loop
    t := spec.tbl;
    execute format('drop policy if exists "rbac_read" on %I', t);
    execute format('drop policy if exists "rbac_insert" on %I', t);
    execute format('drop policy if exists "rbac_update" on %I', t);
    execute format('drop policy if exists "rbac_delete" on %I', t);
    execute format('create policy "rbac_read"   on %I for select using (has_role(variadic %L::text[]))', t, spec.r);
    execute format('create policy "rbac_insert" on %I for insert with check (has_role(variadic %L::text[]))', t, spec.w);
    execute format('create policy "rbac_update" on %I for update using (has_role(variadic %L::text[])) with check (has_role(variadic %L::text[]))', t, spec.w, spec.w);
    execute format('create policy "rbac_delete" on %I for delete using (has_role(variadic %L::text[]))', t, spec.w);
  end loop;
end $$;

-- Security monthly rates in use (Pro Rata Calc sheet, Oct–Nov 2026)
insert into security_rates (item, monthly_rate, effective_from) values
  ('Guard', 500, '2026-10-01'), ('Dog', 200, '2026-10-01'), ('Weapon', 100, '2026-10-01')
on conflict (item, effective_from) do nothing;

-- Admins (and HR) may delete attendance rows; there was no delete policy at all before.
drop policy if exists "attendance_delete_admin" on attendance;
create policy "attendance_delete_admin" on attendance for delete
  using (has_role('Owner','Mine Manager','Manager','HR/Admin'));
