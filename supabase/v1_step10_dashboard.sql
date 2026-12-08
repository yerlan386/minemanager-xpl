-- ============================================================================
-- Build instructions v1.0, step 10: dashboard by role, alerts, reports.
--   * alerts_now(): every red and amber alert the caller may see, with owner,
--     due date and a link to the screen. Gold alerts only for Manager, Finance
--     and Goldroom. Closing an alert needs a reason (close_alert).
--   * dashboard_cards(): the role's cards, computed on the server so the
--     numbers match the lists.
--   * daily_report(date): the daily report; the gold section only for
--     Manager, Finance and Goldroom.
--   * period_summary(from, to): weekly summary (and any date range).
-- Keeps all data. Safe to run again.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Closed alerts
-- ---------------------------------------------------------------------------
create table if not exists alert_closures (
  key        text primary key,
  reason     text not null check (length(trim(reason)) >= 3),
  closed_by  text default my_name(),
  closed_at  timestamptz not null default now()
);
alter table alert_closures enable row level security;
drop policy if exists m_read on alert_closures;
create policy m_read on alert_closures for select using (auth.uid() is not null);
-- writes only through close_alert()
drop trigger if exists zz_audit on alert_closures;
create trigger zz_audit after insert or update or delete on alert_closures for each row execute function audit_row();

-- minutes between two 'HH:MM' times, through midnight if needed
create or replace function minutes_between(p_from text, p_to text) returns numeric language sql immutable as $$
  select case when p_from is null or p_to is null or p_from = '' or p_to = '' then 0
    else mod((extract(epoch from (p_to::time - p_from::time)) / 60)::numeric + 1440, 1440) end
$$;

-- ---------------------------------------------------------------------------
-- 2. Alerts
-- ---------------------------------------------------------------------------
create or replace function alerts_all()
returns table (key text, level text, area text, message text, owner text, due date, link text)
language plpgsql stable security definer set search_path = public as $$
declare
  d date := current_date;
  ops boolean := has_role('Manager', 'Engineer', 'Finance');
  money boolean := has_role('Manager', 'Finance');
  people boolean := has_role('Manager', 'HR');
  safety boolean := has_role('Manager', 'HSE');
  shiftlog boolean := has_role('Manager', 'Engineer', 'HSE');
  c record;
