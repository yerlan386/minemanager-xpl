-- ============================================================================
-- Build instructions v1.0, step 4: daily operations, stripping, mining and
-- washing, handover.
--
-- Run AFTER v1_step3_goldroom.sql, once, in Supabase -> SQL Editor. Keeps data.
--   * Shift log (production_logs): Draft -> Submitted (Manager) -> Checked
--     (Engineer checks volumes) -> Closed (Manager). Closed logs are locked.
--   * Stripping and washing entries with volumes calculated from loads x
--     load size; load size comes from the machine register (Engineer).
--   * Water and power log (Engineer).
--   * Handover: two different people, both sign, locked after both sign.
--     Actions carry into the next shift until marked done with a comment.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Settings: daily washing target (mine plan) and truck load sizes
-- ---------------------------------------------------------------------------
create table if not exists site_settings (
  key         text primary key,
  value       numeric,
  text_value  text,
  updated_by  text default my_name(),
  updated_at  timestamptz not null default now()
);
alter table site_settings enable row level security;
drop policy if exists m_read on site_settings;
drop policy if exists m_write on site_settings;
create policy m_read on site_settings for select using (get_my_role() is not null);
create policy m_write on site_settings for all using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));
insert into site_settings (key, value) values ('daily_washing_target_m3', null), ('shift_hours', 12),
  ('cleanup_due_hours', null), ('cleanup_due_m3', null) on conflict do nothing;
alter table site_settings drop constraint if exists chk_value;
alter table site_settings add constraint chk_value check (value is null or (value >= 0 and (key <> 'shift_hours' or value between 1 and 24)));

alter table equipment add column if not exists load_size_m3 numeric;
alter table equipment drop constraint if exists chk_load_size;
alter table equipment add constraint chk_load_size check (load_size_m3 is null or load_size_m3 > 0);
alter table mine_blocks add column if not exists plan_approved boolean not null default false;

-- ---------------------------------------------------------------------------
-- 2. Shift log
-- ---------------------------------------------------------------------------
alter table production_logs add column if not exists status text not null default 'Draft';
update production_logs set status = 'Submitted' where submitted and status = 'Draft';
alter table production_logs drop constraint if exists chk_status;
alter table production_logs add constraint chk_status check (status in ('Draft', 'Submitted', 'Checked', 'Closed'));
alter table production_logs add column if not exists manager_on_shift text;
alter table production_logs add column if not exists weather text;
alter table production_logs add column if not exists weather_comment text;
alter table production_logs add column if not exists work_area_block_ids uuid[] not null default '{}';
alter table production_logs add column if not exists crew_on_site integer;
alter table production_logs add column if not exists crew_calculated integer;
alter table production_logs add column if not exists crew_correction_reason text;
alter table production_logs add column if not exists activities text;
alter table production_logs add column if not exists problems jsonb not null default '[]'::jsonb;  -- [{category, text, major}]
alter table production_logs add column if not exists photos jsonb not null default '[]'::jsonb;
alter table production_logs add column if not exists below_target_reason text;
alter table production_logs add column if not exists checked_by text;
alter table production_logs add column if not exists checked_at timestamptz;
alter table production_logs add column if not exists check_note text;
alter table production_logs add column if not exists closed_by text;
alter table production_logs add column if not exists closed_at timestamptz;
alter table production_logs drop constraint if exists chk_crew;
alter table production_logs add constraint chk_crew check (crew_on_site is null or crew_on_site >= 0);

-- crew on site from attendance (people present on that date and shift)
create or replace function crew_from_attendance(p_date date, p_shift text)
returns integer language sql stable security definer set search_path = public as $$
  select count(distinct employee_id)::int from attendance
   where date = p_date and (shift is null or shift = p_shift) and status in ('Present', 'Late', 'Half Day')
$$;
grant execute on function crew_from_attendance(date, text) to authenticated;

