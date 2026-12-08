-- ============================================================================
-- Build instructions v1.0, step 5: yellow fleet, maintenance and hire, fuel.
--
-- Run AFTER v1_step4_daily_ops.sql, once, in Supabase -> SQL Editor.
-- Keeps the machine register (equipment). The old empty log tables
-- (equipment_daily_log, fault_log) are rebuilt; breakdowns, equipment_hours and
-- hire_billing are left as they are (empty, no longer used by the app).
--   * Machine register: identity, ownership and hire terms, meter, status,
--     documents with expiry, service rules.
--   * Daily machine log: hours from meter readings, hire cost and fuel per
--     hour calculated, meter can never go backwards.
--   * Pre-start checks: a failed item opens a job card; a safety-critical
--     failure marks the machine down.
--   * Job cards, service records, hire invoices matched to logged hours,
--     contractor register.
--   * Fuel: deliveries, issues, tank balance, daily dip reconciliation.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Machine register
-- ---------------------------------------------------------------------------
alter table equipment add column if not exists make             text;
alter table equipment add column if not exists model            text;
alter table equipment add column if not exists year             integer;
alter table equipment add column if not exists serial_no        text;
alter table equipment add column if not exists photos           jsonb not null default '[]'::jsonb;
alter table equipment add column if not exists contract_start   date;
alter table equipment add column if not exists contract_end     date;
alter table equipment add column if not exists purchase_cost    numeric;
alter table equipment add column if not exists current_meter    numeric;
alter table equipment add column if not exists service_every_hours numeric;
alter table equipment add column if not exists service_every_days  integer;
alter table equipment add column if not exists down_since       timestamptz;
alter table equipment add column if not exists expected_back    timestamptz;

-- status words from the guide: Working, Idle, Down, In workshop, Off site
alter table equipment drop constraint if exists equipment_status_check;
update equipment set status = case status when 'Active' then 'Working' when 'Standby' then 'Idle'
                                          when 'Broken down' then 'Down' when 'Off-hired' then 'Off site' else status end;
alter table equipment alter column status set default 'Working';
alter table equipment add constraint equipment_status_check check (status in ('Working', 'Idle', 'Down', 'In workshop', 'Off site'));
alter table equipment drop constraint if exists chk_fleet_numbers;
alter table equipment add constraint chk_fleet_numbers check (
  coalesce(purchase_cost, 0) >= 0 and coalesce(current_meter, 0) >= 0
  and coalesce(service_every_hours, 1) > 0 and coalesce(service_every_days, 1) > 0
  and (year is null or year between 1950 and 2100)
  and (contract_end is null or contract_start is null or contract_end >= contract_start));
-- hired machines need supplier, rate and contract dates (checked when the register entry is saved)
create or replace function equipment_guard() returns trigger language plpgsql as $$
begin
  if new.ownership = 'Hired' and (tg_op = 'INSERT' or old.ownership is distinct from 'Hired') then
    if coalesce(trim(new.contractor), '') = '' then raise exception 'A hired machine needs its supplier'; end if;
    if coalesce(new.day_rate, 0) = 0 and coalesce(new.shift_rate, 0) = 0 then raise exception 'A hired machine needs its hire rate'; end if;
    if new.contract_start is null then raise exception 'A hired machine needs the contract start date'; end if;
  end if;
  -- going down or into the workshop needs an open job card (made by machine_set_status)
  if tg_op = 'UPDATE' and new.status in ('Down', 'In workshop') and old.status not in ('Down', 'In workshop') then
    if not exists (select 1 from job_cards where equipment_id = new.id and status not in ('Done', 'Closed')) then
      raise exception 'Use "Mark down" so the fault and expected return are recorded on a job card';
    end if;
    new.down_since := coalesce(new.down_since, now());
  end if;
  if new.status not in ('Down', 'In workshop') then new.down_since := null; new.expected_back := null; end if;
  return new;
end $$;

