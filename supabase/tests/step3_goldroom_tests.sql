-- Goldroom chain tests for v1_step3_goldroom.sql.
-- Run wrapped in begin; ... rollback;  The final error shows the results and undoes everything.
create temp table t_results (n serial, test text, outcome text);
grant all on t_results to authenticated;
grant usage on sequence t_results_n_seq to authenticated;
create temp table t_ids as select role, (array_agg(id))[1] as id from user_profiles where active group by role;
grant select on t_ids to authenticated;
create temp table t_ctx (k text primary key, v uuid);
grant all on t_ctx to authenticated;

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

-- Setup as Manager: a block with expected grade 2 g/m3, a scale, 100 m3 washed
select public.t_act('Manager');
set local role authenticated;
insert into mine_blocks (name) values ('TEST-B1');
insert into t_ctx select 'block', id from mine_blocks where name = 'TEST-B1';
insert into mine_block_grades (block_id, expected_grade_g_m3) select v, 2 from t_ctx where k = 'block';
insert into gold_scales (name, last_calibrated) values ('TEST scale', current_date - 5);
insert into t_ctx select 'scale', id from gold_scales where name = 'TEST scale';
insert into production_logs (date, shift, plant_runtime_hrs, ore_processed, gravel_washed_m3, block_id)
select current_date - 2, 'Night', 10, 100, 100, v from t_ctx where k = 'block';

-- Goldroom: draft clean-up
reset role; select public.t_act('Goldroom'); set local role authenticated;
insert into goldroom_cleanups (date, block_id, goldroom_person, witness, wet_concentrate_g, dried_concentrate_g, cleaned_gold_g,
                               scale_id, container_no, seal_no)
select current_date - 1, (select v from t_ctx where k = 'block'), 'Person A', 'Person B', 900, 600, 120,
       (select v from t_ctx where k = 'scale'), 'TC-1', 'TS-1';
insert into t_ctx select 'c1', id from goldroom_cleanups where container_no = 'TC-1';
insert into t_results (test, outcome)
select 'live grade and variance (120 g / 100 m3 vs 2 g/m3)', recovered_grade_g_m3 || ' g/m3, ' || variance_pct || '%, review ' || review_needed
from goldroom_cleanups where container_no = 'TC-1';
select public.t_try('close clean-up without photos or signatures',
  $q$update goldroom_cleanups set status = 'Closed' where container_no = 'TC-1'$q$);
update goldroom_cleanups set photos = '{"mats":["t/1.jpg"],"concentrate":["t/2.jpg"],"scale":["t/3.jpg"]}',
  signatures = '{"person":{"name":"Person A"},"witness":{"name":"Person B"}}' where container_no = 'TC-1';
select public.t_try('close clean-up with -40% variance and no comment',
  $q$update goldroom_cleanups set status = 'Closed' where container_no = 'TC-1'$q$);
update goldroom_cleanups set variance_comment = 'Rich gravel pocket' where container_no = 'TC-1';
select public.t_try('close clean-up with everything', $q$update goldroom_cleanups set status = 'Closed' where container_no = 'TC-1'$q$);
insert into t_results (test, outcome) select 'container in safe register', kind || ' ' || number || ' ' || status || ' ' || weight_g || ' g' from gold_items where number = 'TC-1';
insert into t_results (test, outcome) select 'custody records for clean-up', count(*)::text from goldroom_custody c join gold_items i on i.id = c.item_id where i.number = 'TC-1';
insert into t_ctx select 'i1', id from gold_items where number = 'TC-1';
select public.t_try('edit a closed clean-up', $q$update goldroom_cleanups set cleaned_gold_g = 1 where container_no = 'TC-1'$q$);
insert into t_results (test, outcome) select 'cleaned gold after the edit attempt (must stay 120)', cleaned_gold_g::text from goldroom_cleanups where container_no = 'TC-1';
select public.t_try('delete a clean-up', $q$delete from goldroom_cleanups where container_no = 'TC-1'$q$);
insert into t_results (test, outcome) select 'clean-up still there after delete', count(*)::text from goldroom_cleanups where container_no = 'TC-1';
select public.t_try('same person and witness', $q$insert into goldroom_cleanups (goldroom_person, witness) values ('X', 'x')$q$);
select public.t_try('negative cleaned gold', $q$insert into goldroom_cleanups (cleaned_gold_g) values (-1)$q$);
select public.t_try('future clean-up date', $q$insert into goldroom_cleanups (date) values (current_date + 2)$q$);
select public.t_try('create clean-up already Closed', $q$insert into goldroom_cleanups (status) values ('Closed')$q$);

