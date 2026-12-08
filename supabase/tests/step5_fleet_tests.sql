-- Fleet, maintenance, hire and fuel tests for v1_step5_fleet.sql.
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

-- Setup as Manager: an owned excavator, a hired truck, an idle loader; fuel limit 50 L
select public.t_act('Manager'); set local role authenticated;
select public.t_try('hired machine without supplier', $q$insert into equipment (id, type, ownership, day_rate, contract_start) values ('TEST-BAD', 'Dump truck', 'Hired', 50, '2020-01-01')$q$);
insert into equipment (id, type, ownership, service_every_hours, service_every_days) values ('TEST-EX', 'Excavator', 'Owned', 250, 90);
insert into equipment (id, type, ownership, contractor, paid_per, day_rate, night_rate, contract_start)
values ('TEST-HT', 'Dump truck', 'Hired', 'Test Hire Ltd', 'Hour', 50, 60, '2020-01-01');
insert into equipment (id, type, ownership, status) values ('TEST-FL', 'Front loader', 'Owned', 'Idle');
update site_settings set value = 50 where key = 'fuel_gap_limit_l';

-- Fuel
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('issue fuel from an empty tank', $q$insert into fuel_log (equipment_id, date, litres) values ('TEST-EX', '2020-02-01', 10)$q$);
select public.t_try('issue zero litres', $q$insert into fuel_log (equipment_id, date, litres) values ('TEST-EX', '2020-02-01', 0)$q$);
select public.t_try('delivery of 1000 L at 1.50', $q$insert into fuel_deliveries (date, supplier, litres, price_per_litre, dip_before_l, dip_after_l) values ('2020-02-01', 'TEST Fuel Co', 1000, 1.5, 0, 1000)$q$);
insert into t_results (test, outcome) select 'delivery total', total::text from fuel_deliveries where supplier = 'TEST Fuel Co';

-- Daily machine log
select public.t_try('end meter below start meter', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter) values ('2020-02-01', 'Day', 'TEST-HT', 'Op A', 1000, 990)$q$);
select public.t_try('hired truck: 20 day hours, 100 L fuel', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter, planned_hours, fuel_added_l, loads)
  values ('2020-02-01', 'Day', 'TEST-HT', 'Op A', 1000, 1020, 24, 100, 40)$q$);
insert into t_results (test, outcome) select 'hours, hire cost, fuel per hour', hours_worked || ' h, $' || expected_cost || ' at $' || hire_rate || '/h, ' || fuel_per_hour || ' L/h'
  from equipment_daily_log where equipment_id = 'TEST-HT' and date = '2020-02-01';
insert into t_results (test, outcome) select 'fuel issue made from the log', litres || ' L, cost ' || cost || ', meter ' || meter_reading from fuel_log where equipment_id = 'TEST-HT';
select public.t_try('same truck: 20 night hours on the same day', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter, planned_hours)
  values ('2020-02-01', 'Night', 'TEST-HT', 'Op B', 1020, 1040, 24)$q$);
select public.t_try('next day start meter lower than yesterday', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter) values ('2020-02-02', 'Day', 'TEST-HT', 'Op A', 1010, 1015)$q$);
select public.t_try('downtime 13 h on a 12 h shift', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter, downtime_hours) values ('2020-02-02', 'Day', 'TEST-HT', 'Op A', 1020, 1020, 13)$q$);
select public.t_try('next day 10 h, 80 L fuel', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter, fuel_added_l) values ('2020-02-02', 'Day', 'TEST-HT', 'Op A', 1020, 1030, 80)$q$);
insert into t_results (test, outcome) select 'fuel per hour jump warning (8 vs 5 L/h)', fuel_per_hour || ' L/h, jump ' || fuel_jump from equipment_daily_log where equipment_id = 'TEST-HT' and date = '2020-02-02';
select public.t_try('second log for the same machine and shift', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter) values ('2020-02-02', 'Day', 'TEST-HT', 'Op C', 1030, 1031)$q$);
insert into t_results (test, outcome) select 'tank balance after 1000 in, 180 out', fuel_tank_balance(null)::text;
select public.t_try('issue 900 L (more than in the tank)', $q$insert into fuel_log (equipment_id, date, litres) values ('TEST-EX', '2020-02-02', 900)$q$);
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('HR adds a machine log', $q$insert into equipment_daily_log (date, shift, equipment_id, operator, start_meter, end_meter) values ('2020-02-03', 'Day', 'TEST-EX', 'X', 0, 1)$q$);
insert into t_results (test, outcome) select 'machine logs HR can see', count(*)::text from equipment_daily_log;

