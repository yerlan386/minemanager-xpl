-- Daily operations tests for v1_step4_daily_ops.sql.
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

-- Setup as Manager: block, trucks (one with load size 10 m3), generator, washing target 1000 m3/day
select public.t_act('Manager'); set local role authenticated;
insert into mine_blocks (name, planned_overburden_m3) values ('TEST-B4', 1000);
insert into t_ctx select 'block', id::text from mine_blocks where name = 'TEST-B4';
insert into equipment (id, type, load_size_m3) values ('TEST-TRK', 'Dump truck', 10), ('TEST-TRK2', 'Dump truck', null), ('TEST-GEN', 'Generator', null);
update site_settings set value = 1000 where key = 'daily_washing_target_m3';

-- Stripping
select public.t_try('stripping with minus 3 loads', $q$insert into stripping_entries (date, block_id, area, truck_id, truck_loads, dump_place)
  values ('2020-01-02', (select v::uuid from t_ctx where k = 'block'), 'North', 'TEST-TRK', -3, 'Dump 1')$q$);
select public.t_try('stripping with a truck that has no load size', $q$insert into stripping_entries (date, block_id, area, truck_id, truck_loads, dump_place)
  values ('2020-01-02', (select v::uuid from t_ctx where k = 'block'), 'North', 'TEST-TRK2', 3, 'Dump 1')$q$);
select public.t_try('stripping that types its own load size (ignored)', $q$insert into stripping_entries (date, block_id, area, truck_id, truck_loads, load_size_m3, dump_place, topsoil)
  values ('2020-01-02', (select v::uuid from t_ctx where k = 'block'), 'North', 'TEST-TRK', 25, 99, 'Topsoil heap A', true)$q$);
insert into t_results (test, outcome) select 'stripping volume = 25 loads x 10 m3', volume_m3 || ' m3 (load size ' || load_size_m3 || ')' from stripping_entries where area = 'North' and dump_place = 'Topsoil heap A';
select public.t_try('stripping without a dump place', $q$insert into stripping_entries (date, block_id, area, truck_id, truck_loads, dump_place)
  values ('2020-01-02', (select v::uuid from t_ctx where k = 'block'), 'North', 'TEST-TRK', 1, ' ')$q$);
select public.t_try('stripping dated tomorrow', $q$insert into stripping_entries (date, block_id, area, truck_id, truck_loads, dump_place)
  values (current_date + 1, (select v::uuid from t_ctx where k = 'block'), 'North', 'TEST-TRK', 1, 'Dump 1')$q$);
insert into t_results (test, outcome) select 'block progress (250 of 1000 m3)', stripped_m3 || ' of ' || planned_overburden_m3 from block_volumes where name = 'TEST-B4';

