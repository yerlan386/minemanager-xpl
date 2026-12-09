-- ============================================================================
-- Earthmoving section and Yellow Fleet section (Earl, 9 Dec 2026).
--
-- Run AFTER v1_step10_dashboard.sql, once, in Supabase -> SQL Editor.
--   * earthmoving_entries: one row per section per shift - section name,
--     hours worked, equipment used, stripping removed (m3), gravel removed (m3).
--     It replaces the truck-load stripping form (stripping_entries stays for
--     history; both feed the new stripping_all view so nothing is counted twice
--     unless both are filled in).
--   * Yellow fleet hour log works like the Njeni Equipment Tracker sheet:
--     day hours, night hours, shifts (tippers), downtime, work done / area.
--     Equipment cost for the day = day hours x day rate + night hours x night
--     rate + shifts x shift rate. Meters and operator become optional.
--   * Fuel issues keep a typed price per litre (Fuel Log sheet): fuel cost =
--     litres x price per litre; with no price typed the last delivery price is used.
--   * Dashboard and reports read stripping from earthmoving too, fuel from the
--     fuel log, and link to /fleet and /earthmoving.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Earthmoving
-- ---------------------------------------------------------------------------
create table if not exists earthmoving_entries (
  id            uuid primary key default gen_random_uuid(),
  date          date not null default current_date,
  shift         text not null default 'Day' check (shift in ('Day', 'Night')),
  section       text not null check (length(trim(section)) > 0),
  block_id      uuid references mine_blocks(id),
  equipment_ids text[] not null default '{}',
  hours_worked  numeric not null default 0 check (hours_worked between 0 and 24),
  stripping_m3  numeric not null default 0 check (stripping_m3 >= 0),
  gravel_m3     numeric not null default 0 check (gravel_m3 >= 0),
  notes         text,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);
create index if not exists earthmoving_entries_date on earthmoving_entries (date);

create or replace function earthmoving_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bad text;
begin
  new.section := trim(new.section);
  if new.date > current_date then raise exception 'Date cannot be in the future'; end if;
  if new.hours_worked = 0 and new.stripping_m3 = 0 and new.gravel_m3 = 0 then
    raise exception 'Enter the hours worked, stripping removed or gravel removed';
  end if;
  select string_agg(x, ', ') into v_bad from unnest(new.equipment_ids) x where not exists (select 1 from equipment e where e.id = x);
  if v_bad is not null then raise exception 'Unknown machine: %', v_bad; end if;
  return new;
end $$;
drop trigger if exists trg_earthmoving_guard on earthmoving_entries;
create trigger trg_earthmoving_guard before insert or update on earthmoving_entries for each row execute function earthmoving_guard();

alter table earthmoving_entries enable row level security;
drop policy if exists m_read on earthmoving_entries;
drop policy if exists m_insert on earthmoving_entries;
drop policy if exists m_update on earthmoving_entries;
drop policy if exists m_delete on earthmoving_entries;
create policy m_read on earthmoving_entries for select using (has_role('Manager', 'Engineer', 'Finance', 'HSE'));
create policy m_insert on earthmoving_entries for insert with check (has_role('Manager', 'Engineer'));
create policy m_update on earthmoving_entries for update using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));
create policy m_delete on earthmoving_entries for delete using (has_role('Manager'));
drop trigger if exists zz_audit on earthmoving_entries;
create trigger zz_audit after insert or update or delete on earthmoving_entries for each row execute function audit_row();
grant select, insert, update, delete on earthmoving_entries to authenticated;

-- all stripping, old truck-load entries and earthmoving entries
create or replace view stripping_all with (security_invoker = true) as
  select date, shift, block_id, volume_m3 from stripping_entries
  union all
  select date, shift, block_id, stripping_m3 from earthmoving_entries where stripping_m3 > 0;
grant select on stripping_all to authenticated;

create or replace view block_volumes with (security_invoker = true) as
  select b.id as block_id, b.name, b.planned_overburden_m3,
         coalesce((select sum(volume_m3) from stripping_all s where s.block_id = b.id), 0) as stripped_m3,
         coalesce((select sum(mined_m3) from washing_entries w where w.block_id = b.id), 0) as mined_m3,
         coalesce((select sum(washed_m3) from washing_entries w where w.block_id = b.id), 0) as washed_m3,
         coalesce((select sum(gravel_m3) from earthmoving_entries g where g.block_id = b.id), 0) as gravel_removed_m3
  from mine_blocks b;
