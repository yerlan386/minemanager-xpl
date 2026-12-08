-- Permission and number-check tests for v1_step1_roles_audit.sql (gold rows use the step 3 tables).
-- Runs inside a transaction and rolls back: nothing is kept.
-- Paste after the script (or alone once it is applied), wrapped in begin; ... rollback;
create temp table t_results (n serial, test text, outcome text);
grant all on t_results to authenticated;
grant usage on sequence t_results_n_seq to authenticated;

-- one gold record and one production log to look at
insert into goldroom_cleanups (id, date, goldroom_person, witness, cleaned_gold_g)
values ('00000000-0000-0000-0000-00000000aaaa', current_date - 1, 'test person', 'test witness', 1.5);

create temp table t_ids as select role, (array_agg(id))[1] as id from user_profiles where active group by role;
grant select on t_ids to authenticated;

-- 1. gold visibility
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Engineer'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees gold rows', count(*)::text from goldroom_cleanups;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'HR'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'HR sees gold rows', count(*)::text from goldroom_cleanups;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Finance'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Finance sees gold rows', count(*)::text from goldroom_cleanups;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Goldroom'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Goldroom sees gold rows', count(*)::text from goldroom_cleanups;

-- 2. gold entry by the wrong role
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Engineer'), true);
set local role authenticated;
do $$ begin
  insert into goldroom_cleanups (date, cleaned_gold_g) values (current_date, 1);
  insert into t_results (test, outcome) values ('Engineer creates gold record', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Engineer creates gold record', 'rejected: ' || sqlerrm);
end $$;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Finance'), true);
set local role authenticated;
do $$ begin
  insert into goldroom_cleanups (date, cleaned_gold_g) values (current_date, 1);
  insert into t_results (test, outcome) values ('Finance creates gold record', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Finance creates gold record', 'rejected: ' || sqlerrm);
end $$;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Goldroom'), true);
set local role authenticated;
do $$ begin
  insert into goldroom_cleanups (date, cleaned_gold_g) values (current_date, -2);
  insert into t_results (test, outcome) values ('Goldroom negative weight', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Goldroom negative weight', 'rejected: ' || sqlerrm);
end $$;

-- 3. pay data
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Engineer'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees employee pay rows', count(*)::text from employees;
insert into t_results (test, outcome) select 'Engineer sees staff names (pick-lists)', count(*)::text from staff_directory;
insert into t_results (test, outcome) select 'Engineer sees payroll rows', count(*)::text from payroll;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'HR'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'HR sees employee rows', count(*)::text from employees;

-- 4. user management
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Engineer'), true);
set local role authenticated;
do $$ begin
  perform * from admin_list_users();
  insert into t_results (test, outcome) values ('Engineer lists users', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Engineer lists users', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  update user_profiles set role = 'Manager' where id = auth.uid();
  insert into t_results (test, outcome) select 'Engineer promotes self', case when get_my_role() = 'Manager' then 'ALLOWED (bad)' else 'no rows changed' end;
exception when others then
  insert into t_results (test, outcome) values ('Engineer promotes self', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  perform admin_create_user('x@example.com', 'X', 'Manager');
  insert into t_results (test, outcome) values ('Engineer creates user', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Engineer creates user', 'rejected: ' || sqlerrm);
end $$;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Manager'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Manager lists users', count(*)::text from admin_list_users();
do $$ begin
  perform admin_create_user('test.hse@example.com', 'Test HSE', 'Owner');
  insert into t_results (test, outcome) values ('Manager creates user with role Owner', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('Manager creates user with role Owner', 'rejected: ' || sqlerrm);
end $$;
do $$ declare v uuid; begin
  v := admin_create_user('test.hse@example.com', 'Test HSE', 'HSE');
  insert into t_results (test, outcome) values ('Manager creates HSE user', 'ok');
end $$;
reset role;
insert into t_ids select 'HSE', id from user_profiles where role = 'HSE' limit 1;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'HSE'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'HSE role resolves', coalesce(get_my_role(), 'none');
insert into t_results (test, outcome) select 'HSE sees gold rows', count(*)::text from goldroom_cleanups;
insert into t_results (test, outcome) select 'HSE sees production logs table', count(*)::text || ' rows (allowed)' from production_logs;

-- 5. number checks
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Manager'), true);
set local role authenticated;
do $$ begin
  insert into production_logs (date, shift, plant_runtime_hrs) values (current_date - 1, 'Day', 99);
  insert into t_results (test, outcome) values ('99 plant hours', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('99 plant hours', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into production_logs (date, shift, ore_processed) values (current_date - 1, 'Night', -5);
  insert into t_results (test, outcome) values ('negative ore', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('negative ore', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into production_logs (date, shift, plant_runtime_hrs) values (current_date + 5, 'Day', 10);
  insert into t_results (test, outcome) values ('future date', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('future date', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into equipment_daily_log (id, date, equipment_id, day_hours, night_hours)
  values (gen_random_uuid(), current_date - 1, (select id from equipment limit 1), 20, 20);
  insert into t_results (test, outcome) values ('20 day + 20 night machine hours', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('20 day + 20 night machine hours', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into shift_handovers (date, shift, outgoing_supervisor_id, incoming_supervisor_id, submitted)
  values (current_date - 1, 'Day', 'e003', 'e003', false);
  insert into t_results (test, outcome) values ('handover same person twice', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('handover same person twice', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into incidents (date, type, severity, status) values (current_date - 1, 'Incident', 'Low', 'Closed');
  insert into t_results (test, outcome) values ('incident created Closed', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('incident created Closed', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into production_logs (date, shift, plant_runtime_hrs, downtime_entries) values (current_date - 2, 'Day', 10, '[{"start_time":"08:00","end_time":"07:00","reason":"Mechanical"}]');
  insert into t_results (test, outcome) values ('downtime end before start', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('downtime end before start', 'rejected: ' || sqlerrm);
end $$;
do $$ begin
  insert into production_logs (date, shift, plant_runtime_hrs, downtime_entries) values (current_date - 2, 'Day', 11, '[{"start_time":"08:00","end_time":"10:00","reason":"Mechanical"}]');
  insert into t_results (test, outcome) values ('11 h run + 2 h downtime in 12 h shift', 'ALLOWED (bad)');
exception when others then
  insert into t_results (test, outcome) values ('11 h run + 2 h downtime in 12 h shift', 'rejected: ' || sqlerrm);
end $$;
insert into production_logs (date, shift, plant_runtime_hrs, ore_processed) values (current_date - 3, 'Day', 10.5, 120);
insert into t_results (test, outcome) values ('valid production log saves', 'ok');

-- 6. audit
insert into t_results (test, outcome) select 'Manager sees audit rows', count(*)::text from audit_log;
do $$ begin
  delete from audit_log;
  insert into t_results (test, outcome) values ('Manager deletes audit history', case when (select count(*) from audit_log) = 0 then 'ALLOWED (bad)' else 'no rows removed' end);
exception when others then
  insert into t_results (test, outcome) values ('Manager deletes audit history', 'rejected: ' || sqlerrm);
end $$;
reset role;
select set_config('request.jwt.claims', (select json_build_object('sub', id, 'role', 'authenticated')::text from t_ids where role = 'Engineer'), true);
set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees audit rows', count(*)::text from audit_log;

reset role;
-- show the results, then undo everything (the error rolls the transaction back)
do $$ begin
  raise exception E'TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