-- Mining and washing (Engineer)
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('washing with minus 1 mined load', $q$insert into washing_entries (date, block_id, truck_id, mined_loads)
  values ('2020-01-03', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', -1)$q$);
select public.t_try('washing with 23 plant hours in a 12-hour shift', $q$insert into washing_entries (date, block_id, truck_id, mined_loads, plant_start, plant_stop)
  values ('2020-01-03', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 1, '06:00', '05:00')$q$);
select public.t_try('Engineer washes more than was mined (stockpile negative)', $q$insert into washing_entries (date, block_id, truck_id, washed_loads)
  values ('2020-01-03', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 3)$q$);
select public.t_try('Engineer: 10 loads mined, 4 washed, plant 06:00 to 16:00', $q$insert into washing_entries (date, shift, block_id, truck_id, mined_loads, washed_loads, plant_start, plant_stop, mat_change)
  values ('2020-01-03', 'Day', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 10, 4, '06:00', '16:00', true)$q$);
insert into t_results (test, outcome) select 'calculated volumes and hours', mined_m3 || ' mined, ' || washed_m3 || ' washed, ' || plant_hours || ' h' from washing_entries where date = '2020-01-03' and mined_loads = 10;
select public.t_try('Night: plant 18:00 to 06:00 (12 h, 22 h in the day)', $q$insert into washing_entries (date, shift, block_id, truck_id, washed_loads, plant_start, plant_stop)
  values ('2020-01-03', 'Night', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 2, '18:00', '06:00')$q$);
select public.t_try('third entry takes the day past 24 plant hours', $q$insert into washing_entries (date, shift, block_id, truck_id, washed_loads, plant_start, plant_stop)
  values ('2020-01-03', 'Night', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 1, '01:00', '05:00')$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager: stockpile negative without comment', $q$insert into washing_entries (date, block_id, truck_id, washed_loads)
  values ('2020-01-04', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 9)$q$);
select public.t_try('Manager: stockpile negative with comment', $q$insert into washing_entries (date, block_id, truck_id, washed_loads, stockpile_comment)
  values ('2020-01-04', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 9, 'Old stockpile from trial pit, not recorded')$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer checks the negative stockpile', $q$select check_stockpile((select id from washing_entries where stockpile_comment like 'Old stockpile%'))$q$);
insert into t_results (test, outcome) select 'stockpile check recorded', coalesce(stockpile_checked_by, 'no') from washing_entries where stockpile_comment like 'Old stockpile%';
insert into t_results (test, outcome) select 'block stockpile (100 - 40 - 20 - 90)', (mined_m3 - washed_m3)::text from block_volumes where name = 'TEST-B4';
select public.t_try('Engineer reads gold volume (gold function)', $q$select gold_volume_washed(null, null, null)$q$);
select public.t_try('Engineer reads clean-up due status', $q$select * from cleanup_due_status()$q$);
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('HR adds a washing entry', $q$insert into washing_entries (date, block_id, truck_id, mined_loads) values ('2020-01-03', (select v::uuid from t_ctx where k = 'block'), 'TEST-TRK', 1)$q$);
insert into t_results (test, outcome) select 'washing entries HR can see', count(*)::text from washing_entries;
select public.t_try('HR reads clean-up due status', $q$select * from cleanup_due_status()$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
insert into t_results (test, outcome) select 'washing entries Finance can see (2020 test rows)', count(*)::text from washing_entries where date < '2021-01-01';

-- Water and power (Engineer)
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('pump hours 30 in a day', $q$insert into water_power_log (date, pump_hours) values ('2020-01-03', 30)$q$);
select public.t_try('generator fuel 50 L', $q$insert into water_power_log (date, generator_id, generator_hours, generator_fuel_l) values ('2020-01-03', 'TEST-GEN', 10, 50)$q$);
insert into t_results (test, outcome) select 'generator fuel in fuel issues', litres || ' L for ' || equipment_id from fuel_log where equipment_id = 'TEST-GEN';

-- Shift log flow
reset role; select public.t_act('Manager'); set local role authenticated;
insert into production_logs (id, date, shift, plant_runtime_hrs, downtime_entries)
values ('00000000-0000-4000-8000-000000000041', '2020-01-02', 'Day', 4, '[{"what":"Wash plant","start_time":"08:00","end_time":"10:00","reason":""}]');
select public.t_try('submit with a downtime entry missing its reason', $q$update production_logs set status = 'Submitted', manager_on_shift = 'M' where id = '00000000-0000-4000-8000-000000000041'$q$);
update production_logs set downtime_entries = '[{"what":"Wash plant","start_time":"08:00","end_time":"10:00","reason":"Breakdown"}]' where id = '00000000-0000-4000-8000-000000000041';
select public.t_try('submit without Manager on shift', $q$update production_logs set status = 'Submitted' where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('submit with a safety problem and no photo', $q$update production_logs set status = 'Submitted', manager_on_shift = 'M', problems = '[{"category":"safety","text":"Wall slip"}]' where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('submit a complete log', $q$update production_logs set status = 'Submitted', manager_on_shift = 'M' where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('Manager closes before the Engineer checks', $q$update production_logs set status = 'Closed' where id = '00000000-0000-4000-8000-000000000041'$q$);
reset role; select public.t_act('HSE'); set local role authenticated;
update production_logs set status = 'Checked' where id = '00000000-0000-4000-8000-000000000041';
insert into t_results (test, outcome) select 'HSE tries to check volumes: status after', status from production_logs where id = '00000000-0000-4000-8000-000000000041';
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer checks volumes', $q$update production_logs set status = 'Checked' where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('Engineer closes the log', $q$update production_logs set status = 'Closed' where id = '00000000-0000-4000-8000-000000000041'$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager closes (washed 0, has downtime)', $q$update production_logs set status = 'Closed' where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('edit the closed log', $q$update production_logs set plant_runtime_hrs = 1 where id = '00000000-0000-4000-8000-000000000041'$q$);
select public.t_try('99 plant hours on a shift log', $q$insert into production_logs (date, shift, plant_runtime_hrs) values ('2020-01-05', 'Day', 99)$q$);
select public.t_try('second log for the same date and shift', $q$insert into production_logs (date, shift) values ('2020-01-02', 'Day')$q$);
-- below target, no downtime
insert into production_logs (id, date, shift, plant_runtime_hrs, manager_on_shift, status)
values ('00000000-0000-4000-8000-000000000042', '2020-01-03', 'Day', 10, 'M', 'Submitted');
update production_logs set status = 'Checked' where id = '00000000-0000-4000-8000-000000000042';
select public.t_try('close when 40 m3 washed vs 500 m3 shift target, no downtime or reason', $q$update production_logs set status = 'Closed' where id = '00000000-0000-4000-8000-000000000042'$q$);
select public.t_try('close with a below-target reason', $q$update production_logs set status = 'Closed', below_target_reason = 'Feed hopper blocked, slow feed all shift' where id = '00000000-0000-4000-8000-000000000042'$q$);
insert into t_results (test, outcome) select 'closed log feeds the daily figures', date || ' ' || shift || ' ' || status || ', washed ' || shift_washed_m3(date, shift) || ' m3, closed by ' || closed_by from production_logs where id = '00000000-0000-4000-8000-000000000042';

-- Handover
select public.t_try('handover with the same person out and in', $q$insert into shift_handovers (date, shift, outgoing_supervisor_id, incoming_supervisor_id)
  values ('2020-01-02', 'Day', (select v from t_ctx where k = 'e1'), (select v from t_ctx where k = 'e1'))$q$);
select public.t_try('handover signed with no people', $q$insert into shift_handovers (date, shift, signatures) values ('2020-01-02', 'Day', '{"outgoing":"x","incoming":"y"}')$q$);
select public.t_try('handover submitted without signatures', $q$insert into shift_handovers (date, shift, outgoing_supervisor_id, incoming_supervisor_id, submitted)
  values ('2020-01-02', 'Day', (select v from t_ctx where k = 'e1'), (select v from t_ctx where k = 'e2'), true)$q$);
insert into shift_handovers (id, date, shift, outgoing_supervisor_id, incoming_supervisor_id, plant_status, cleanup_due)
values ('00000000-0000-4000-8000-000000000043', '2020-01-02', 'Day', (select v from t_ctx where k = 'e1'), (select v from t_ctx where k = 'e2'), 'Running', true);
insert into handover_actions (handover_id, action) values ('00000000-0000-4000-8000-000000000043', 'TEST: fix pump seal');
select public.t_try('both sign', $q$update shift_handovers set signatures = '{"outgoing":"sig-a","incoming":"sig-b"}' where id = '00000000-0000-4000-8000-000000000043'$q$);
insert into t_results (test, outcome) select 'handover after both sign', 'locked ' || locked || ', submitted ' || submitted from shift_handovers where id = '00000000-0000-4000-8000-000000000043';
select public.t_try('edit the locked handover', $q$update shift_handovers set plant_status = 'Stopped' where id = '00000000-0000-4000-8000-000000000043'$q$);
select public.t_try('mark action done with no comment', $q$select handover_action_done((select id from handover_actions where action = 'TEST: fix pump seal'), ' ')$q$);
select public.t_try('mark action done with comment', $q$select handover_action_done((select id from handover_actions where action = 'TEST: fix pump seal'), 'Seal replaced on night shift')$q$);
insert into t_results (test, outcome) select 'action status', status || ' by ' || done_by from handover_actions where action = 'TEST: fix pump seal';

reset role;
drop function public.t_act(text); drop function public.t_try(text, text);
do $$ begin
  raise exception E'STEP 4 TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