grant select on block_volumes to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Yellow fleet hour log (Daily Log sheet)
-- ---------------------------------------------------------------------------
alter table equipment_daily_log add column if not exists shifts numeric;
alter table equipment_daily_log drop constraint if exists chk_shifts;
alter table equipment_daily_log add constraint chk_shifts check (shifts is null or (shifts >= 0 and shifts <= 3));
alter table equipment_daily_log alter column operator drop not null;
alter table equipment_daily_log drop constraint if exists equipment_daily_log_operator_check;
alter table equipment_daily_log add constraint equipment_daily_log_operator_check check (operator is null or length(trim(operator)) > 0);
alter table equipment_daily_log alter column start_meter drop not null;
alter table equipment_daily_log alter column end_meter drop not null;
alter table equipment_daily_log drop constraint if exists chk_meters_pair;
alter table equipment_daily_log add constraint chk_meters_pair check ((start_meter is null) = (end_meter is null));

create or replace function machine_log_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_last numeric; v_other numeric; v_eq equipment; v_avg numeric;
begin
  select * into v_eq from equipment where id = new.equipment_id;
  if tg_op = 'UPDATE' and new.fuel_added_l is distinct from old.fuel_added_l then
    raise exception 'Fuel on a saved log goes through Fuel issues; correct it there';
  end if;
  if new.start_meter is not null then
    -- hours from the hour-meter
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
  else
    -- hours typed (Daily Log sheet); tippers may log shifts only
    new.hours_worked := coalesce(new.hours_worked, 0);
    if new.hours_worked < 0 then raise exception 'Hours cannot be negative'; end if;
  end if;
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
  -- equipment cost for the day, as on the Daily Log sheet: hours x rate for the shift + shifts x shift rate (never typed)
  if v_eq.ownership = 'Hired' then
    new.hire_rate := case v_eq.paid_per
                       when 'Hour'  then case when new.shift = 'Night' then v_eq.night_rate else v_eq.day_rate end
                       when 'Shift' then v_eq.shift_rate
                       when 'Day'   then v_eq.day_rate
                       else null end;
    if v_eq.paid_per = 'Shift' and new.shifts is null then
      new.shifts := case when new.hours_worked > 0 then 1 else 0 end;
    end if;
    new.expected_cost := case v_eq.paid_per
                       when 'Hour'  then round(new.hours_worked * coalesce(new.hire_rate, 0) + coalesce(new.shifts, 0) * coalesce(v_eq.shift_rate, 0), 2)
                       when 'Shift' then round(coalesce(new.shifts, 0) * coalesce(v_eq.shift_rate, 0), 2)
                       when 'Day'   then case when new.shift = 'Day' then coalesce(new.hire_rate, 0) else 0 end
                       else null end;
  else
    new.hire_rate := null; new.expected_cost := null;
  end if;
  new.fuel_per_hour := case when coalesce(new.fuel_added_l, 0) > 0 and new.hours_worked > 0 then round(new.fuel_added_l / new.hours_worked, 2) end;
  select avg(fuel_per_hour) into v_avg from (
    select fuel_per_hour from equipment_daily_log where equipment_id = new.equipment_id and id <> new.id and fuel_per_hour is not null
     order by date desc, shift desc limit 10) x;
  new.fuel_jump := new.fuel_per_hour is not null and v_avg is not null and new.fuel_per_hour > v_avg * 1.3;
  return new;
end $$;

create or replace function machine_log_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.fuel_added_l, 0) > 0 then
    insert into fuel_log (equipment_id, date, litres, meter_reading, fuelled_by, notes, source_log_id)
    values (new.equipment_id, new.date, new.fuel_added_l, new.end_meter, new.operator, 'From daily machine log', new.id);
  end if;
  if new.end_meter is not null then
    update equipment set current_meter = greatest(coalesce(current_meter, 0), new.end_meter) where id = new.equipment_id;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Fuel log: typed price per litre, cost = litres x price (Fuel Log sheet)
-- ---------------------------------------------------------------------------
alter table fuel_log add column if not exists notes text;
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
  end if;
  if new.price_per_litre is null then
    select price_per_litre into v_price from fuel_deliveries where date <= new.date order by date desc, created_at desc limit 1;
    new.price_per_litre := v_price;
  end if;
  new.cost := case when new.price_per_litre is not null then round(new.litres * new.price_per_litre, 2) end;
  return new;
end $$;
drop trigger if exists trg_fuel_issue_guard on fuel_log;
create trigger trg_fuel_issue_guard before insert or update of litres, paid_by, price_per_litre on fuel_log for each row execute function fuel_issue_guard();

