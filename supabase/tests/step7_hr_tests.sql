-- HR, roster, attendance, leave, training, pay inputs and camp tests for v1_step7_hr.sql.
-- Run wrapped in begin; ... rollback;  The final error shows the results and undoes everything.
create temp table t_results (n serial, test text, outcome text);
grant all on t_results to authenticated;
grant usage on sequence t_results_n_seq to authenticated;
create temp table t_ids as select role, (array_agg(id))[1] as id from user_profiles where active group by role;
grant select on t_ids to authenticated;
create temp table t_ctx (k text primary key, v text);
grant all on t_ctx to authenticated;
insert into t_ctx select 'e1', id from employees order by id limit 1;
insert into t_ctx select 'e2', id from employees order by id offset 1 limit 1;

create or replace function public.t_act(p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = p_role), true);
end $$;
create or replace function public.t_try(p_test text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into t_results (test, outcome) values (p_test, 'ALLOWED');
exception when others then
  insert into t_results (test, outcome) values (p_test, 'rejected: ' || sqlerrm);
end $$;
insert into t_ctx select 'mgr', id from employees where shift_manager order by id limit 1;
insert into t_ctx select 'e1name', name from employees where id = (select v from t_ctx where k = 'e1');
create or replace function public.t_val(p_k text) returns text language sql as $$ select v from t_ctx where k = p_k $$;
insert into t_results (test, outcome) select 'November attendance imported from the HR file', count(*) || ' days, all approved: ' || bool_and(approved) from attendance where source = 'Imported';

-- ===== Attendance =====
select public.t_act('HR'); set local role authenticated;
select public.t_try('Present 07:00 to 19:00', $q$insert into attendance (date, employee_id, shift, status, check_in, check_out) values ('2020-03-02', t_val('e1'), 'Day', 'Present', '07:00', '19:00')$q$);
insert into t_results (test, outcome) select 'hours and overtime', hours || ' h, overtime ' || overtime_hours || ', paid days ' || paid_days from attendance where date = '2020-03-02' and employee_id = t_val('e1');
select public.t_try('same person, same day again', $q$insert into attendance (date, employee_id, status) values ('2020-03-02', t_val('e1'), 'Sick')$q$);
select public.t_try('Absent with no reason', $q$insert into attendance (date, employee_id, status) values ('2020-03-02', t_val('e2'), 'Absent')$q$);
select public.t_try('day shift out 06:00, in 18:00', $q$insert into attendance (date, employee_id, shift, status, check_in, check_out) values ('2020-03-03', t_val('e1'), 'Day', 'Present', '18:00', '06:00')$q$);
select public.t_try('night shift 18:00 to 06:00', $q$insert into attendance (date, employee_id, shift, status, check_in, check_out) values ('2020-03-03', t_val('e1'), 'Night', 'Present', '18:00', '06:00')$q$);
insert into t_results (test, outcome) select 'night shift hours', hours || ' h' from attendance where date = '2020-03-03' and employee_id = t_val('e1');
select public.t_try('attendance dated tomorrow', $q$insert into attendance (date, employee_id, status) values (current_date + 1, t_val('e1'), 'Leave')$q$);
select public.t_try('new attendance entered as approved', $q$insert into attendance (date, employee_id, status, approved) values ('2020-03-04', t_val('e1'), 'Leave', true)$q$);
select public.t_try('HR approves 2 March', $q$update attendance set approved = true where date = '2020-03-02' and employee_id = t_val('e1')$q$);
select public.t_try('HR changes approved 2 March to Sick', $q$update attendance set status = 'Sick' where date = '2020-03-02' and employee_id = t_val('e1')$q$);
select public.t_try('HR asks for a correction to Sick', $q$insert into attendance_changes (attendance_id, new_status, reason) values ((select id from attendance where date = '2020-03-02' and employee_id = t_val('e1')), 'Sick', 'Doctor''s note received on 4 March')$q$);
select public.t_try('HR approves the correction', $q$update attendance_changes set status = 'Approved'$q$);
insert into t_results (test, outcome) select 'correction after HR tried (no permission: unchanged)', status from attendance_changes;
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer enters attendance', $q$insert into attendance (date, employee_id, status) values ('2020-03-05', t_val('e1'), 'Leave')$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance approves the correction', $q$update attendance_changes set status = 'Approved'$q$);
insert into t_results (test, outcome) select '2 March after correction', status || ', still approved: ' || approved || ', note: ' || coalesce(notes, '') from attendance where date = '2020-03-02' and employee_id = t_val('e1');
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('HR sets overtime after 10 hours', $q$update site_settings set value = 10 where key = 'overtime_after_hours'$q$);
select public.t_try('Present 06:00 to 18:30 on 6 March', $q$insert into attendance (date, employee_id, shift, status, check_in, check_out) values ('2020-03-06', t_val('e1'), 'Day', 'Present', '06:00', '18:30')$q$);
insert into t_results (test, outcome) select '6 March hours and overtime', hours || ' h, overtime ' || overtime_hours from attendance where date = '2020-03-06' and employee_id = t_val('e1');
update attendance set approved = true where date = '2020-03-06' and employee_id = t_val('e1');
insert into t_results (test, outcome) select 'crew on site 2 March day shift', crew_from_attendance('2020-03-02', 'Day')::text;