begin
  if auth.uid() is null then return; end if;

  -- ---- RED --------------------------------------------------------------
  if gold_viewer() then
    -- gold grade variance over 25 percent, not reviewed
    return query select 'gold-variance-' || g.id, 'red', 'Gold Room',
      'Clean-up ' || to_char(g.date, 'DD Mon') || ': grade variance ' || round(g.variance_pct, 1) || '% (over 25%): Manager review needed',
      'Manager', g.date, '/goldroom'
      from goldroom_cleanups g where abs(coalesce(g.variance_pct, 0)) > 25 and g.reviewed_by is null;
    -- broken seal
    return query select 'gold-seal-' || i.id, 'red', 'Gold Room',
      'Seal problem on ' || i.kind || ' ' || coalesce(i.number, '') || ' (seal ' || coalesce(i.seal_no, '-') || '): held until the Manager clears it',
      'Manager', d, '/goldroom'
      from gold_items i where i.seal_hold;
  end if;

  if has_role('Manager', 'Engineer', 'Finance', 'Goldroom') then
    select * into c from cleanup_due_status();
    if c.is_due then
      return query select 'cleanup-due-' || coalesce(c.last_cleanup::text, 'none'), 'red', 'Gold Room',
        'Clean-up overdue: ' || round(c.plant_hours, 1) || ' plant hours since the last clean-up' || coalesce(' (' || to_char(c.last_cleanup, 'DD Mon') || ')', ''),
        'Goldroom', d, '/goldroom';
    end if;
  end if;

  if ops then
    -- machine down over 24 hours
    return query select 'machine-down-' || e.id || '-' || e.down_since::date, 'red', 'Fleet',
      e.id || ' (' || e.type || ') down for ' || floor(extract(epoch from now() - e.down_since) / 3600)::int || ' h' ||
        coalesce(', expected back ' || to_char(e.expected_back, 'DD Mon'), ''),
      'Engineer', coalesce(e.expected_back::date, d), '/operations/fleet'
      from equipment e where e.status in ('Down', 'In workshop') and e.down_since < now() - interval '24 hours';
    -- fuel gap
    return query select 'fuel-gap-' || f.id, 'red', 'Fuel',
      'Fuel gap of ' || round(abs(f.gap_l)) || ' L at the dip on ' || to_char(f.date, 'DD Mon') || ': explain it',
      'Engineer', f.date, '/operations/fleet'
      from fuel_dips f where f.over_limit and coalesce(trim(f.explanation), '') = '';
  end if;

  if shiftlog then
    -- plant stopped over 4 hours in a shift (last 7 days)
    return query select 'plant-stop-' || p.id, 'red', 'Shift',
      to_char(p.date, 'DD Mon') || ' ' || p.shift || ' shift: plant stopped ' ||
        round(sum(minutes_between(x->>'start_time', x->>'end_time')) / 60, 1) || ' h',
      'Engineer', p.date, '/shift'
      from production_logs p cross join lateral jsonb_array_elements(coalesce(p.downtime_entries, '[]'::jsonb)) x
      where p.date >= d - 7
      group by p.id, p.date, p.shift
      having sum(minutes_between(x->>'start_time', x->>'end_time')) > 240;
  end if;

  if money then
    return query select 'cash-limit-' || f.id || '-' || d, 'red', 'Field cash',
      f.holder || ': field cash used up (balance ' || round(f.balance, 2) || ')', 'Finance', d, '/finance'
      from cash_float_position f where f.active and f.balance <= 0;
    return query select 'cash-low-' || f.id || '-' || d, 'amber', 'Field cash',
      f.holder || ': field cash nearly spent (balance ' || round(f.balance, 2) || ' of ' || round(f.limit_amount, 2) || ')', 'Finance', d, '/finance'
      from cash_float_position f where f.active and f.balance > 0 and f.balance <= f.limit_amount * 0.1;
  end if;

  -- ---- AMBER (red at 7 days) -----------------------------------------------
  if has_role('Manager', 'Engineer', 'Finance', 'HSE') then
    return query select 'permit-' || p.id || '-' || p.expiry_date, case when p.expiry_date - d <= 7 then 'red' else 'amber' end, 'Licences',
      'Licence "' || p.name || '" ' || case when p.expiry_date < d then 'expired on ' else 'expires on ' end || to_char(p.expiry_date, 'DD Mon YYYY'),
      'Manager', p.expiry_date, '/compliance/regulatory'
      from permits p where coalesce(p.status, 'Active') = 'Active' and p.expiry_date is not null and p.expiry_date <= d + 30;
  end if;
  if ops then
    return query select 'contract-' || e.id || '-' || e.contract_end, case when e.contract_end - d <= 7 then 'red' else 'amber' end, 'Fleet',
      'Hire contract for ' || e.id || ' ends ' || to_char(e.contract_end, 'DD Mon YYYY') || coalesce(' (' || e.contractor || ')', ''),
      'Manager', e.contract_end, '/operations/fleet'
      from equipment e where e.contract_end is not null and e.contract_end between d - 7 and d + 30 and e.status <> 'Off site';
  end if;
  if has_role('Manager', 'HR', 'Engineer', 'HSE') then
    return query select 'training-' || t.id || '-' || t.expiry_date, case when t.expiry_date - d <= 7 then 'red' else 'amber' end, 'Training',
      t.employee_name || ': ' || t.kind || coalesce(' ' || t.machine_type, '') ||
        case when t.expiry_date < d then ' expired on ' else ' expires on ' end || to_char(t.expiry_date, 'DD Mon'),
      'HR', t.expiry_date, '/hr/training'
      from training_due t where t.expiry_date is not null and t.expiry_date <= d + 30
        and (t.kind <> 'Medical' or has_role('Manager', 'HR'));   -- medical only for Manager and HR
  end if;
  if has_role('Manager', 'Engineer', 'Finance') then
    return query select 'stock-' || s.id || '-' || d, 'amber', 'Stores',
      s.name || ': ' || s.current_stock || ' ' || s.unit || ' left (minimum ' || s.min_stock || ')', 'Engineer', d, '/operations/stores'
      from store_items s where s.active and s.min_stock is not null and s.current_stock <= s.min_stock;
    return query select 'service-' || v.equipment_id || '-' || coalesce(v.due_date::text, v.due_meter::text), 'amber', 'Fleet',
      v.equipment_id || ': service ' || lower(v.service_status) || coalesce(' (due ' || to_char(v.due_date, 'DD Mon') || ')', ''),
      'Engineer', coalesce(v.due_date, d), '/operations/fleet'
      from service_due v where v.service_status = 'Overdue' or (v.due_date is not null and v.due_date <= d + 14);
  end if;
  if shiftlog then
    return query select 'log-open-' || p.id, 'amber', 'Shift',
      to_char(p.date, 'DD Mon') || ' ' || p.shift || ' shift log is ' || lower(coalesce(p.status, 'Draft')) || ', not closed',
      'Engineer', p.date + 1, '/shift'
      from production_logs p where p.date < d and coalesce(p.status, 'Draft') <> 'Closed';
  end if;
  if safety then
    return query select 'incident-' || i.id || '-' || i.follow_up_date, 'amber', 'HSE',
      'Incident ' || to_char(i.date, 'DD Mon') || ' (' || i.type || '): follow-up was due ' || to_char(i.follow_up_date, 'DD Mon'),
      'HSE', i.follow_up_date, '/compliance'
      from incidents i where i.status <> 'Closed' and i.follow_up_date < d;
  end if;

  -- approvals waiting over 48 hours
  if money then
    return query select 'wait-pr-' || r.id, 'amber', 'Approvals',
      'Purchase request #' || r.number || ' (' || r.item || ', ' || round(r.total, 2) || ') waiting ' ||
        floor(extract(epoch from now() - r.created_at) / 3600)::int || ' h for approval',
      case when r.manager_approved_by is null then 'Manager' else 'Finance' end, r.created_at::date + 2, '/operations/purchasing'
      from purchase_requests r where r.status = 'Requested' and r.created_at < now() - interval '48 hours';
    return query select 'wait-hire-' || h.id, 'amber', 'Approvals',
      'Hire invoice ' || coalesce(h.invoice_no, '') || ' (' || h.equipment_id || ') waiting ' ||
        floor(extract(epoch from now() - h.created_at) / 3600)::int || ' h',
      case when h.manager_approved_by is null then 'Manager' else 'Finance' end, h.created_at::date + 2, '/operations/fleet'
      from hire_invoices h where h.status = 'Received' and h.created_at < now() - interval '48 hours';
  end if;
  if has_role('Manager', 'HR') then
    return query select 'wait-leave-' || l.id, 'amber', 'Approvals',
      'Leave request for ' || coalesce(e.name, l.employee_id) || ' from ' || to_char(l.start_date, 'DD Mon') || ' waiting for the Manager',
      'Manager', l.start_date, '/hr/leave'
      from leave_records l left join employees e on e.id = l.employee_id
      where l.status = 'Requested' and coalesce(l.created_at, now()) < now() - interval '48 hours';
  end if;
  if has_role('Manager', 'HR', 'Finance') then
    return query select 'wait-att-' || a.id, 'amber', 'Approvals',
      'Attendance correction for ' || coalesce(e.name, t.employee_id) || ' on ' || to_char(t.date, 'DD Mon') || ' waiting for Finance', 'Finance', a.created_at::date + 2, '/hr/attendance'
      from attendance_changes a join attendance t on t.id = a.attendance_id left join employees e on e.id = t.employee_id
      where a.status = 'Requested' and a.created_at < now() - interval '48 hours';
    return query select 'wait-pay-' || a.id, 'amber', 'Approvals',
      'Pay ' || lower(a.kind) || ' for ' || coalesce(e.name, a.employee_id) || ' waiting for Finance', 'Finance', a.created_at::date + 2, '/hr/pay-inputs'
      from pay_adjustments a left join employees e on e.id = a.employee_id
      where a.status = 'Requested' and a.created_at < now() - interval '48 hours';
  end if;
  if gold_viewer() then
    return query select 'wait-goldadj-' || a.id, 'amber', 'Gold Room',
      'Gold adjustment waiting for the Manager', 'Manager', a.created_at::date + 2, '/goldroom'
      from gold_adjustments a where a.status = 'Pending' and a.created_at < now() - interval '48 hours';
  end if;

  -- roster gaps in the next 7 days
  if people then
    return query select 'roster-' || g.date || '-' || g.shift || '-' || left(g.problem, 12), 'amber', 'Roster',
      to_char(g.date, 'Dy DD Mon') || ' ' || g.shift || ': ' || g.problem, 'HR', g.date, '/hr/roster'
      from roster_gaps(d, d + 7) g;
  end if;