-- ---------------------------------------------------------------------------
-- 4. Dashboard and reports: stripping from stripping_all, fuel from the fuel log, new links
-- ---------------------------------------------------------------------------
create or replace function dashboard_cards()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d date := current_date; m date := date_trunc('month', current_date)::date;
  r text := get_my_role(); res jsonb := '[]'::jsonb;
  v_target numeric; v_n numeric; v_n2 numeric; v_txt text; c record; h record;
begin
  if auth.uid() is null then return res; end if;
  select value into v_target from site_settings where key = 'daily_washing_target_m3';

  if r = 'Manager' then
    v_n := washed_on(d);
    res := res || card('Gravel washed today', round(v_n) || ' m³',
      case when v_target is null then 'No daily target set (Shift → Volumes → Settings)' else 'target ' || round(v_target) || ' m³ (' || round(100 * v_n / nullif(v_target, 0)) || '%)' end,
      case when v_target is not null and v_n < v_target * 0.8 then 'amber' end, '/shift');
    select coalesce(sum(s.volume_m3), 0), coalesce((select sum(planned_overburden_m3) from mine_blocks where active), 0)
      into v_n, v_n2 from stripping_all s;
    res := res || card('Stripping progress', round(v_n) || ' m³', case when v_n2 > 0 then round(100 * v_n / v_n2) || '% of ' || round(v_n2) || ' m³ planned' else 'No planned volume on the blocks yet' end, null, '/earthmoving');
    select count(*), string_agg(id, ', ') into v_n, v_txt from equipment where status in ('Down', 'In workshop');
    res := res || card('Machines down', v_n::text, v_txt, case when v_n > 0 then 'red' end, '/fleet');
    v_n := coalesce((select sum(litres) from fuel_log where date = d), 0) + coalesce((select sum(generator_fuel_l) from water_power_log where date = d), 0);
    res := res || card('Fuel used today', round(v_n) || ' L', 'tank ' || round(fuel_tank_balance(d)) || ' L', null, '/fleet');
    v_n := coalesce((select sum(amount) from cash_expenses where date >= m), 0);
    res := res || card('Field cash spent this month', '$' || to_char(v_n, 'FM999,999,990.00'), null, null, '/finance');
    select count(*) filter (where level = 'red'), count(*) into v_n, v_n2 from alerts_now();
    res := res || card('Red alerts', v_n::text, v_n2 || ' open alerts in all', case when v_n > 0 then 'red' end, '#alerts');
    v_n := (select count(*) from purchase_requests where status = 'Requested' and manager_approved_by is null)
         + (select count(*) from hire_invoices where status = 'Received' and manager_approved_by is null)
         + (select count(*) from leave_records where status = 'Requested')
         + (select count(*) from gold_adjustments where status = 'Pending');
    res := res || card('Decisions waiting for you', v_n::text, 'purchases, hire invoices, leave, gold adjustments', case when v_n > 0 then 'amber' end, '#alerts');
  end if;

  if r = 'Engineer' then
    select string_agg(b.name || ' ' || coalesce(round(100 * s.v / nullif(b.planned_overburden_m3, 0)) || '%', round(coalesce(s.v, 0)) || ' m³'), ', ' order by b.name)
      into v_txt from mine_blocks b left join (select block_id, sum(volume_m3) v from stripping_all group by block_id) s on s.block_id = b.id where b.active;
    res := res || card('Block progress (stripped)', coalesce(v_txt, 'No active blocks'), null, null, '/earthmoving');
    v_n := coalesce((select sum(plant_hours) from washing_entries where date = d), 0);
    res := res || card('Plant hours today', round(v_n, 1) || ' h', null, null, '/shift');
    v_n := coalesce((select sum(downtime_hours) from equipment_daily_log where date = d), 0);
    res := res || card('Machine downtime today', round(v_n, 1) || ' h', null, case when v_n > 4 then 'amber' end, '/fleet');
    select count(*) into v_n from service_due where service_status = 'Overdue' or due_date <= d + 14;
    res := res || card('Services due (14 days)', v_n::text, null, case when v_n > 0 then 'amber' end, '/fleet');
    select count(*) into v_n from store_items where active and current_stock <= min_stock;
    res := res || card('Stock below minimum', v_n::text, null, case when v_n > 0 then 'amber' end, '/operations/stores');
    select count(*) into v_n from equipment_daily_log where fuel_jump and date >= d - 7;
    res := res || card('Fuel per hour warnings (7 days)', v_n::text, null, case when v_n > 0 then 'amber' end, '/fleet');
  end if;

  if r = 'HR' then
    select * into h from site_headcount(d);
    res := res || card('Crew on site', h.present::text, h.rostered || ' rostered, ' || h.not_marked || ' not marked', case when h.not_marked > 0 then 'amber' end, '/hr/attendance');
    res := res || card('In camp', h.in_camp::text, null, null, '/hr/camp');
    res := res || card('Absent today', h.absent::text, null, case when h.absent > 0 then 'amber' end, '/hr/attendance');
    select count(*) into v_n from training_due where expiry_date <= d + 30;
    res := res || card('Documents expiring (30 days)', v_n::text, 'training, licences, medicals', case when v_n > 0 then 'amber' end, '/hr/training');
    select count(*) into v_n from roster_gaps(d, d + 7);
    res := res || card('Roster gaps (7 days)', v_n::text, null, case when v_n > 0 then 'amber' end, '/hr/roster');
  end if;

  -- Finance cards are drawn by the Finance screen components (budget, cash, invoices, orders, cost per gram)

  if r = 'Goldroom' then
    select * into c from cleanup_due_status();
    res := res || card('Clean-up due', case when c.is_due then 'Yes' else 'Not yet' end,
      round(c.plant_hours, 1) || ' plant hours' || coalesce(' of ' || round(c.due_hours) || ' h', '') || ' since the last clean-up', case when c.is_due then 'red' end, '/goldroom');
    res := res || card('Last clean-up', coalesce(to_char(c.last_cleanup, 'DD Mon YYYY'), 'None yet'), null, null, '/goldroom');
    select count(*), coalesce(sum(weight_g), 0) into v_n, v_n2 from gold_items where status = 'In safe';
    res := res || card('Safe contents', round(v_n2, 2) || ' g', v_n || ' sealed item(s)', null, '/goldroom');
    select count(*) into v_n from gold_items where status = 'In transit';
    res := res || card('Open custody movements', v_n::text, 'in transit', case when v_n > 0 then 'amber' end, '/goldroom');
    select count(*) into v_n from goldroom_cleanups where abs(coalesce(variance_pct, 0)) > 25 and reviewed_by is null;
    res := res || card('Variance alerts', v_n::text, 'over 25%, not reviewed', case when v_n > 0 then 'red' end, '/goldroom');
  end if;

  if r = 'HSE' then
    select count(*) into v_n from incidents where status <> 'Closed';
    res := res || card('Open incidents', v_n::text, null, case when v_n > 0 then 'amber' end, '/compliance');
    select count(*) into v_n from incidents where status <> 'Closed' and follow_up_date < d;
    res := res || card('Overdue safety actions', v_n::text, null, case when v_n > 0 then 'red' end, '/compliance');
    res := res || card('Inspections due', '—', 'Inspections come with the HSE module (not built yet)', null, null);
    select (select count(*) from permits where coalesce(status, 'Active') = 'Active' and expiry_date <= d + 30)
         + (select count(*) from training_due where kind = 'Machine licence' and expiry_date <= d + 30) into v_n;
    res := res || card('Licences expiring (30 days)', v_n::text, 'site licences and machine licences', case when v_n > 0 then 'amber' end, '/compliance/regulatory');
  end if;
  return res;
