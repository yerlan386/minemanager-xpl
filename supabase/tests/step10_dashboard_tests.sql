-- Dashboard, alerts and report tests for v1_step10_dashboard.sql.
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
create or replace function public.t_val(p_test text, p_sql text) returns void language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  insert into t_results (test, outcome) values (p_test, coalesce(v, '(none)'));
exception when others then
  insert into t_results (test, outcome) values (p_test, 'rejected: ' || sqlerrm);
end $$;

-- Fixtures (as the database owner, triggers off so the dates can be set in the past)
alter table goldroom_cleanups disable trigger user;
alter table equipment disable trigger user;
alter table training_records disable trigger user;
insert into equipment (id, type, ownership, status, down_since) values ('TEST-DN', 'Excavator', 'Owned', 'Down', now() - interval '30 hours');
insert into goldroom_cleanups (id, date, cleaned_gold_g, expected_gold_g, variance_pct, status)
values ('00000000-0000-0000-0000-00000000c1a1', current_date - 1, 60, 100, -40, 'Closed');
insert into training_records (employee_id, kind, title, expiry_date) select v, 'Medical', 'Fitness to work', current_date + 5 from t_ctx where k = 'e1';
insert into training_records (employee_id, kind, machine_type, title, expiry_date) select v, 'Machine licence', 'Dozer', 'Dozer ticket', current_date + 20 from t_ctx where k = 'e2';
alter table goldroom_cleanups enable trigger user;
alter table equipment enable trigger user;
alter table training_records enable trigger user;
grant execute on function public.t_val(text, text) to authenticated;

-- Machine down over 24 hours: red, for Manager and Engineer, not Goldroom
select public.t_act('Engineer'); set local role authenticated;
select public.t_val('Engineer: machine down alert', $q$select level || ': ' || message from alerts_now() where key like 'machine-down-TEST-DN%'$q$);
select public.t_val('Engineer: any alert mentions gold grams, grade or safe', $q$select coalesce(string_agg(message, ' | '), 'none') from alerts_now() where message ~* '(grade|safe| g\b|gold adjustment|seal)'$q$);
select public.t_val('Engineer: medical expiry hidden', $q$select count(*)::text from alerts_now() where message ilike '%Medical%'$q$);
select public.t_val('Engineer: dozer licence due (amber)', $q$select level from alerts_now() where message ilike '%Machine licence Dozer%'$q$);
select public.t_try('Engineer calls alerts_all directly', $q$select * from alerts_all()$q$);
select public.t_try('Engineer closes the gold variance alert', $q$select close_alert('gold-variance-00000000-0000-0000-0000-00000000c1a1', 'checked it')$q$);
select public.t_val('Engineer daily report has a gold section', $q$select (daily_report(current_date - 1) ? 'gold')::text$q$);
select public.t_val('Engineer daily report has field cash', $q$select (daily_report(current_date - 1) ? 'cash_spent')::text$q$);
select public.t_val('Engineer dashboard cards', $q$select string_agg(c->>'label', ', ') from jsonb_array_elements(dashboard_cards()) c$q$);
select public.t_val('Engineer weekly summary has costs', $q$select (period_summary(current_date - 7, current_date) ? 'costs')::text$q$);
reset role;

select public.t_act('Goldroom'); set local role authenticated;
select public.t_val('Goldroom: machine down alert', $q$select count(*)::text from alerts_now() where key like 'machine-down-TEST-DN%'$q$);
select public.t_val('Goldroom: variance alert', $q$select level || ': ' || message from alerts_now() where key like 'gold-variance-%c1a1'$q$);
select public.t_val('Goldroom dashboard cards', $q$select string_agg((c->>'label') || '=' || (c->>'value'), ', ') from jsonb_array_elements(dashboard_cards()) c$q$);
select public.t_val('Goldroom daily report has gold', $q$select (daily_report(current_date - 1) -> 'gold' -> 'cleanups' -> 0 ->> 'cleaned_g')$q$);
reset role;

select public.t_act('Finance'); set local role authenticated;
select public.t_val('Finance: variance alert', $q$select level from alerts_now() where key like 'gold-variance-%c1a1'$q$);
select public.t_val('Finance weekly summary has costs', $q$select (period_summary(current_date - 7, current_date) ? 'costs')::text$q$);
select public.t_try('Finance weekly summary with end before start', $q$select period_summary(current_date, current_date - 7)$q$);
reset role;

select public.t_act('HSE'); set local role authenticated;
select public.t_val('HSE: medical expiry hidden', $q$select count(*)::text from alerts_now() where message ilike '%Medical%'$q$);
select public.t_val('HSE dashboard cards', $q$select string_agg(c->>'label', ', ') from jsonb_array_elements(dashboard_cards()) c$q$);
reset role;

select public.t_act('HR'); set local role authenticated;
select public.t_val('HR: medical expiry alert (red at 7 days)', $q$select level from alerts_now() where message ilike '%Medical%'$q$);
select public.t_val('HR: machine down alert', $q$select count(*)::text from alerts_now() where key like 'machine-down-TEST-DN%'$q$);
select public.t_val('HR dashboard cards', $q$select string_agg(c->>'label', ', ') from jsonb_array_elements(dashboard_cards()) c$q$);
reset role;

select public.t_act('Manager'); set local role authenticated;
select public.t_val('Manager: machines down card', $q$select (c->>'value') || ' (' || coalesce(c->>'sub', '') || ')' from jsonb_array_elements(dashboard_cards()) c where c->>'label' = 'Machines down'$q$);
select public.t_try('Manager closes the machine alert with no reason', $q$select close_alert((select key from alerts_now() where key like 'machine-down-TEST-DN%'), '')$q$);
select public.t_try('Manager closes the machine alert with a reason', $q$select close_alert((select key from alerts_now() where key like 'machine-down-TEST-DN%'), 'Hired replacement on site; repair waits for parts')$q$);
select public.t_val('machine alert after closing', $q$select count(*)::text from alerts_now() where key like 'machine-down-TEST-DN%'$q$);
select public.t_val('closure recorded with name and reason', $q$select closed_by || ': ' || reason from alert_closures where key like 'machine-down-TEST-DN%'$q$);
select public.t_try('Manager writes alert_closures directly', $q$insert into alert_closures (key, reason) values ('x', 'direct write')$q$);
select public.t_val('Manager daily report sections', $q$select string_agg(k, ', ' order by k) from jsonb_object_keys(daily_report(current_date - 1)) k$q$);
reset role;

drop function public.t_act(text); drop function public.t_try(text, text); drop function public.t_val(text, text);
do $$ begin
  raise exception E'STEP 10 TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