end $$;

-- open alerts: everything above minus those closed with a reason
create or replace function alerts_now()
returns table (key text, level text, area text, message text, owner text, due date, link text)
language sql stable security definer set search_path = public as $$
  select a.* from alerts_all() a
  where not exists (select 1 from alert_closures c where c.key = a.key)
  order by case a.level when 'red' then 0 else 1 end, a.due nulls last, a.area
$$;

create or replace function close_alert(p_key text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Give the reason for closing this alert'; end if;
  if not exists (select 1 from alerts_all() a where a.key = p_key) then
    raise exception 'This alert is not open for you';
  end if;
  insert into alert_closures (key, reason) values (p_key, trim(p_reason)) on conflict (key) do nothing;
end $$;

revoke all on function alerts_all() from public, anon;
revoke all on function alerts_now() from public, anon;
revoke all on function close_alert(text, text) from public, anon;
grant execute on function alerts_now() to authenticated;
grant execute on function close_alert(text, text) to authenticated;
-- alerts_all is called by the two functions above (security definer); not callable directly
revoke execute on function alerts_all() from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Dashboard cards by role
-- ---------------------------------------------------------------------------
create or replace function card(p_label text, p_value text, p_sub text default null, p_level text default null, p_link text default null)
returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('label', p_label, 'value', p_value, 'sub', p_sub, 'level', p_level, 'link', p_link))
$$;