create table if not exists equipment_documents (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  text not null references equipment(id) on update cascade,
  kind          text not null check (kind in ('Registration', 'Insurance', 'Hire contract', 'Fitness', 'Other')),
  number        text,
  expiry_date   date,
  file_path     text,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Job cards (rebuilds the empty fault_log idea as proper job cards)
-- ---------------------------------------------------------------------------
create table if not exists job_cards (
  id            uuid primary key default gen_random_uuid(),
  number        serial,
  equipment_id  text not null references equipment(id) on update cascade,
  fault         text not null check (length(trim(fault)) > 0),
  priority      text not null default 'Medium' check (priority in ('Low', 'Medium', 'High', 'Machine down')),
  status        text not null default 'Open' check (status in ('Open', 'In progress', 'Waiting for parts', 'Done', 'Closed')),
  source        text not null default 'Manual' check (source in ('Manual', 'Pre-start', 'Status change')),
  assigned_to   text,
  contractor_id uuid,
  stopped_at    timestamptz,
  back_at       timestamptz,
  expected_back timestamptz,
  downtime_hours numeric,                          -- calculated
  cause         text check (cause is null or cause in ('Wear', 'Operator error', 'Lack of service', 'Accident', 'Parts failure', 'Tyre', 'Electrical', 'Hydraulic', 'Other')),
  cause_comment text,
  work_done     text,
  done_by       text,
  parts         jsonb not null default '[]'::jsonb, -- [{item, qty, cost}] (linked to Stores in step 6)
  parts_cost    numeric not null default 0,         -- calculated from parts
  labour_cost   numeric not null default 0 check (labour_cost >= 0),
  total_cost    numeric,                            -- calculated
  photos        jsonb not null default '[]'::jsonb,
  checked_by    text,
  closed_at     timestamptz,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);

create or replace function job_card_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare p jsonb; v_parts numeric := 0;
begin
  if tg_op = 'INSERT' and new.status = 'Closed' then raise exception 'A new job card cannot start as Closed'; end if;
  if tg_op = 'UPDATE' and old.status = 'Closed' then raise exception 'A closed job card cannot be changed'; end if;
  if new.back_at is not null and new.stopped_at is not null and new.back_at <= new.stopped_at then
    raise exception 'Time back must be after the time the machine stopped';
  end if;
  new.downtime_hours := case when new.back_at is not null and new.stopped_at is not null
                             then round(extract(epoch from new.back_at - new.stopped_at) / 3600.0, 2) end;
  for p in select * from jsonb_array_elements(coalesce(new.parts, '[]'::jsonb)) loop
    if coalesce((p->>'qty')::numeric, 0) <= 0 then raise exception 'Part quantity must be more than zero'; end if;
    if coalesce((p->>'cost')::numeric, 0) < 0 then raise exception 'Part cost cannot be negative'; end if;
    v_parts := v_parts + coalesce((p->>'cost')::numeric, 0);
  end loop;
  new.parts_cost := v_parts;
  new.total_cost := v_parts + coalesce(new.labour_cost, 0);
  if new.status in ('Done', 'Closed') then
    if new.cause is null then raise exception 'Pick the cause before the job is done'; end if;
    if coalesce(trim(new.work_done), '') = '' then raise exception 'Write the work done before the job is done'; end if;
    if coalesce(trim(new.done_by), '') = '' then raise exception 'Say who did the work'; end if;
  end if;
  if new.status = 'Closed' then
    if old.status <> 'Done' then raise exception 'Mark the job Done before the Engineer closes it'; end if;
    if not has_role('Engineer', 'Manager') then raise exception 'Only the Engineer closes a job card after checking the work'; end if;
    if lower(trim(new.done_by)) = lower(trim(my_name())) then raise exception 'You did this work: another Engineer or the Manager must check and close it'; end if;
    new.checked_by := my_name(); new.closed_at := now();
    if new.back_at is null then new.back_at := now();
      new.downtime_hours := case when new.stopped_at is not null then round(extract(epoch from new.back_at - new.stopped_at) / 3600.0, 2) end;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_job_card_guard on job_cards;
create trigger trg_job_card_guard before insert or update on job_cards for each row execute function job_card_guard();

-- when the last open card for a down machine closes, the machine is working again
create or replace function job_card_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Closed' and not exists (select 1 from job_cards where equipment_id = new.equipment_id and status <> 'Closed' and id <> new.id) then
    update equipment set status = 'Working' where id = new.equipment_id and status in ('Down', 'In workshop');
  end if;
  return null;
end $$;
drop trigger if exists trg_job_card_after on job_cards;
create trigger trg_job_card_after after update on job_cards for each row execute function job_card_after();

-- Mark a machine down: fault and expected return are required, a job card is created.
create or replace function machine_set_status(p_id text, p_status text, p_fault text default null,
                                               p_expected_back timestamptz default null, p_priority text default 'Machine down')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_card uuid;
begin
  if not has_role('Engineer', 'Manager') then raise exception 'Only the Engineer changes machine status'; end if;
  if p_status in ('Down', 'In workshop') then
    if coalesce(trim(p_fault), '') = '' then raise exception 'Describe the fault'; end if;
    if p_expected_back is null then raise exception 'Give the expected return time'; end if;
    if p_expected_back <= now() then raise exception 'Expected return must be in the future'; end if;
    insert into job_cards (equipment_id, fault, priority, source, stopped_at, expected_back)
    values (p_id, trim(p_fault), coalesce(p_priority, 'Machine down'), 'Status change', now(), p_expected_back)
    returning id into v_card;
    update equipment set status = p_status, expected_back = p_expected_back where id = p_id;
  else
    if exists (select 1 from job_cards where equipment_id = p_id and status not in ('Done', 'Closed') and priority = 'Machine down') then
      raise exception 'Close the open machine-down job card first';
    end if;
    update equipment set status = p_status where id = p_id;
  end if;
  if not found then raise exception 'Machine not found'; end if;
  return v_card;
end $$;
grant execute on function machine_set_status(text, text, text, timestamptz, text) to authenticated;

drop trigger if exists trg_equipment_guard on equipment;
create trigger trg_equipment_guard before insert or update on equipment for each row execute function equipment_guard();

-- ---------------------------------------------------------------------------
-- 3. Daily machine log (rebuilds the empty equipment_daily_log)
-- ---------------------------------------------------------------------------
drop table if exists equipment_daily_log cascade;
create table equipment_daily_log (
  id             uuid primary key default gen_random_uuid(),
  date           date not null,
  shift          text not null default 'Day' check (shift in ('Day', 'Night')),
  equipment_id   text not null references equipment(id) on update cascade,
  operator       text not null check (length(trim(operator)) > 0),
  start_meter    numeric not null check (start_meter >= 0),
  end_meter      numeric not null check (end_meter >= 0),
  hours_worked   numeric,                       -- calculated
  planned_hours  numeric not null default 12 check (planned_hours between 0 and 24),
  downtime_hours numeric not null default 0 check (downtime_hours >= 0),
  meter_photo    text,
  fuel_added_l   numeric check (fuel_added_l is null or fuel_added_l >= 0),
  work_done      text,
  loads          integer check (loads is null or loads >= 0),
  fault_noticed  text,
  hire_rate      numeric,                       -- copied from the register
  expected_cost  numeric,                       -- calculated (hired machines)
  fuel_per_hour  numeric,                       -- calculated
  fuel_jump      boolean not null default false,-- fuel per hour well above the machine's recent average
  created_by     text default my_name(),
  created_at     timestamptz not null default now(),
  unique (equipment_id, date, shift)
);

create or replace function machine_log_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_last numeric; v_other numeric; v_eq equipment; v_avg numeric;
begin
  select * into v_eq from equipment where id = new.equipment_id;
  if tg_op = 'UPDATE' and new.fuel_added_l is distinct from old.fuel_added_l then
    raise exception 'Fuel on a saved log goes through Fuel issues; correct it there';
  end if;
  if new.end_meter < new.start_meter then
    raise exception 'End meter (%) is below start meter (%)', new.end_meter, new.start_meter;
  end if;
  select max(end_meter) into v_last from equipment_daily_log
   where equipment_id = new.equipment_id and id <> new.id and (date, shift) < (new.date, new.shift);
  if v_last is not null and new.start_meter < v_last then
    raise exception 'Start meter % is lower than the last reading % for %: check the meter', new.start_meter, v_last, new.equipment_id;
  end if;
  select min(start_meter) into v_last from equipment_daily_log
   where equipment_id = new.equipment_id and id <> new.id and (date, shift) > (new.date, new.shift);
  if v_last is not null and new.end_meter > v_last then
    raise exception 'End meter % is above the next logged start meter % for %: check the meter', new.end_meter, v_last, new.equipment_id;
  end if;
  new.hours_worked := new.end_meter - new.start_meter;
  if new.hours_worked > new.planned_hours then
    raise exception 'Hours worked (%) cannot be more than the planned % hours', new.hours_worked, new.planned_hours;
  end if;
  if new.downtime_hours > new.planned_hours then
    raise exception 'Downtime (% h) cannot be more than the planned % hours', new.downtime_hours, new.planned_hours;
  end if;
  if new.hours_worked + new.downtime_hours > new.planned_hours then
    raise exception 'Hours worked plus downtime (% h) cannot be more than the planned % hours', new.hours_worked + new.downtime_hours, new.planned_hours;
  end if;
  select coalesce(sum(hours_worked), 0) into v_other from equipment_daily_log
   where equipment_id = new.equipment_id and date = new.date and id <> new.id;
  if v_other + new.hours_worked > 24 then
    raise exception 'Day plus night hours for % on % would be % h: more than 24 in one day', new.equipment_id, new.date, v_other + new.hours_worked;
  end if;
  -- hire cost from logged hours (never typed)
  if v_eq.ownership = 'Hired' then
    new.hire_rate := case v_eq.paid_per
                       when 'Hour'  then case when new.shift = 'Night' and coalesce(v_eq.night_rate, 0) > 0 then v_eq.night_rate else v_eq.day_rate end
                       when 'Shift' then v_eq.shift_rate
                       when 'Day'   then v_eq.day_rate
                       else null end;
    new.expected_cost := case v_eq.paid_per
                       when 'Hour'  then round(new.hours_worked * coalesce(new.hire_rate, 0), 2)
                       when 'Shift' then case when new.hours_worked > 0 then coalesce(new.hire_rate, 0) else 0 end
                       when 'Day'   then case when new.shift = 'Day' then coalesce(new.hire_rate, 0) else 0 end
                       else null end;
  else
    new.hire_rate := null; new.expected_cost := null;
  end if;
  -- fuel per hour and a jump warning against the last 10 logs
  new.fuel_per_hour := case when coalesce(new.fuel_added_l, 0) > 0 and new.hours_worked > 0 then round(new.fuel_added_l / new.hours_worked, 2) end;
  select avg(fuel_per_hour) into v_avg from (
    select fuel_per_hour from equipment_daily_log where equipment_id = new.equipment_id and id <> new.id and fuel_per_hour is not null
     order by date desc, shift desc limit 10) x;
  new.fuel_jump := new.fuel_per_hour is not null and v_avg is not null and new.fuel_per_hour > v_avg * 1.3;
  return new;
end $$;
drop trigger if exists trg_machine_log_calc on equipment_daily_log;
create trigger trg_machine_log_calc before insert or update on equipment_daily_log for each row execute function machine_log_calc();

-- fuel added goes into fuel issues; meter on the register moves forward
create or replace function machine_log_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.fuel_added_l, 0) > 0 then
    insert into fuel_log (equipment_id, date, litres, meter_reading, fuelled_by, notes, source_log_id)
    values (new.equipment_id, new.date, new.fuel_added_l, new.end_meter, new.operator, 'From daily machine log', new.id);
  end if;
  update equipment set current_meter = greatest(coalesce(current_meter, 0), new.end_meter) where id = new.equipment_id;
  return null;