-- ===== Leave and roster =====
select public.t_try('HR records annual leave 10-12 March', $q$insert into leave_records (employee_id, leave_type, start_date, end_date, reason) values (t_val('e2'), 'Annual', '2020-03-10', '2020-03-12', 'Family visit')$q$);
insert into t_results (test, outcome) select 'leave days', days_taken::text || ', ' || status from leave_records where employee_id = t_val('e2') and start_date = '2020-03-10';
select public.t_try('overlapping leave 12-14 March', $q$insert into leave_records (employee_id, leave_type, start_date, end_date) values (t_val('e2'), 'Annual', '2020-03-12', '2020-03-14')$q$);
select public.t_try('HR approves the leave', $q$update leave_records set status = 'Approved' where employee_id = t_val('e2') and start_date = '2020-03-10'$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves the leave', $q$update leave_records set status = 'Approved' where employee_id = t_val('e2') and start_date = '2020-03-10'$q$);
insert into t_results (test, outcome) select 'roster after approval', string_agg(date || '=' || code, ', ' order by date) from roster_days where employee_id = t_val('e2') and date between '2020-03-09' and '2020-03-13';
reset role; select public.t_act('HR'); set local role authenticated;
insert into roster_days (employee_id, date, code) values (t_val('e1'), '2020-03-20', 'W');
select public.t_try('roster code X', $q$insert into roster_days (employee_id, date, code) values (t_val('e1'), '2020-03-21', 'X')$q$);
insert into t_results (test, outcome) select 'gaps 20 March (no shift manager rostered)', coalesce(string_agg(shift || ': ' || problem, '; '), 'none') from roster_gaps('2020-03-20', '2020-03-20');
insert into roster_days (employee_id, date, code) values (t_val('mgr'), '2020-03-20', 'W');
insert into t_results (test, outcome) select 'gaps 20 March with a shift manager', coalesce(string_agg(shift || ': ' || problem, '; '), 'none') from roster_gaps('2020-03-20', '2020-03-20');
reset role; select public.t_act('Manager'); set local role authenticated;
update site_settings set value = 5 where key = 'cleanup_weekday';
insert into t_results (test, outcome) select 'gaps on Friday 20 March as a clean-up day', coalesce(string_agg(shift || ': ' || problem, '; '), 'none') from roster_gaps('2020-03-20', '2020-03-20');
insert into t_results (test, outcome) select 'headcount 2 March', 'rostered ' || rostered || ', present ' || present || ', not marked ' || not_marked from site_headcount('2020-03-02');

-- ===== Training and licences =====
reset role; select public.t_act('Manager'); set local role authenticated;
insert into equipment (id, type, ownership) values ('TEST-EX7', 'Excavator', 'Owned');
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('machine licence with no machine type', $q$insert into training_records (employee_id, kind, expiry_date) values (t_val('e1'), 'Machine licence', '2020-01-31')$q$);
select public.t_try('excavator licence expired 31 Jan 2020', $q$insert into training_records (employee_id, kind, machine_type, issued_on, expiry_date) values (t_val('e1'), 'Machine licence', 'Excavator', '2018-02-01', '2020-01-31')$q$);
insert into training_records (employee_id, kind, title, expiry_date, notes) values (t_val('e1'), 'Medical', 'Fitness certificate', current_date + 20, 'Asthma');
insert into training_records (employee_id, kind, title, expiry_date) values (t_val('e2'), 'First aid', 'Level 1', current_date + 5);
insert into t_results (test, outcome) select 'reminders', string_agg(kind || ' ' || reminder, '; ' order by kind) from training_due where employee_id in (t_val('e1'), t_val('e2'));
reset role; select public.t_act('Engineer'); set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees training (medical hidden)', string_agg(kind, ', ' order by kind) from training_records where employee_id in (t_val('e1'), t_val('e2'));
select public.t_try('Engineer logs the excavator with that operator', format($q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter) values ('2020-03-02', 'Day', 'TEST-EX7', %L, 100, 108)$q$, t_val('e1name')));
select public.t_try('Engineer reads employees (pay rates)', $q$select 1/count(*) from employees$q$);
insert into t_results (test, outcome) select 'Engineer sees the staff directory', count(*)::text || ' names' from staff_directory;