create or replace function shift_log_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_role text := get_my_role(); v_target numeric; v_washed numeric;
begin
  if tg_op = 'UPDATE' and old.status = 'Closed' then
    raise exception 'A closed shift log cannot be changed';
  end if;
  if tg_op = 'INSERT' and new.status not in ('Draft', 'Submitted') then
    raise exception 'A new shift log starts as Draft';
  end if;
  new.submitted := new.status <> 'Draft';
  new.crew_calculated := crew_from_attendance(new.date, new.shift);
  if new.crew_on_site is distinct from new.crew_calculated and new.crew_on_site is not null
     and coalesce(trim(new.crew_correction_reason), '') = '' and new.status <> 'Draft' then
    raise exception 'Crew on site differs from attendance (%): give a correction reason', new.crew_calculated;
  end if;
  for e in select * from jsonb_array_elements(coalesce(new.problems, '[]'::jsonb)) loop
    if coalesce(e->>'category', '') not in ('breakdown', 'water', 'fuel', 'rain', 'waiting', 'safety', 'other') then
      raise exception 'Each problem needs a category';
    end if;
  end loop;
  if new.status <> 'Draft' then
    if coalesce(trim(new.manager_on_shift), '') = '' then raise exception 'Manager on shift is required'; end if;
    if exists (select 1 from jsonb_array_elements(coalesce(new.problems, '[]'::jsonb)) p
               where p->>'category' = 'safety' or (p->>'category' = 'breakdown' and coalesce((p->>'major')::boolean, false)))
       and jsonb_array_length(coalesce(new.photos, '[]'::jsonb)) = 0 then
      raise exception 'A photo is required when a safety problem or major breakdown is reported';
    end if;
  end if;
  -- status steps and who takes them
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'Submitted' and old.status <> 'Draft' then raise exception 'Only a draft can be submitted'; end if;
    if new.status = 'Checked' then
      if old.status <> 'Submitted' then raise exception 'Only a submitted log can be checked'; end if;
      if v_role not in ('Engineer', 'Manager') then raise exception 'The Engineer checks volumes'; end if;
      new.checked_by := my_name(); new.checked_at := now();
    end if;
    if new.status = 'Closed' then
      if old.status <> 'Checked' then raise exception 'The Engineer must check volumes before the Manager closes the log'; end if;
      if v_role <> 'Manager' then raise exception 'Only the Manager closes a shift log'; end if;
      select value into v_target from site_settings where key = 'daily_washing_target_m3';
      v_washed := shift_washed_m3(new.date, new.shift);
      if v_target is not null and v_washed < v_target / 2
         and coalesce(trim(new.below_target_reason), '') = '' and jsonb_array_length(coalesce(new.downtime_entries, '[]')) = 0 then
        raise exception 'Washing (% m3) is below the shift target (% m3): add downtime or a reason before closing', round(v_washed, 1), round(v_target / 2, 1);
      end if;
      new.closed_by := my_name(); new.closed_at := now();
    end if;
    if new.status = 'Draft' then raise exception 'A submitted log cannot go back to draft'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_shift_log_guard on production_logs;
create trigger trg_shift_log_guard before insert or update on production_logs
  for each row execute function shift_log_guard();

-- check_production_log (step 1) reads new.submitted, which the guard now sets; make sure the guard runs first
drop trigger if exists trg_check_production_log on production_logs;
create trigger trg_zcheck_production_log before insert or update on production_logs
  for each row execute function check_production_log();

-- Engineer may check (update) a submitted log; Manager full access
drop policy if exists m_update on production_logs;
create policy m_update on production_logs for update using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));