-- Pre-start checks
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('pre-start with an unanswered item', $q$insert into prestart_checks (date, equipment_id, operator, items) values ('2020-02-02', 'TEST-EX', 'Op D', '[{"item":"Oil","ok":true},{"item":"Brakes"}]')$q$);
select public.t_try('pre-start failed item without a note', $q$insert into prestart_checks (date, equipment_id, operator, items) values ('2020-02-02', 'TEST-EX', 'Op D', '[{"item":"Oil","ok":true},{"item":"Brakes","ok":false}]')$q$);
select public.t_try('pre-start: brakes fail (safety-critical)', $q$insert into prestart_checks (date, equipment_id, operator, items) values ('2020-02-02', 'TEST-EX', 'Op D', '[{"item":"Oil","ok":true},{"item":"Brakes","ok":false,"note":"Soft pedal"}]')$q$);
insert into t_results (test, outcome) select 'excavator after brake fail', e.status || '; job card ' || j.priority || ' / ' || j.source from equipment e join job_cards j on j.equipment_id = e.id where e.id = 'TEST-EX';
select public.t_try('pre-start: oil leak only (not critical)', $q$insert into prestart_checks (date, equipment_id, operator, items) values ('2020-02-02', 'TEST-HT', 'Op A', '[{"item":"Leaks","ok":false,"note":"Small oil leak"},{"item":"Brakes","ok":true}]')$q$);
insert into t_results (test, outcome) select 'truck after oil leak', e.status || '; job card ' || j.priority from equipment e join job_cards j on j.equipment_id = e.id where e.id = 'TEST-HT';

-- Machine status
select public.t_try('set loader Down directly (no job card)', $q$update equipment set status = 'Down' where id = 'TEST-FL'$q$);
select public.t_try('Mark down without expected return', $q$select machine_set_status('TEST-FL', 'Down', 'Hydraulic hose burst', null)$q$);
select public.t_try('Mark down with fault and expected return', $q$select machine_set_status('TEST-FL', 'Down', 'Hydraulic hose burst', now() + interval '1 day')$q$);
insert into t_results (test, outcome) select 'loader status and job card', e.status || ', back ' || to_char(e.expected_back, 'YYYY-MM-DD') || '; card ' || j.priority from equipment e join job_cards j on j.equipment_id = e.id where e.id = 'TEST-FL';

-- Job cards
select public.t_try('new job card that starts Closed', $q$insert into job_cards (equipment_id, fault, status) values ('TEST-EX', 'X', 'Closed')$q$);
select public.t_try('time back before time stopped', $q$insert into job_cards (equipment_id, fault, stopped_at, back_at) values ('TEST-EX', 'X', now(), now() - interval '1 hour')$q$);
select public.t_try('mark brake job Done with no cause or work', $q$update job_cards set status = 'Done' where equipment_id = 'TEST-EX'$q$);
update job_cards set status = 'Done', cause = 'Wear', work_done = 'Replaced brake pads, bled lines', done_by = my_name(),
  parts = '[{"item":"Brake pads","qty":2,"cost":120}]', labour_cost = 50, back_at = stopped_at + interval '5 hours' where equipment_id = 'TEST-EX';