-- second clean-up reusing the seal
insert into goldroom_cleanups (date, block_id, goldroom_person, witness, wet_concentrate_g, dried_concentrate_g, cleaned_gold_g, scale_id,
                               container_no, seal_no, photos, signatures)
select current_date, (select v from t_ctx where k = 'block'), 'Person A', 'Person B', 10, 8, 5, (select v from t_ctx where k = 'scale'),
       'TC-2', 'TS-2', '{"mats":["a"],"concentrate":["b"],"scale":["c"]}', '{"person":{},"witness":{}}';
select public.t_try('reuse an old seal number', $q$update goldroom_cleanups set seal_no = 'TS-1' where container_no = 'TC-2'$q$);
update goldroom_cleanups set status = 'Closed' where container_no = 'TC-2';
insert into t_ctx select 'i2', id from gold_items where number = 'TC-2';

-- who can see or write gold
reset role; select public.t_act('Engineer'); set local role authenticated;
insert into t_results (test, outcome) select 'Engineer sees gold items', count(*)::text from gold_items;
insert into t_results (test, outcome) select 'Engineer sees expected grade', count(*)::text from mine_block_grades;
reset role; select public.t_act('HR'); set local role authenticated;
insert into t_results (test, outcome) select 'HR sees custody records', count(*)::text from goldroom_custody;
reset role; select public.t_act('Finance'); set local role authenticated;
insert into t_results (test, outcome) select 'Finance sees gold items', count(*)::text from gold_items;
select public.t_try('Finance creates a clean-up', $q$insert into goldroom_cleanups (goldroom_person) values ('F')$q$);
select public.t_try('Finance moves gold', format($q$select gold_move(%L, 'In transit', 'TS-1', 120, 'A', 'B', null, '{}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));
select public.t_try('Finance types into the safe register', $q$insert into gold_items (kind, number, weight_g, status) values ('Bar', 'FAKE', 1000, 'In safe')$q$);

-- custody movements
reset role; select public.t_act('Goldroom'); set local role authenticated;
select public.t_try('move with same from and to person', format($q$select gold_move(%L, 'In transit', 'TS-1', 120, 'Person A', 'person a', null,
  '{"vehicle":"V","driver":"D","escort":"E","destination":"Harare"}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));
select public.t_try('move with a seal that does not match', format($q$select gold_move(%L, 'In transit', 'TS-9', 150, 'Person A', 'Driver D', null,
  '{"vehicle":"V","driver":"D","escort":"E","destination":"Harare"}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));
select public.t_try('transport without escort', format($q$select gold_move(%L, 'In transit', 'TS-1', 120, 'Person A', 'Driver D', null,
  '{"vehicle":"V","driver":"D","destination":"Harare"}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));
select public.t_try('move container 1 into transport', format($q$select gold_move(%L, 'In transit', 'TS-1', 120, 'Person A', 'Driver D', 'Gate',
  '{"vehicle":"V","driver":"D","escort":"E","destination":"Harare"}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));
select public.t_try('move container 1 back to safe', format($q$select gold_move(%L, 'In safe', 'TS-1', 120, 'Driver D', 'Person A', 'Safe',
  '{}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i1')));

-- seal problem on container 2: hold, incident, Manager clears
select public.t_try('report broken seal on container 2', format($q$select gold_report_seal_problem(%L, '', 'Seal cut')$q$, (select v from t_ctx where k = 'i2')));
select public.t_try('move container 2 while on hold', format($q$select gold_move(%L, 'In transit', 'TS-2', 5, 'Person A', 'Driver D', null,
  '{"vehicle":"V","driver":"D","escort":"E","destination":"Harare"}', '{"from":{},"to":{}}')$q$, (select v from t_ctx where k = 'i2')));
select public.t_try('Goldroom clears the hold', format($q$select gold_clear_seal_hold(%L, 'TS-3', 5, 'ok')$q$, (select v from t_ctx where k = 'i2')));
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager clears the hold with new seal', format($q$select gold_clear_seal_hold(%L, 'TS-3', 5, 'Re-weighed, matches')$q$, (select v from t_ctx where k = 'i2')));

-- pour both containers into a bar
reset role; select public.t_act('Goldroom'); set local role authenticated;
insert into goldroom_pours (date_of_pour, container_ids, bar_number, bar_seal_no, poured_by, witness, photos, signatures)
select current_date, array[(select v from t_ctx where k = 'i1'), (select v from t_ctx where k = 'i2')], 'TBAR-1', 'TS-4', 'Person A', 'Person B',
       '{"scale":["s"],"bar":["b"]}', '{"person":{},"witness":{}}';
select public.t_try('pour bar heavier than input (125 g in, 130 g out)', $q$update goldroom_pours set bar_weight_g = 130, status = 'Closed' where bar_number = 'TBAR-1'$q$);
select public.t_try('pour loss without a reason', $q$update goldroom_pours set bar_weight_g = 120, status = 'Closed' where bar_number = 'TBAR-1'$q$);
select public.t_try('pour with loss explained', $q$update goldroom_pours set bar_weight_g = 120, loss_reason = 'Slag', status = 'Closed' where bar_number = 'TBAR-1'$q$);
insert into t_results (test, outcome) select 'after pour', string_agg(number || '=' || status, ', ' order by number) from gold_items where number in ('TC-1', 'TC-2', 'TBAR-1');
insert into t_ctx select 'bar', id from gold_items where number = 'TBAR-1';

-- sale
insert into gold_sales (buyer, item_ids, price_per_g, fees) select 'TEST buyer', array[(select v from t_ctx where k = 'i1')], 100, 10;
select public.t_try('sell a container that was poured', $q$update gold_sales set status = 'Closed' where buyer = 'TEST buyer'$q$);
update gold_sales set item_ids = array[(select v from t_ctx where k = 'bar')] where buyer = 'TEST buyer';
select public.t_try('sell the bar', $q$update gold_sales set status = 'Closed' where buyer = 'TEST buyer'$q$);
insert into t_results (test, outcome) select 'sale total (120 g x $100 - $10)', total_amount::text from gold_sales where buyer = 'TEST buyer';
insert into gold_sales (buyer, item_ids, price_per_g) select 'TEST buyer 2', array[(select v from t_ctx where k = 'bar')], 100;
select public.t_try('sell the same bar twice', $q$update gold_sales set status = 'Closed' where buyer = 'TEST buyer 2'$q$);
select public.t_try('Goldroom records payment', format($q$select gold_record_payment(%L, 11990, current_date, 'INC-1')$q$, (select id from gold_sales where buyer = 'TEST buyer')));
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance records payment', format($q$select gold_record_payment(%L, 11990, current_date, 'INC-1')$q$, (select id from gold_sales where buyer = 'TEST buyer')));

-- reconciliation for this month: 125 recovered = 120 sold + 5 pour loss
select public.t_try('reconcile this month', $q$select gold_reconcile(current_date)$q$);
insert into t_results (test, outcome) select 'reconciliation', 'recovered ' || recovered_g || ', sold ' || sold_g || ', safe ' || closing_g
  || ', losses ' || losses_g || ', difference ' || difference_g from gold_reconciliations where month = date_trunc('month', current_date)::date;
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves before Goldroom and Finance sign', format($q$select gold_recon_sign(%L)$q$, (select id from gold_reconciliations where month = date_trunc('month', current_date)::date)));
reset role; select public.t_act('Goldroom'); set local role authenticated;
select public.t_try('Goldroom signs', format($q$select gold_recon_sign(%L)$q$, (select id from gold_reconciliations where month = date_trunc('month', current_date)::date)));
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance signs', format($q$select gold_recon_sign(%L)$q$, (select id from gold_reconciliations where month = date_trunc('month', current_date)::date)));
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves the pour loss', format($q$select gold_recon_sign(%L)$q$, (select id from gold_reconciliations where month = date_trunc('month', current_date)::date)));
insert into t_results (test, outcome) select 'reconciliation status', status from gold_reconciliations where month = date_trunc('month', current_date)::date;

reset role;
drop function public.t_act(text); drop function public.t_try(text, text);
do $$ begin
  raise exception E'GOLD TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