end $$;
drop trigger if exists trg_machine_log_after on equipment_daily_log;
create trigger trg_machine_log_after after insert on equipment_daily_log for each row execute function machine_log_after();

-- ---------------------------------------------------------------------------
-- 4. Pre-start checks
-- ---------------------------------------------------------------------------
create table if not exists prestart_checks (
  id            uuid primary key default gen_random_uuid(),
  date          date not null default current_date,
  shift         text not null default 'Day' check (shift in ('Day', 'Night')),
  equipment_id  text not null references equipment(id) on update cascade,
  operator      text not null check (length(trim(operator)) > 0),
  items         jsonb not null,                -- [{item, ok, note}]
  failed_items  text[],                        -- calculated
  critical_fail boolean not null default false,-- calculated
  job_card_id   uuid,
  created_by    text default my_name(),
  created_at    timestamptz not null default now(),
  unique (equipment_id, date, shift)
);
create or replace function prestart_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  if jsonb_array_length(coalesce(new.items, '[]'::jsonb)) = 0 then raise exception 'The checklist is empty'; end if;
  new.failed_items := '{}';
  for e in select * from jsonb_array_elements(new.items) loop
    if e->>'ok' is null then raise exception 'Answer every checklist item (%)', e->>'item'; end if;
    if not (e->>'ok')::boolean then
      if coalesce(trim(e->>'note'), '') = '' then raise exception 'Say what is wrong with: %', e->>'item'; end if;
      new.failed_items := new.failed_items || (e->>'item');
    end if;
  end loop;
  -- safety-critical items (server list, not the form's)
  new.critical_fail := new.failed_items && array['Brakes', 'Steering', 'Safety items', 'Seat belt'];
  return new;
end $$;
create or replace function prestart_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_card uuid;
begin
  if cardinality(new.failed_items) > 0 then
    insert into job_cards (equipment_id, fault, priority, source, stopped_at)
    values (new.equipment_id,
            'Pre-start check failed: ' || (select string_agg(e->>'item' || ' (' || (e->>'note') || ')', '; ')
                                            from jsonb_array_elements(new.items) e where not (e->>'ok')::boolean),
            case when new.critical_fail then 'Machine down' else 'Medium' end, 'Pre-start',
            case when new.critical_fail then now() end)
    returning id into v_card;
    update prestart_checks set job_card_id = v_card where id = new.id;
    if new.critical_fail then
      update equipment set status = 'Down' where id = new.equipment_id and status not in ('Down', 'In workshop');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists trg_prestart_before on prestart_checks;
create trigger trg_prestart_before before insert on prestart_checks for each row execute function prestart_before();
drop trigger if exists trg_prestart_after on prestart_checks;
create trigger trg_prestart_after after insert on prestart_checks for each row execute function prestart_after();

-- ---------------------------------------------------------------------------
-- 5. Service schedule
-- ---------------------------------------------------------------------------
create table if not exists service_records (
  id            uuid primary key default gen_random_uuid(),
  equipment_id  text not null references equipment(id) on update cascade,
  date          date not null,
  meter         numeric not null check (meter >= 0),
  work_done     text not null check (length(trim(work_done)) > 0),
  parts         jsonb not null default '[]'::jsonb,
  parts_cost    numeric not null default 0 check (parts_cost >= 0),
  labour_cost   numeric not null default 0 check (labour_cost >= 0),
  total_cost    numeric generated always as (parts_cost + labour_cost) stored,
  done_by       text,
  photos        jsonb not null default '[]'::jsonb,
  next_due_meter numeric,                       -- calculated
  next_due_date  date,                          -- calculated
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);
create or replace function service_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_eq equipment; p jsonb; v_parts numeric := 0;
begin
  select * into v_eq from equipment where id = new.equipment_id;
  for p in select * from jsonb_array_elements(coalesce(new.parts, '[]'::jsonb)) loop
    if coalesce((p->>'qty')::numeric, 0) <= 0 then raise exception 'Part quantity must be more than zero'; end if;
    v_parts := v_parts + coalesce((p->>'cost')::numeric, 0);
  end loop;
  if jsonb_array_length(coalesce(new.parts, '[]'::jsonb)) > 0 then new.parts_cost := v_parts; end if;
  new.next_due_meter := case when v_eq.service_every_hours is not null then new.meter + v_eq.service_every_hours end;
  new.next_due_date  := case when v_eq.service_every_days is not null then new.date + v_eq.service_every_days end;
  update equipment set current_meter = greatest(coalesce(current_meter, 0), new.meter) where id = new.equipment_id;
  return new;
end $$;
drop trigger if exists trg_service_calc on service_records;
create trigger trg_service_calc before insert or update on service_records for each row execute function service_calc();

-- next service per machine: amber 14 days or 50 hours before due, red when overdue
create or replace view service_due with (security_invoker = true) as
  select e.id as equipment_id, e.type, e.current_meter, e.service_every_hours, e.service_every_days,
         s.date as last_service_date, s.meter as last_service_meter,
         coalesce(s.meter, 0) + e.service_every_hours as due_meter,
         coalesce(s.date, e.created_at::date) + e.service_every_days as due_date,
         case
           when (e.service_every_hours is not null and coalesce(e.current_meter, 0) >= coalesce(s.meter, 0) + e.service_every_hours)
             or (e.service_every_days is not null and current_date >= coalesce(s.date, e.created_at::date) + e.service_every_days) then 'Overdue'
           when (e.service_every_hours is not null and coalesce(e.current_meter, 0) >= coalesce(s.meter, 0) + e.service_every_hours - 50)
             or (e.service_every_days is not null and current_date >= coalesce(s.date, e.created_at::date) + e.service_every_days - 14) then 'Due soon'
           when e.service_every_hours is null and e.service_every_days is null then 'No rule'
           else 'OK' end as service_status
  from equipment e
  left join lateral (select date, meter from service_records r where r.equipment_id = e.id order by date desc, meter desc limit 1) s on true;
grant select on service_due to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Contractors and hire invoices
-- ---------------------------------------------------------------------------
create table if not exists contractors (
  id            uuid primary key default gen_random_uuid(),
  company       text not null unique check (length(trim(company)) > 0),
  contact       text,
  phone         text,
  work_type     text,
  rate          numeric check (rate is null or rate >= 0),
  rate_unit     text,
  contract_start date,
  contract_end   date,
  documents     jsonb not null default '[]'::jsonb,
  notes         text,
  created_at    timestamptz not null default now(),
  constraint chk_contract_dates check (contract_end is null or contract_start is null or contract_end >= contract_start)
);
alter table job_cards drop constraint if exists job_cards_contractor_fk;
alter table job_cards add constraint job_cards_contractor_fk foreign key (contractor_id) references contractors(id);

create table if not exists hire_invoices (
  id              uuid primary key default gen_random_uuid(),
  equipment_id    text not null references equipment(id) on update cascade,
  supplier        text,                          -- from the register
  invoice_no      text not null check (length(trim(invoice_no)) > 0),
  period_from     date not null,
  period_to       date not null,
  invoice_amount  numeric not null check (invoice_amount >= 0),
  logged_hours    numeric,                       -- calculated from daily logs
  expected_cost   numeric,                       -- calculated from daily logs
  difference      numeric,                       -- invoice - expected
  explanation     text,
  manager_approved_by text,
  manager_approved_at timestamptz,
  status          text not null default 'Received' check (status in ('Received', 'Paid')),
  paid_by         text,
  paid_at         timestamptz,
  created_by      text default my_name(),
  created_at      timestamptz not null default now(),
  unique (equipment_id, invoice_no),
  constraint chk_period check (period_to >= period_from)
);
create or replace function hire_invoice_calc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'Paid' then raise exception 'A paid hire invoice cannot be changed'; end if;
  select contractor into new.supplier from equipment where id = new.equipment_id;
  select coalesce(sum(hours_worked), 0), coalesce(sum(expected_cost), 0) into new.logged_hours, new.expected_cost
    from equipment_daily_log where equipment_id = new.equipment_id and date between new.period_from and new.period_to;
  new.difference := round(new.invoice_amount - new.expected_cost, 2);
  -- any change to the amount or period cancels an earlier approval
  if tg_op = 'UPDATE' and (new.invoice_amount, new.period_from, new.period_to) is distinct from (old.invoice_amount, old.period_from, old.period_to) then
    new.manager_approved_by := null; new.manager_approved_at := null;
  end if;
  if new.status = 'Paid' then
    if tg_op = 'INSERT' then raise exception 'Record the invoice first, then pay it'; end if;
    if not has_role('Finance', 'Manager') then raise exception 'Only Finance pays hire invoices'; end if;
    if abs(new.difference) > 0.01 and (coalesce(trim(new.explanation), '') = '' or new.manager_approved_by is null) then
      raise exception 'Invoice differs from logged hours by %: needs a written explanation and Manager approval before payment', new.difference;
    end if;
    new.paid_by := my_name(); new.paid_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_hire_invoice_calc on hire_invoices;
create trigger trg_hire_invoice_calc before insert or update on hire_invoices for each row execute function hire_invoice_calc();

create or replace function hire_invoice_approve(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Manager') then raise exception 'Only the Manager approves an invoice that differs from logged hours'; end if;
  if exists (select 1 from hire_invoices where id = p_id and coalesce(trim(explanation), '') = '') then
    raise exception 'Finance must write the explanation first';
  end if;
  update hire_invoices set manager_approved_by = my_name(), manager_approved_at = now() where id = p_id and status = 'Received';
  if not found then raise exception 'Open invoice not found'; end if;
end $$;
grant execute on function hire_invoice_approve(uuid) to authenticated;
-- the approval columns can only be set through hire_invoice_approve
create or replace function hire_invoice_no_self_approve() returns trigger language plpgsql as $$
begin
  if (new.manager_approved_by is distinct from old.manager_approved_by) and new.manager_approved_by is not null
     and not has_role('Manager') then
    raise exception 'Only the Manager approves';
  end if;
  return new;
end $$;
drop trigger if exists trg_hire_no_self on hire_invoices;
create trigger trg_hire_no_self before update on hire_invoices for each row execute function hire_invoice_no_self_approve();

-- ---------------------------------------------------------------------------
-- 7. Fuel control: deliveries, issues, tank balance, daily dip
-- ---------------------------------------------------------------------------
insert into site_settings (key, value) values ('fuel_opening_l', 0), ('fuel_gap_limit_l', 50) on conflict do nothing;
-- Finance sets the reconciliation limit
drop policy if exists m_write_fin on site_settings;
create policy m_write_fin on site_settings for update using (has_role('Finance') and key = 'fuel_gap_limit_l') with check (has_role('Finance') and key = 'fuel_gap_limit_l');

create table if not exists fuel_deliveries (
  id              uuid primary key default gen_random_uuid(),
  date            date not null,
  supplier        text not null check (length(trim(supplier)) > 0),
  litres          numeric not null check (litres > 0),
  price_per_litre numeric not null check (price_per_litre > 0),
  total           numeric generated always as (round(litres * price_per_litre, 2)) stored,
  dip_before_l    numeric check (dip_before_l is null or dip_before_l >= 0),
  dip_after_l     numeric check (dip_after_l is null or dip_after_l >= 0),
  note_no         text,
  note_photo      text,
  created_by      text default my_name(),
  created_at      timestamptz not null default now()
);

alter table fuel_log add column if not exists issued_at     timestamptz;
alter table fuel_log add column if not exists source_log_id uuid;
alter table fuel_log alter column litres set not null;
alter table fuel_log drop constraint if exists chk_litres_pos;
alter table fuel_log add constraint chk_litres_pos check (litres > 0);

create or replace function fuel_tank_balance(p_at date default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select value from site_settings where key = 'fuel_opening_l'), 0)
       + coalesce((select sum(litres) from fuel_deliveries where date <= coalesce(p_at, 'infinity'::date)), 0)
       - coalesce((select sum(litres) from fuel_log where coalesce(paid_by, 'Mine') <> 'Contractor' and date <= coalesce(p_at, 'infinity'::date)), 0)
$$;
grant execute on function fuel_tank_balance(date) to authenticated;

create or replace function fuel_issue_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bal numeric; v_price numeric;
begin
  new.issued_at := coalesce(new.issued_at, now());
  if coalesce(new.paid_by, 'Mine') <> 'Contractor' then
    v_bal := fuel_tank_balance(null) + case when tg_op = 'UPDATE' then old.litres else 0 end;
    if new.litres > v_bal then
      raise exception 'Only % L in the tank: this issue of % L would take it below zero', round(v_bal, 1), new.litres;
    end if;
    select price_per_litre into v_price from fuel_deliveries where date <= new.date order by date desc, created_at desc limit 1;
    if v_price is not null then
      new.price_per_litre := v_price;
      new.cost := round(new.litres * v_price, 2);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_fuel_issue_guard on fuel_log;
create trigger trg_fuel_issue_guard before insert or update of litres, paid_by on fuel_log for each row execute function fuel_issue_guard();

create table if not exists fuel_dips (
  id            uuid primary key default gen_random_uuid(),
  date          date not null unique,
  measured_l    numeric not null check (measured_l >= 0),
  calculated_l  numeric,                         -- calculated
  gap_l         numeric,                         -- measured - calculated
  over_limit    boolean not null default false,  -- calculated
  explanation   text,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);
create or replace function fuel_dip_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limit numeric;
begin
  new.calculated_l := fuel_tank_balance(new.date);
  new.gap_l := round(new.measured_l - new.calculated_l, 1);
  select value into v_limit from site_settings where key = 'fuel_gap_limit_l';
  new.over_limit := v_limit is not null and abs(new.gap_l) > v_limit;
  return new;
end $$;
drop trigger if exists trg_fuel_dip_calc on fuel_dips;
create trigger trg_fuel_dip_calc before insert or update on fuel_dips for each row execute function fuel_dip_calc();

-- ---------------------------------------------------------------------------
-- 8. Machine measures by month (availability, use, cost per hour, fuel per hour)
-- ---------------------------------------------------------------------------
create or replace view machine_month as
  with logs as (
    select equipment_id, date_trunc('month', date)::date as month,
           sum(planned_hours) as planned_h, sum(downtime_hours) as down_h, sum(hours_worked) as worked_h,
           sum(coalesce(expected_cost, 0)) as hire_cost
      from equipment_daily_log group by 1, 2),
  fuel as (
    select equipment_id, date_trunc('month', date)::date as month, sum(litres) as litres, sum(coalesce(cost, 0)) as fuel_cost
      from fuel_log group by 1, 2),
  jobs as (
    select equipment_id, date_trunc('month', created_at)::date as month, sum(coalesce(total_cost, 0)) as repair_cost
      from job_cards group by 1, 2),
  svc as (
    select equipment_id, date_trunc('month', date)::date as month, sum(total_cost) as service_cost
      from service_records group by 1, 2),
  keys as (select equipment_id, month from logs union select equipment_id, month from fuel
           union select equipment_id, month from jobs union select equipment_id, month from svc)
  select k.equipment_id, k.month,
         coalesce(l.planned_h, 0) as planned_hours, coalesce(l.down_h, 0) as downtime_hours, coalesce(l.worked_h, 0) as hours_worked,
         coalesce(f.litres, 0) as fuel_litres, coalesce(f.fuel_cost, 0) as fuel_cost,
         coalesce(j.repair_cost, 0) + coalesce(s.service_cost, 0) as parts_repairs_cost, coalesce(l.hire_cost, 0) as hire_cost,
         case when l.planned_h > 0 then round((l.planned_h - l.down_h) / l.planned_h * 100, 1) end as availability_pct,
         case when l.planned_h - l.down_h > 0 then round(l.worked_h / (l.planned_h - l.down_h) * 100, 1) end as use_pct,
         case when l.worked_h > 0 then round((coalesce(f.fuel_cost, 0) + coalesce(j.repair_cost, 0) + coalesce(s.service_cost, 0) + coalesce(l.hire_cost, 0)) / l.worked_h, 2) end as cost_per_hour,
         case when l.worked_h > 0 then round(coalesce(f.litres, 0) / l.worked_h, 2) end as fuel_per_hour
  from keys k
  left join logs l using (equipment_id, month) left join fuel f using (equipment_id, month)
  left join jobs j using (equipment_id, month) left join svc s using (equipment_id, month);
alter view machine_month set (security_invoker = true);
grant select on machine_month to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Permissions, audit, dates
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['equipment_daily_log', 'prestart_checks', 'job_cards', 'service_records', 'equipment_documents',
                           'contractors', 'hire_invoices', 'fuel_deliveries', 'fuel_dips'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists m_read on %I', t);
    execute format('drop policy if exists m_insert on %I', t);
    execute format('drop policy if exists m_update on %I', t);
    execute format('drop policy if exists m_delete on %I', t);
    execute format('create policy m_read on %I for select using (has_role(%L, %L, %L))', t, 'Manager', 'Engineer', 'Finance');
    execute format('create policy m_delete on %I for delete using (has_role(%L))', t, 'Manager');
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
  -- Engineer owns fleet records; Finance owns hire invoices; fuel deliveries by Engineer or Finance
  foreach t in array array['equipment_daily_log', 'prestart_checks', 'job_cards', 'service_records', 'equipment_documents', 'contractors', 'fuel_dips'] loop
    execute format('create policy m_insert on %I for insert with check (has_role(%L, %L))', t, 'Manager', 'Engineer');
    execute format('create policy m_update on %I for update using (has_role(%L, %L)) with check (has_role(%L, %L))', t, 'Manager', 'Engineer', 'Manager', 'Engineer');
  end loop;
  create policy m_insert on hire_invoices for insert with check (has_role('Manager', 'Finance'));
  create policy m_update on hire_invoices for update using (has_role('Manager', 'Finance')) with check (has_role('Manager', 'Finance'));
  create policy m_insert on fuel_deliveries for insert with check (has_role('Manager', 'Engineer', 'Finance'));
  create policy m_update on fuel_deliveries for update using (has_role('Manager', 'Engineer', 'Finance')) with check (has_role('Manager', 'Engineer', 'Finance'));
  -- Finance may explain fuel gaps
  create policy m_update_fin on fuel_dips for update using (has_role('Finance')) with check (has_role('Finance'));
  foreach t in array array['equipment_daily_log', 'prestart_checks', 'service_records', 'fuel_deliveries', 'fuel_dips'] loop
    execute format('drop trigger if exists trg_no_future_date on %I', t);
    execute format('create trigger trg_no_future_date before insert or update of date on %I for each row execute function block_future_date()', t);
  end loop;
end $$;
-- fuel issues: Engineer and Manager (step 1); the Manager may also issue
drop policy if exists m_insert on fuel_log;
create policy m_insert on fuel_log for insert with check (has_role('Manager', 'Engineer'));
-- equipment: Manager and Engineer edit the register (step 1 had Engineer + Manager)
drop trigger if exists zz_audit on equipment;
create trigger zz_audit after insert or update or delete on equipment for each row execute function audit_row();

select 'step 5 ready' as result, (select count(*) from equipment) as machines,
       (select count(*) from equipment where status = 'Working') as working;