-- ---------------------------------------------------------------------------
-- 3. Stripping entries
-- ---------------------------------------------------------------------------
create table if not exists stripping_entries (
  id            uuid primary key default gen_random_uuid(),
  date          date not null default current_date,
  shift         text not null default 'Day' check (shift in ('Day', 'Night')),
  block_id      uuid not null references mine_blocks(id),
  area          text not null check (length(trim(area)) > 0),
  machine_ids   text[] not null default '{}',
  truck_id      text references equipment(id),
  truck_loads   integer not null check (truck_loads >= 0),
  load_size_m3  numeric,                 -- copied from the truck, not typed
  volume_m3     numeric,                 -- calculated
  dump_place    text not null check (length(trim(dump_place)) > 0),
  topsoil       boolean not null default false,
  photos        jsonb not null default '{}'::jsonb,   -- {before:[..], after:[..]}
  notes         text,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. Mining and washing entries
-- ---------------------------------------------------------------------------
create table if not exists washing_entries (
  id                  uuid primary key default gen_random_uuid(),
  date                date not null default current_date,
  shift               text not null default 'Day' check (shift in ('Day', 'Night')),
  block_id            uuid not null references mine_blocks(id),
  truck_id            text references equipment(id),
  mined_loads         integer not null default 0 check (mined_loads >= 0),
  washed_loads        integer not null default 0 check (washed_loads >= 0),
  load_size_m3        numeric,             -- copied from the truck
  mined_m3            numeric,             -- calculated
  washed_m3           numeric,             -- calculated
  plant_start         time,
  plant_stop          time,
  plant_hours         numeric,             -- calculated
  feed_rate_m3h       numeric check (feed_rate_m3h is null or feed_rate_m3h >= 0),
  water_used_m3       numeric check (water_used_m3 is null or water_used_m3 >= 0),
  mat_change          boolean not null default false,
  tailings_area       text,
  stockpile_comment   text,                -- Manager comment when the stockpile goes negative
  stockpile_checked_by text,               -- Engineer check
  created_by          text default my_name(),
  created_at          timestamptz not null default now()
);

create or replace function volume_entry_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_size numeric; v_hours numeric; v_day numeric; v_stock numeric;
begin
  if not has_role('Manager', 'Engineer') then raise exception 'Only the Manager or Engineer records volumes'; end if;
  if tg_table_name = 'stripping_entries' then
    if new.truck_loads < 0 then raise exception 'Truck loads cannot be negative'; end if;
  elsif new.mined_loads < 0 or new.washed_loads < 0 then
    raise exception 'Loads cannot be negative';
  end if;
  if new.truck_id is not null then
    select load_size_m3 into v_size from equipment where id = new.truck_id;
    if v_size is null then raise exception 'The Engineer has not set a load size for this truck'; end if;
    new.load_size_m3 := v_size;
  elsif new.load_size_m3 is null then
    raise exception 'Pick the truck so the load size can be used';
  end if;
  if tg_table_name = 'stripping_entries' then
    new.volume_m3 := round(new.truck_loads * new.load_size_m3, 2);
  else
    new.mined_m3  := round(new.mined_loads * new.load_size_m3, 2);
    new.washed_m3 := round(new.washed_loads * new.load_size_m3, 2);
    if new.plant_start is not null and new.plant_stop is not null then
      v_hours := extract(epoch from (new.plant_stop - new.plant_start)) / 3600.0;
      if v_hours < 0 then v_hours := v_hours + 24; end if;   -- night shift past midnight
      new.plant_hours := round(v_hours, 2);
      if v_hours > coalesce((select value from site_settings where key = 'shift_hours'), 12) then
        raise exception 'Plant run hours (%) cannot be more than the shift', round(v_hours, 1);
      end if;
      select coalesce(sum(plant_hours), 0) into v_day from washing_entries where date = new.date and id <> new.id;
      if v_day + v_hours > 24 then raise exception 'Plant run hours cannot be more than 24 in one day'; end if;
    end if;
    -- gravel stockpile for the block, carried forward
    select coalesce(sum(mined_m3 - washed_m3), 0) into v_stock from washing_entries where block_id = new.block_id and id <> new.id;
    v_stock := v_stock + new.mined_m3 - new.washed_m3;
    if v_stock < 0 and coalesce(trim(new.stockpile_comment), '') = '' then
      raise exception 'Stockpile for this block would be negative (% m3): a Manager comment is needed', round(v_stock, 1);
    end if;
    if v_stock < 0 and get_my_role() <> 'Manager' and tg_op = 'INSERT' then
      raise exception 'Stockpile for this block would be negative: only the Manager can record it, with a comment';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_calc on stripping_entries;
create trigger trg_calc before insert or update on stripping_entries for each row execute function volume_entry_calc();
drop trigger if exists trg_calc on washing_entries;
create trigger trg_calc before insert or update on washing_entries for each row execute function volume_entry_calc();

-- washed volume for a date and shift (from washing entries)
create or replace function shift_washed_m3(p_date date, p_shift text)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(washed_m3), 0) from washing_entries where date = p_date and shift = p_shift
$$;

