-- ============================================================================
-- The roster is the actual attendance (Earl, 18 Dec 2026): no separate plan.
--
-- Run once in Supabase -> SQL Editor. Keeps all data.
--   * A code on the roster for today or an earlier day IS that day's attendance:
--     it writes (or clears) the matching attendance row, approved, source 'Roster'.
--     Only HR and the Manager can edit the roster, and they approve attendance.
--   * Attendance entered on the Attendance page (or changed by an approved
--     correction) writes the matching code back onto the roster.
--   * Future days stay off attendance (the app no longer lets you fill them,
--     except approved leave, which still writes L, S or U ahead).
--   * Backfill: every past roster code without attendance gets its row now
--     (December 1-17 2026 W -> Present).
-- ============================================================================

-- 1. a new attendance source, allowed to start approved
alter table attendance drop constraint if exists attendance_source_check;
alter table attendance add constraint attendance_source_check check (source in ('Entered', 'Imported', 'Leave', 'Roster'));

do $$
declare v text := pg_get_functiondef('attendance_calc'::regproc);
begin
  if position($q$('Imported', 'Roster')$q$ in v) = 0 then
    v := replace(v, $q$new.source <> 'Imported'$q$, $q$new.source not in ('Imported', 'Roster')$q$);
    execute v;
  end if;
end $$;

-- 2. code <-> status
create or replace function status_day_code(p_status text, p_shift text) returns text language sql immutable as $$
  select case p_status when 'Present' then case when p_shift = 'Night' then 'N' else 'W' end
    when 'Half day' then 'HD' when 'Home day' then 'H' when 'Sick' then 'S' when 'Leave' then 'L'
    when 'Public holiday' then 'PH' when 'Travel' then 'T' when 'Absent' then 'A' when 'Unpaid leave' then 'U' end
$$;

-- 3. roster -> attendance
create or replace function roster_to_attendance() returns trigger
language plpgsql security definer set search_path = public as $$
declare r roster_days;
begin
  if current_setting('mm.roster_sync', true) = 'on' then return null; end if;
  perform set_config('mm.roster_sync', 'on', true);
  perform set_config('mm.att_change', 'on', true);
  if tg_op in ('DELETE', 'UPDATE') then
    if tg_op = 'DELETE' or (old.employee_id, old.date) is distinct from (new.employee_id, new.date) then
      delete from attendance where employee_id = old.employee_id and date = old.date and old.date <= current_date;
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.date <= current_date then
    r := new;
    insert into attendance (date, employee_id, shift, status, absent_reason, approved, approved_by, source)
    values (r.date, r.employee_id, case when r.code = 'N' then 'Night' else 'Day' end, day_code_status(r.code),
            case when r.code = 'A' then 'Marked absent on the roster' end, true, coalesce(my_name(), 'Roster'), 'Roster')
    on conflict (employee_id, date) do update
       set status = excluded.status,
           shift = case when excluded.status = 'Present' then excluded.shift else attendance.shift end,
           absent_reason = case when excluded.status = 'Absent' then coalesce(attendance.absent_reason, excluded.absent_reason) end,
           approved = true
     where attendance.status is distinct from excluded.status
        or (excluded.status = 'Present' and attendance.shift is distinct from excluded.shift)
        or not attendance.approved;
  end if;
  perform set_config('mm.att_change', 'off', true);
  perform set_config('mm.roster_sync', 'off', true);
  return null;
end $$;
drop trigger if exists trg_roster_to_attendance on roster_days;
create trigger trg_roster_to_attendance after insert or update or delete on roster_days
  for each row execute function roster_to_attendance();

-- 4. attendance -> roster
create or replace function attendance_to_roster() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('mm.roster_sync', true) = 'on' then return null; end if;
  perform set_config('mm.roster_sync', 'on', true);
  if tg_op = 'DELETE' then
    delete from roster_days where employee_id = old.employee_id and date = old.date;
  else
    insert into roster_days (employee_id, date, code)
    values (new.employee_id, new.date, status_day_code(new.status, new.shift))
    on conflict (employee_id, date) do update set code = excluded.code
     where roster_days.code is distinct from excluded.code;
  end if;
  perform set_config('mm.roster_sync', 'off', true);
  return null;
end $$;
drop trigger if exists trg_attendance_to_roster on attendance;
create trigger trg_attendance_to_roster after insert or update of status, shift or delete on attendance
  for each row execute function attendance_to_roster();

-- 5. backfill: past roster codes with no attendance row
select set_config('mm.roster_sync', 'on', true);
insert into attendance (date, employee_id, shift, status, absent_reason, approved, approved_by, source)
select r.date, r.employee_id, case when r.code = 'N' then 'Night' else 'Day' end, day_code_status(r.code),
       case when r.code = 'A' then 'Marked absent on the roster' end, true, 'Roster', 'Roster'
  from roster_days r join employees e on e.id = r.employee_id
 where r.date <= current_date
   and not exists (select 1 from attendance a where a.employee_id = r.employee_id and a.date = r.date);
select set_config('mm.roster_sync', 'off', true);