end $$;
revoke all on function dashboard_cards() from public, anon;
grant execute on function dashboard_cards() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Daily report (yesterday by default) and period summary
-- ---------------------------------------------------------------------------
create or replace function daily_report(p_date date default current_date - 1)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d date := coalesce(p_date, current_date - 1); rep jsonb; v_target numeric; h record; v_stop jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select value into v_target from site_settings where key = 'daily_washing_target_m3';
  select * into h from site_headcount(d);
  select jsonb_build_object('reason', x->>'reason', 'hours', round(sum(minutes_between(x->>'start_time', x->>'end_time')) / 60, 1))
    into v_stop
    from production_logs p cross join lateral jsonb_array_elements(coalesce(p.downtime_entries, '[]'::jsonb)) x
    where p.date = d group by x->>'reason' order by sum(minutes_between(x->>'start_time', x->>'end_time')) desc limit 1;

  rep := jsonb_build_object(
    'date', d,
    'restricted', gold_viewer(),
    'logs', jsonb_build_object(
      'total', (select count(*) from production_logs where date = d),
      'closed', (select count(*) from production_logs where date = d and status = 'Closed')),
    'washed_m3', round(washed_on(d), 1),
    'target_m3', v_target,
    'stripped_m3', round(coalesce((select sum(volume_m3) from stripping_all where date = d), 0), 1),
    'plant_hours', round(coalesce((select sum(plant_hours) from washing_entries where date = d), 0), 1),
    'main_stop', v_stop,
    'machines_down', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'type', type, 'since', down_since::date, 'back', expected_back::date) order by id)
                               from equipment where status in ('Down', 'In workshop')), '[]'::jsonb),
    'fuel_used_l', round(coalesce((select sum(litres) from fuel_log where date = d), 0)
                       + coalesce((select sum(generator_fuel_l) from water_power_log where date = d), 0)),
    'tank_l', round(fuel_tank_balance(d)),
    'crew_on_site', h.present, 'crew_rostered', h.rostered, 'in_camp', h.in_camp,
    'safety', coalesce((select jsonb_agg(jsonb_build_object('type', type, 'severity', severity, 'location', location, 'status', status, 'description', left(description, 160)))
                        from incidents where date = d), '[]'::jsonb),
    'safety_overdue', (select count(*) from incidents where status <> 'Closed' and follow_up_date < current_date),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('level', level, 'area', area, 'message', message, 'owner', owner, 'due', due)) from alerts_now()), '[]'::jsonb)
  );
  if has_role('Manager', 'Finance') then
    rep := rep || jsonb_build_object(
      'cash_spent', coalesce((select sum(amount) from cash_expenses where date = d), 0),
      'cash_balance', coalesce((select sum(balance) from cash_float_position where active), 0));
  end if;
  if gold_viewer() then
    rep := rep || jsonb_build_object('gold', jsonb_build_object(
      'cleanups', coalesce((select jsonb_agg(jsonb_build_object('status', status, 'cleaned_g', cleaned_gold_g, 'expected_g', expected_gold_g, 'variance_pct', variance_pct))
                            from goldroom_cleanups where date = d), '[]'::jsonb),
      'safe_g', coalesce((select sum(weight_g) from gold_items where status = 'In safe'), 0),
      'in_transit_g', coalesce((select sum(weight_g) from gold_items where status in ('In transit', 'With buyer')), 0)));
  end if;
  return rep;