-- Engineer confirms a negative stockpile
create or replace function check_stockpile(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Engineer', 'Manager') then raise exception 'Only the Engineer checks the stockpile'; end if;
  update washing_entries set stockpile_checked_by = my_name() where id = p_id;
end $$;
grant execute on function check_stockpile(uuid) to authenticated;

-- Volumes by block (stripped, mined, washed, stockpile) for reports
create or replace view block_volumes with (security_invoker = true) as
  select b.id as block_id, b.name, b.planned_overburden_m3,
         coalesce((select sum(volume_m3) from stripping_entries s where s.block_id = b.id), 0) as stripped_m3,
         coalesce((select sum(mined_m3) from washing_entries w where w.block_id = b.id), 0) as mined_m3,
         coalesce((select sum(washed_m3) from washing_entries w where w.block_id = b.id), 0) as washed_m3
  from mine_blocks b;
grant select on block_volumes to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Water and power (Engineer)
-- ---------------------------------------------------------------------------
create table if not exists water_power_log (
  id                uuid primary key default gen_random_uuid(),
  date              date not null default current_date,
  shift             text not null default 'Day' check (shift in ('Day', 'Night')),
  pump_hours        numeric check (pump_hours is null or pump_hours between 0 and 24),
  water_level       text,
  generator_id      text references equipment(id),
  generator_hours   numeric check (generator_hours is null or generator_hours between 0 and 24),
  generator_fuel_l  numeric check (generator_fuel_l is null or generator_fuel_l >= 0),
  outage_minutes    integer check (outage_minutes is null or outage_minutes between 0 and 1440),
  notes             text,
  fuel_log_id       uuid,
  created_by        text default my_name(),
  created_at        timestamptz not null default now()
);
-- generator fuel also appears in fuel issues
create or replace function water_power_fuel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.generator_fuel_l, 0) > 0 and new.fuel_log_id is null then
    if new.generator_id is null then raise exception 'Pick the generator so its fuel goes into fuel issues'; end if;
    new.fuel_log_id := gen_random_uuid();
    insert into fuel_log (id, equipment_id, date, litres, notes, fuelled_by)
    values (new.fuel_log_id, new.generator_id, new.date, new.generator_fuel_l, 'Generator fuel from water and power log', my_name());
  end if;
  return new;
end $$;
drop trigger if exists trg_fuel on water_power_log;
create trigger trg_fuel before insert on water_power_log for each row execute function water_power_fuel();

-- ---------------------------------------------------------------------------
-- 6. Handover: both sign, locked after both signatures; actions carry forward
-- ---------------------------------------------------------------------------
alter table shift_handovers add column if not exists plant_status text;
alter table shift_handovers add column if not exists machines_down text;
alter table shift_handovers add column if not exists cleanup_due boolean not null default false;
alter table shift_handovers add column if not exists signatures jsonb not null default '{}'::jsonb;
alter table shift_handovers add column if not exists locked boolean not null default false;

create or replace function handover_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.locked then raise exception 'This handover is signed by both people and locked'; end if;
  if new.signatures ? 'outgoing' and new.signatures ? 'incoming' then
    if new.outgoing_supervisor_id is null or new.incoming_supervisor_id is null then
      raise exception 'Pick both the outgoing and incoming person before signing';
    end if;
    new.locked := true; new.submitted := true;
    new.submitted_at := coalesce(new.submitted_at, now());
  elsif new.submitted then
    raise exception 'Both people must sign before the handover is submitted';
  end if;
  return new;
end $$;
drop trigger if exists trg_handover_guard on shift_handovers;
create trigger trg_handover_guard before insert or update on shift_handovers for each row execute function handover_guard();