insert into t_results (test, outcome) select 'job card costs and downtime', 'parts ' || parts_cost || ' + labour ' || labour_cost || ' = ' || total_cost || ', down ' || downtime_hours || ' h' from job_cards where equipment_id = 'TEST-EX';
select public.t_try('Engineer closes the job they did', $q$update job_cards set status = 'Closed' where equipment_id = 'TEST-EX'$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager checks and closes it', $q$update job_cards set status = 'Closed' where equipment_id = 'TEST-EX'$q$);
insert into t_results (test, outcome) select 'excavator after the job is closed', status from equipment where id = 'TEST-EX';
select public.t_try('edit a closed job card', $q$update job_cards set labour_cost = 1 where equipment_id = 'TEST-EX'$q$);

-- Service
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('service record at 500 h', $q$insert into service_records (equipment_id, date, meter, work_done, parts_cost, labour_cost) values ('TEST-EX', '2020-02-03', 500, '250 h service: oil, filters', 80, 40)$q$);
insert into t_results (test, outcome) select 'next service due', next_due_meter || ' h or ' || next_due_date || ', cost ' || total_cost from service_records where equipment_id = 'TEST-EX';
insert into t_results (test, outcome) select 'service status (date long past)', service_status || ', due at ' || due_meter || ' h' from service_due where equipment_id = 'TEST-EX';

-- Hire invoice: logged 30 h x $50 = $1500, invoice $1600
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer records a hire invoice', $q$insert into hire_invoices (equipment_id, invoice_no, period_from, period_to, invoice_amount) values ('TEST-HT', 'INV-T1', '2020-02-01', '2020-02-02', 1600)$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance records invoice INV-T1 for $1600', $q$insert into hire_invoices (equipment_id, invoice_no, period_from, period_to, invoice_amount) values ('TEST-HT', 'INV-T1', '2020-02-01', '2020-02-02', 1600)$q$);
insert into t_results (test, outcome) select 'invoice match', logged_hours || ' h logged, expected $' || expected_cost || ', difference $' || difference || ', supplier ' || supplier from hire_invoices where invoice_no = 'INV-T1';
select public.t_try('Finance pays it with no explanation', $q$update hire_invoices set status = 'Paid' where invoice_no = 'INV-T1'$q$);
update hire_invoices set explanation = 'Supplier charged 2 h travel to site' where invoice_no = 'INV-T1';
select public.t_try('Finance approves it herself', $q$update hire_invoices set manager_approved_by = 'Finance' where invoice_no = 'INV-T1'$q$);
select public.t_try('Finance pays with explanation but no Manager approval', $q$update hire_invoices set status = 'Paid' where invoice_no = 'INV-T1'$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves', $q$select hire_invoice_approve((select id from hire_invoices where invoice_no = 'INV-T1'))$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance pays after approval', $q$update hire_invoices set status = 'Paid' where invoice_no = 'INV-T1'$q$);
select public.t_try('change a paid invoice', $q$update hire_invoices set invoice_amount = 1 where invoice_no = 'INV-T1'$q$);

-- Fuel reconciliation: calculated 820 L, measured 700 L
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('dip 700 L on 2 Feb', $q$insert into fuel_dips (date, measured_l) values ('2020-02-02', 700)$q$);
insert into t_results (test, outcome) select 'dip reconciliation', 'calculated ' || calculated_l || ', gap ' || gap_l || ', over limit ' || over_limit from fuel_dips where date = '2020-02-02';
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance sets the fuel gap limit to 150 L', $q$update site_settings set value = 150 where key = 'fuel_gap_limit_l'$q$);
update site_settings set value = 1 where key = 'shift_hours';
insert into t_results (test, outcome) select 'Finance tried to change shift hours: value now', value::text from site_settings where key = 'shift_hours';
reset role; select public.t_act('Manager'); set local role authenticated;
insert into t_results (test, outcome) select 'TEST-HT month', 'worked ' || hours_worked || ' h, fuel ' || fuel_litres || ' L, ' || fuel_per_hour || ' L/h, hire $' || hire_cost || ', cost/h $' || cost_per_hour || ', availability ' || availability_pct || '%'
  from machine_month where equipment_id = 'TEST-HT';

reset role;
drop function public.t_act(text); drop function public.t_try(text, text);
do $$ begin
  raise exception E'STEP 5 TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