end $$;
revoke all on function daily_report(date) from public, anon;
grant execute on function daily_report(date) to authenticated;

create or replace function period_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rep jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_to < p_from then raise exception 'The end date must be on or after the start date'; end if;
  rep := jsonb_build_object(
    'from', p_from, 'to', p_to,
    'days', coalesce((select jsonb_agg(jsonb_build_object('date', g::date, 'washed_m3', round(washed_on(g::date), 1),
              'stripped_m3', round(coalesce((select sum(volume_m3) from stripping_all where date = g::date), 0), 1),
              'plant_hours', round(coalesce((select sum(plant_hours) from washing_entries where date = g::date), 0), 1)) order by g)
            from generate_series(p_from, p_to, interval '1 day') g), '[]'::jsonb),
    'downtime', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'hours', hours) order by hours desc) from (
              select coalesce(x->>'reason', 'other') reason, round(sum(minutes_between(x->>'start_time', x->>'end_time')) / 60, 1) hours
              from production_logs p cross join lateral jsonb_array_elements(coalesce(p.downtime_entries, '[]'::jsonb)) x
              where p.date between p_from and p_to group by 1) z), '[]'::jsonb),
    'machine_downtime_h', round(coalesce((select sum(downtime_hours) from equipment_daily_log where date between p_from and p_to), 0), 1),
    'fuel_used_l', round(coalesce((select sum(litres) from fuel_log where date between p_from and p_to), 0)
                       + coalesce((select sum(generator_fuel_l) from water_power_log where date between p_from and p_to), 0)),
    'incidents', (select count(*) from incidents where date between p_from and p_to),
    'unclosed_logs', (select count(*) from production_logs where date between p_from and p_to and coalesce(status, 'Draft') <> 'Closed'));
  if has_role('Manager', 'Finance') then
    rep := rep || jsonb_build_object('costs', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'amount', amount) order by amount desc)
              from (select category, round(sum(amount), 2) amount from cost_entries where date between p_from and p_to group by category) z), '[]'::jsonb));
  end if;
  if gold_viewer() then
    rep := rep || jsonb_build_object('gold_cleaned_g', coalesce((select sum(cleaned_gold_g) from goldroom_cleanups where date between p_from and p_to), 0));
  end if;
  return rep;
end $$;
revoke all on function period_summary(date, date) from public, anon;
grant execute on function period_summary(date, date) to authenticated;

select 'earthmoving and yellow fleet ready' as result;