create table if not exists handover_actions (
  id            uuid primary key default gen_random_uuid(),
  handover_id   uuid not null references shift_handovers(id),
  action        text not null check (length(trim(action)) > 0),
  status        text not null default 'Open' check (status in ('Open', 'Done')),
  done_comment  text,
  done_by       text,
  done_at       timestamptz,
  created_at    timestamptz not null default now(),
  constraint chk_done_comment check (status = 'Open' or length(trim(coalesce(done_comment, ''))) > 0)
);
create or replace function handover_action_done(p_id uuid, p_comment text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Manager', 'Engineer', 'HSE') then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_comment), '') = '' then raise exception 'Write how the action was done'; end if;
  update handover_actions set status = 'Done', done_comment = trim(p_comment), done_by = my_name(), done_at = now()
   where id = p_id and status = 'Open';
  if not found then raise exception 'Open action not found'; end if;
end $$;
grant execute on function handover_action_done(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Permissions, audit, future dates
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['stripping_entries', 'washing_entries', 'water_power_log', 'handover_actions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists m_read on %I', t);
    execute format('drop policy if exists m_insert on %I', t);
    execute format('drop policy if exists m_update on %I', t);
    execute format('drop policy if exists m_delete on %I', t);
    execute format('create policy m_read on %I for select using (has_role(%L, %L, %L))', t, 'Manager', 'Engineer', 'HSE');
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
  -- daily volumes: Manager enters, Engineer checks (and may enter)
  foreach t in array array['stripping_entries', 'washing_entries'] loop
    execute format('create policy m_insert on %I for insert with check (has_role(%L, %L))', t, 'Manager', 'Engineer');
    execute format('create policy m_update on %I for update using (has_role(%L, %L)) with check (has_role(%L, %L))', t, 'Manager', 'Engineer', 'Manager', 'Engineer');
    execute format('create policy m_delete on %I for delete using (has_role(%L))', t, 'Manager');
    execute format('drop trigger if exists trg_no_future_date on %I', t);
    execute format('create trigger trg_no_future_date before insert or update of date on %I for each row execute function block_future_date()', t);
  end loop;
  -- water and power: Engineer owns it
  create policy m_insert on water_power_log for insert with check (has_role('Manager', 'Engineer'));
  create policy m_update on water_power_log for update using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));
  drop trigger if exists trg_no_future_date on water_power_log;
  create trigger trg_no_future_date before insert or update of date on water_power_log for each row execute function block_future_date();
  -- handover actions: written with the handover (Manager), closed through handover_action_done
  create policy m_insert on handover_actions for insert with check (has_role('Manager'));
end $$;
-- Finance sees volumes for hire and cost checks (no gold here)
drop policy if exists m_read_fin on washing_entries;
create policy m_read_fin on washing_entries for select using (has_role('Finance'));
drop policy if exists m_read_fin on stripping_entries;
create policy m_read_fin on stripping_entries for select using (has_role('Finance'));

-- ---------------------------------------------------------------------------
-- 8. Gold volume now comes from washing entries (plus any washed volume typed
--    on a shift log before this step)
-- ---------------------------------------------------------------------------
create or replace function gold_volume_washed(p_block uuid, p_from date, p_to date)
returns numeric language plpgsql stable security definer set search_path = public as $$
begin
  if not gold_viewer() then raise exception 'Gold figures are for Manager, Finance and Goldroom only'; end if;
  return coalesce((select sum(washed_m3) from washing_entries
                    where (p_block is null or block_id = p_block)
                      and date > coalesce(p_from, '-infinity'::date) and date <= coalesce(p_to, current_date)), 0)
       + coalesce((select sum(gravel_washed_m3) from production_logs
                    where (p_block is null or block_id = p_block)
                      and date > coalesce(p_from, '-infinity'::date) and date <= coalesce(p_to, current_date)), 0);
end $$;

