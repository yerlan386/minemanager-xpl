-- Washing log (Earl, 12 Dec 2026): a simple daily record of how long the plant ran
-- and how much gravel was washed. Reuses washing_entries so the Dashboard, daily report,
-- clean-up due and cost per m3 keep counting it.
--
-- New "direct" entries: no truck and no load size. The person types the gravel washed (m3)
-- and either plant start/stop times or the run hours. Block is optional.
-- Truck-load entries (old Shift > Volumes form) work exactly as before.
-- Safe to run more than once.

alter table washing_entries alter column block_id drop not null;
alter table washing_entries add column if not exists notes text;
alter table washing_entries drop constraint if exists chk_washing_plant_hours;
alter table washing_entries add constraint chk_washing_plant_hours check (plant_hours is null or plant_hours between 0 and 24);
alter table washing_entries drop constraint if exists chk_washing_m3;
alter table washing_entries add constraint chk_washing_m3 check ((washed_m3 is null or washed_m3 >= 0) and (mined_m3 is null or mined_m3 >= 0));

create or replace function volume_entry_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_size numeric; v_hours numeric; v_day numeric; v_stock numeric; v_direct boolean := false;
begin
  if not has_role('Manager', 'Engineer') then raise exception 'Only the Manager or Engineer records volumes'; end if;
  if tg_table_name = 'stripping_entries' then
    if new.truck_loads < 0 then raise exception 'Truck loads cannot be negative'; end if;
  elsif new.mined_loads < 0 or new.washed_loads < 0 then
    raise exception 'Loads cannot be negative';
  end if;
  if tg_table_name = 'washing_entries' and new.truck_id is null and new.load_size_m3 is null then
    v_direct := true;   -- Washing log: m3 typed directly
  elsif new.truck_id is not null then
    select load_size_m3 into v_size from equipment where id = new.truck_id;
    if v_size is null then raise exception 'The Engineer has not set a load size for this truck'; end if;
    new.load_size_m3 := v_size;
  elsif new.load_size_m3 is null then
    raise exception 'Pick the truck so the load size can be used';
  end if;

  if tg_table_name = 'stripping_entries' then
    new.volume_m3 := round(new.truck_loads * new.load_size_m3, 2);
    return new;
  end if;

  if v_direct then
    if new.washed_m3 is null then raise exception 'Enter the gravel washed (m3)'; end if;
    if new.washed_m3 < 0 then raise exception 'Gravel washed cannot be negative'; end if;
    new.washed_m3 := round(new.washed_m3, 2);
  else
    new.mined_m3  := round(new.mined_loads * new.load_size_m3, 2);
    new.washed_m3 := round(new.washed_loads * new.load_size_m3, 2);
  end if;

  if new.plant_start is not null and new.plant_stop is not null then
    v_hours := extract(epoch from (new.plant_stop - new.plant_start)) / 3600.0;
    if v_hours < 0 then v_hours := v_hours + 24; end if;   -- night run past midnight
    new.plant_hours := round(v_hours, 2);
    if not v_direct and v_hours > coalesce((select value from site_settings where key = 'shift_hours'), 12) then
      raise exception 'Plant run hours (%) cannot be more than the shift', round(v_hours, 1);
    end if;
  end if;
  if new.plant_hours is not null then
    if new.plant_hours < 0 or new.plant_hours > 24 then raise exception 'Plant run hours must be 0 to 24'; end if;
    select coalesce(sum(plant_hours), 0) into v_day from washing_entries where date = new.date and id <> new.id;
    if v_day + new.plant_hours > 24 then raise exception 'Plant run hours cannot be more than 24 in one day'; end if;
  end if;
  if v_direct and new.plant_hours is null and new.washed_m3 = 0 then
    raise exception 'Enter the plant run time or the gravel washed';
  end if;

  -- gravel stockpile for the block, carried forward (truck-load entries only)
  if not v_direct and new.block_id is not null then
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