-- ===== Pay inputs =====
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('HR adds a $50 site allowance with no reason', $q$insert into pay_adjustments (employee_id, month, kind, description, amount) values (t_val('e1'), '2020-03-01', 'Allowance', 'Site allowance', 50)$q$);
select public.t_try('HR adds a $50 site allowance with a reason', $q$insert into pay_adjustments (employee_id, month, kind, description, amount, reason) values (t_val('e1'), '2020-03-01', 'Allowance', 'Site allowance', 50, 'Remote site, agreed in contract')$q$);
select public.t_try('HR adds a ZiG 260 deduction at 26', $q$insert into pay_adjustments (employee_id, month, kind, description, currency, amount, exchange_rate, reason) values (t_val('e1'), '2020-03-01', 'Deduction', 'Advance', 'ZiG', 260, 26, 'Cash advance 1 March')$q$);
select public.t_try('HR approves own allowance', $q$update pay_adjustments set status = 'Approved' where kind = 'Allowance'$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance approves both', $q$update pay_adjustments set status = 'Approved' where employee_id = t_val('e1')$q$);
insert into t_results (test, outcome) select 'pay inputs March 2020', name || ': present ' || days_present || ', sick ' || sick_days || ', paid days ' || paid_days || ', hours ' || hours || ', overtime ' || overtime_hours || ', allowances $' || allowances_usd || ', deductions $' || deductions_usd || ', unapproved days ' || unapproved_days
  from payroll_inputs('2020-03-01') where employee_id = t_val('e1');
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer opens pay inputs', $q$select * from payroll_inputs('2020-03-01')$q$);

-- ===== Camp =====
reset role; select public.t_act('HR'); set local role authenticated;
insert into camp_rooms (name, beds) values ('TEST Room 1', 1);
select public.t_try('give the bed to person 1 for March', $q$insert into camp_allocations (room_id, employee_id, from_date, to_date) values ((select id from camp_rooms where name = 'TEST Room 1'), t_val('e1'), '2020-03-01', '2020-03-31')$q$);
select public.t_try('same bed to person 2 from 15 March', $q$insert into camp_allocations (room_id, employee_id, from_date) values ((select id from camp_rooms where name = 'TEST Room 1'), t_val('e2'), '2020-03-15')$q$);
select public.t_try('3 people in camp on 5 March, no reason', $q$insert into camp_nights (date, people, breakfasts, lunches, dinners) values ('2020-03-05', 3, 3, 3, 3)$q$);
select public.t_try('3 people, reason given', $q$insert into camp_nights (date, people, breakfasts, lunches, dinners, difference_reason) values ('2020-03-05', 3, 3, 3, 3, 'Two visiting geologists')$q$);
select public.t_try('10 dinners for 3 people', $q$insert into camp_nights (date, people, dinners, difference_reason) values ('2020-03-06', 3, 10, 'visitors')$q$);
insert into camp_tasks (title, priority) values ('TEST fix geyser in Room 1', 'High');
select public.t_try('mark task done with no note', $q$update camp_tasks set status = 'Done' where title like 'TEST%'$q$);
select public.t_try('mark task done with note', $q$update camp_tasks set status = 'Done', done_note = 'Element replaced' where title like 'TEST%'$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
insert into cash_floats (holder, limit_amount, opening_balance, opened_on) values ('TEST camp cash', 500, 300, '2020-03-01');
insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo)
  values ((select id from cash_floats where holder = 'TEST camp cash'), '2020-03-05', 90, 'camp', 'TEST Market', 'Food for camp', 'r.jpg');
reset role; select public.t_act('Finance'); set local role authenticated;
insert into t_results (test, outcome) select 'camp March 2020', 'cost $' || camp_cost || ', person-nights ' || person_nights || ', meals ' || meals || ', per person per day $' || coalesce(cost_per_person_day::text, '-') from camp_month('2020-03-01');
reset role; select public.t_act('Engineer'); set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees camp nights', count(*)::text from camp_nights;

reset role;
drop function public.t_act(text); drop function public.t_try(text, text); drop function public.t_val(text);
do $$ begin
  raise exception E'STEP 7 TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