create or replace function washed_on(p_date date) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(washed_m3) from washing_entries where date = p_date), 0)
$$;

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
      into v_n, v_n2 from stripping_entries s;
    res := res || card('Stripping progress', round(v_n) || ' m³', case when v_n2 > 0 then round(100 * v_n / v_n2) || '% of ' || round(v_n2) || ' m³ planned' else 'No planned volume on the blocks yet' end, null, '/shift');
    select count(*), string_agg(id, ', ') into v_n, v_txt from equipment where status in ('Down', 'In workshop');
    res := res || card('Machines down', v_n::text, v_txt, case when v_n > 0 then 'red' end, '/operations/fleet');
    v_n := coalesce((select sum(fuel_added_l) from equipment_daily_log where date = d), 0) + coalesce((select sum(generator_fuel_l) from water_power_log where date = d), 0);
    res := res || card('Fuel used today', round(v_n) || ' L', 'tank ' || round(fuel_tank_balance(d)) || ' L', null, '/operations/fleet');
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
      into v_txt from mine_blocks b left join (select block_id, sum(volume_m3) v from stripping_entries group by block_id) s on s.block_id = b.id where b.active;
    res := res || card('Block progress (stripped)', coalesce(v_txt, 'No active blocks'), null, null, '/shift');
    v_n := coalesce((select sum(plant_hours) from washing_entries where date = d), 0);
    res := res || card('Plant hours today', round(v_n, 1) || ' h', null, null, '/shift');
    v_n := coalesce((select sum(downtime_hours) from equipment_daily_log where date = d), 0);
    res := res || card('Machine downtime today', round(v_n, 1) || ' h', null, case when v_n > 4 then 'amber' end, '/operations/fleet');
    select count(*) into v_n from service_due where service_status = 'Overdue' or due_date <= d + 14;
    res := res || card('Services due (14 days)', v_n::text, null, case when v_n > 0 then 'amber' end, '/operations/fleet');
    select count(*) into v_n from store_items where active and current_stock <= min_stock;
    res := res || card('Stock below minimum', v_n::text, null, case when v_n > 0 then 'amber' end, '/operations/stores');
    select count(*) into v_n from equipment_daily_log where fuel_jump and date >= d - 7;
    res := res || card('Fuel per hour warnings (7 days)', v_n::text, null, case when v_n > 0 then 'amber' end, '/operations/fleet');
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
    'stripped_m3', round(coalesce((select sum(volume_m3) from stripping_entries where date = d), 0), 1),
    'plant_hours', round(coalesce((select sum(plant_hours) from washing_entries where date = d), 0), 1),
    'main_stop', v_stop,
    'machines_down', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'type', type, 'since', down_since::date, 'back', expected_back::date) order by id)
                               from equipment where status in ('Down', 'In workshop')), '[]'::jsonb),
    'fuel_used_l', round(coalesce((select sum(fuel_added_l) from equipment_daily_log where date = d), 0)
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
              'stripped_m3', round(coalesce((select sum(volume_m3) from stripping_entries where date = g::date), 0), 1),
              'plant_hours', round(coalesce((select sum(plant_hours) from washing_entries where date = g::date), 0), 1)) order by g)
            from generate_series(p_from, p_to, interval '1 day') g), '[]'::jsonb),
    'downtime', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'hours', hours) order by hours desc) from (
              select coalesce(x->>'reason', 'other') reason, round(sum(minutes_between(x->>'start_time', x->>'end_time')) / 60, 1) hours
              from production_logs p cross join lateral jsonb_array_elements(coalesce(p.downtime_entries, '[]'::jsonb)) x
              where p.date between p_from and p_to group by 1) z), '[]'::jsonb),
    'machine_downtime_h', round(coalesce((select sum(downtime_hours) from equipment_daily_log where date between p_from and p_to), 0), 1),
    'fuel_used_l', round(coalesce((select sum(fuel_added_l) from equipment_daily_log where date between p_from and p_to), 0)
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

select 'step 10 ready' as result, (select count(*) from alerts_all()) as alerts_for_runner;