create or replace function gold_cleanup_status(p_block uuid default null)
returns table (last_cleanup date, plant_hours numeric, volume_washed_m3 numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_last date;
begin
  if not gold_viewer() then raise exception 'Gold figures are for Manager, Finance and Goldroom only'; end if;
  select max(coalesce(period_to, date)) into v_last from goldroom_cleanups
   where status = 'Closed' and (p_block is null or block_id = p_block);
  return query
    select v_last,
           coalesce((select sum(w.plant_hours) from washing_entries w where w.date > coalesce(v_last, '-infinity'::date)), 0)
         + coalesce((select sum(p.plant_runtime_hrs) from production_logs p where p.date > coalesce(v_last, '-infinity'::date)), 0),
           gold_volume_washed(p_block, v_last, current_date);
end $$;

-- the clean-up trigger uses the same volume source
create or replace function gold_block_volume(p_block uuid, p_from date, p_to date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(washed_m3) from washing_entries where (p_block is null or block_id = p_block)
                     and date >= coalesce(p_from, '-infinity'::date) and date <= p_to), 0)
       + coalesce((select sum(gravel_washed_m3) from production_logs where (p_block is null or block_id = p_block)
                     and date >= coalesce(p_from, '-infinity'::date) and date <= p_to), 0)
$$;
do $$
declare v_src text;
begin
  select prosrc into v_src from pg_proc where proname = 'gold_cleanup_before';
  v_src := replace(v_src,
    $a$new.volume_washed_m3 := coalesce((select sum(gravel_washed_m3) from production_logs
                                       where block_id = new.block_id
                                         and date >= coalesce(new.period_from, '-infinity'::date)
                                         and date <= new.period_to), 0);$a$,
    $b$new.volume_washed_m3 := gold_block_volume(new.block_id, new.period_from, new.period_to);$b$);
  if position('gold_block_volume' in v_src) = 0 then raise exception 'Could not update the clean-up volume source'; end if;
  execute format('create or replace function gold_cleanup_before() returns trigger language plpgsql security definer set search_path = public as %L', v_src);
end $$;

-- Clean-up due indicator (plant hours and volume washed since the last closed
-- clean-up). No gold weight here, so the Engineer may see it too.
create or replace function cleanup_due_status()
returns table (last_cleanup date, plant_hours numeric, volume_washed_m3 numeric,
               due_hours numeric, due_m3 numeric, is_due boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_last date; v_h numeric; v_v numeric; v_dh numeric; v_dv numeric;
begin
  if not has_role('Manager', 'Engineer', 'Finance', 'Goldroom') then raise exception 'Not allowed'; end if;
  select max(coalesce(c.period_to, c.date)) into v_last from goldroom_cleanups c where c.status = 'Closed';
  v_h := coalesce((select sum(w.plant_hours) from washing_entries w where w.date > coalesce(v_last, '-infinity'::date)), 0)
       + coalesce((select sum(p.plant_runtime_hrs) from production_logs p where p.date > coalesce(v_last, '-infinity'::date)), 0);
  v_v := gold_block_volume(null, v_last + 1, current_date);
  select value into v_dh from site_settings where key = 'cleanup_due_hours';
  select value into v_dv from site_settings where key = 'cleanup_due_m3';
  return query select v_last, v_h, v_v, v_dh, v_dv,
    coalesce((v_dh is not null and v_h >= v_dh) or (v_dv is not null and v_v >= v_dv), false);
end $$;
grant execute on function cleanup_due_status() to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Photos for shift logs and volume entries (private bucket)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-photos', 'ops-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
drop policy if exists ops_photos_read on storage.objects;
drop policy if exists ops_photos_insert on storage.objects;
create policy ops_photos_read on storage.objects for select
  using (bucket_id = 'ops-photos' and public.has_role('Manager', 'Engineer', 'HSE'));
create policy ops_photos_insert on storage.objects for insert
  with check (bucket_id = 'ops-photos' and public.has_role('Manager', 'Engineer', 'HSE'));

select 'step 4 ready' as result,
       (select count(*) from production_logs) as shift_logs,
       (select count(*) from shift_handovers) as handovers;
