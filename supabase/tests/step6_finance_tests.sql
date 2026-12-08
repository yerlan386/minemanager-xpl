-- Finance, field cash, stores and purchasing tests for v1_step6_finance.sql.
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
create or replace function public.t_val(p_k text) returns text language sql as $$ select v from t_ctx where k = p_k $$;

-- ===== Field cash =====
select public.t_act('Manager'); set local role authenticated;
insert into cash_floats (holder, limit_amount, opening_balance, opened_on) values ('TEST site cash', 500, 300, '2020-01-01');
insert into t_ctx select 'float', id from cash_floats where holder = 'TEST site cash';
select public.t_try('$25 expense without a receipt', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose) values (t_val('float')::uuid, '2020-01-10', 25, 'transport', 'TEST Bus Co', 'Bus fare')$q$);
select public.t_try('$15 expense, no receipt, no reason', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose) values (t_val('float')::uuid, '2020-01-10', 15, 'transport', 'TEST Bus Co', 'Bus fare')$q$);
select public.t_try('$15 expense, no receipt, reason given', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, no_receipt_reason) values (t_val('float')::uuid, '2020-01-10', 15, 'transport', 'TEST Bus Co', 'Bus fare', 'Rural bus, no tickets')$q$);
select public.t_try('same $15, same supplier, same day again', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, no_receipt_reason) values (t_val('float')::uuid, '2020-01-10', 15, 'transport', 'TEST Bus Co', 'Bus fare', 'Rural bus')$q$);
select public.t_try('$25 expense with receipt photo', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-11', 25, 'spares', 'TEST Hardware', 'Bolts', 'r/1.jpg')$q$);
select public.t_try('ZiG 2600 expense without exchange rate', $q$insert into cash_expenses (float_id, date, currency, original_amount, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-12', 'ZiG', 2600, 'camp', 'TEST Market', 'Food', 'r/2.jpg')$q$);
select public.t_try('ZiG 2600 expense at 26 ZiG per USD', $q$insert into cash_expenses (float_id, date, currency, original_amount, exchange_rate, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-12', 'ZiG', 2600, 26, 'camp', 'TEST Market', 'Food', 'r/2.jpg')$q$);
insert into t_results (test, outcome) select 'ZiG expense stored as', '$' || amount || ' (ZiG ' || original_amount || ' at ' || exchange_rate || ', rate set by ' || coalesce(rate_set_by, '?') || ')' from cash_expenses where supplier = 'TEST Market';
select public.t_try('$500 expense (float has less)', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-13', 500, 'spares', 'TEST Hardware', 'Pump', 'r/3.jpg')$q$);
insert into t_results (test, outcome) select 'float balance', '$' || balance || ' (opening $300 - $15 - $25 - $100)' from cash_float_position where holder = 'TEST site cash';
reset role; select public.t_act('HR'); set local role authenticated;
select public.t_try('HR enters field cash', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-13', 5, 'other', 'TEST X', 'Y', 'r.jpg')$q$);
insert into t_results (test, outcome) select 'HR can see cash floats', count(*)::text from cash_floats;
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager checks own expense', $q$update cash_expenses set status = 'Checked' where supplier = 'TEST Hardware'$q$);
select public.t_try('Manager asks for $150 replenishment', $q$insert into cash_replenishments (float_id, amount) values (t_val('float')::uuid, 150)$q$);
select public.t_try('Manager asks for $400 (above $500 limit)', $q$insert into cash_replenishments (float_id, amount) values (t_val('float')::uuid, 400)$q$);
insert into t_results (test, outcome) select 'replenishment shows', 'balance $' || balance_at_request || ', unchecked expenses ' || unchecked_count from cash_replenishments where amount = 150;
select public.t_try('Manager approves own replenishment', $q$update cash_replenishments set status = 'Approved' where amount = 150$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance approves with expenses unchecked', $q$update cash_replenishments set status = 'Approved' where amount = 150$q$);
select public.t_try('Finance queries an expense without a note', $q$update cash_expenses set status = 'Queried' where supplier = 'TEST Market'$q$);
select public.t_try('Finance checks the 3 expenses', $q$update cash_expenses set status = 'Checked' where float_id = t_val('float')::uuid$q$);
select public.t_try('change a checked expense', $q$update cash_expenses set original_amount = 1 where supplier = 'TEST Hardware'$q$);
select public.t_try('Finance approves replenishment', $q$update cash_replenishments set status = 'Approved' where amount = 150$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager marks cash received', $q$update cash_replenishments set status = 'Received' where amount = 150$q$);
select public.t_try('count $150 with no explanation', $q$insert into cash_counts (float_id, date, cash_counted) values (t_val('float')::uuid, '2020-01-20', 150)$q$);
select public.t_try('count $150 with explanation', $q$insert into cash_counts (float_id, date, cash_counted, explanation) values (t_val('float')::uuid, '2020-01-20', 150, 'Driver still holds $10 change from fuel run')$q$);
insert into t_results (test, outcome) select 'cash count', 'expected $' || expected || ', counted $' || cash_counted || ', difference $' || difference from cash_counts where float_id = t_val('float')::uuid;

-- ===== Stores =====
reset role; select public.t_act('Engineer'); set local role authenticated;
insert into store_items (name, unit, min_stock, last_price) values ('TEST bolts M16', 'each', 5, 2);
insert into t_ctx select 'item', id from store_items where name = 'TEST bolts M16';
select public.t_try('opening stock 10', $q$insert into store_movements (item_id, date, kind, qty, reason, person) values (t_val('item')::uuid, '2020-01-02', 'Opening', 10, 'Opening', 'Engineer')$q$);
select public.t_try('issue 4 with no person', $q$insert into store_movements (item_id, date, kind, qty, reason) values (t_val('item')::uuid, '2020-01-05', 'Issued', 4, 'Screen repair')$q$);
select public.t_try('issue 20 (only 10 in stock)', $q$insert into store_movements (item_id, date, kind, qty, person, reason) values (t_val('item')::uuid, '2020-01-05', 'Issued', 20, 'Fitter', 'Screen repair')$q$);
select public.t_try('issue 6 to Fitter for screen repair', $q$insert into store_movements (item_id, date, kind, qty, person, reason) values (t_val('item')::uuid, '2020-01-05', 'Issued', 6, 'Fitter', 'Screen repair')$q$);
insert into t_results (test, outcome) select 'stock after issue', current_stock || ' ' || unit || ' (min ' || min_stock || ')' from store_items where id = t_val('item')::uuid;
insert into t_results (test, outcome) select 'automatic purchase request', 'No. ' || number || ': ' || item || ' x ' || qty || ', ' || reason || ', status ' || status from purchase_requests where store_item_id = t_val('item')::uuid;
select public.t_try('change a stock movement', $q$update store_movements set qty = 1 where item_id = t_val('item')::uuid and kind = 'Issued'$q$);
insert into t_results (test, outcome) select 'issued qty after the change attempt (no update permission)', qty::text from store_movements where item_id = t_val('item')::uuid and kind = 'Issued';
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance issues stock', $q$insert into store_movements (item_id, date, kind, qty, person, reason) values (t_val('item')::uuid, '2020-01-05', 'Issued', 1, 'X', 'Y')$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer counts 3 (system 4)', $q$insert into store_counts (month, item_id, counted_qty) values ('2020-01-01', t_val('item')::uuid, 3)$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance signs with no explanation', $q$update store_counts set signed_by = 'x' where item_id = t_val('item')::uuid$q$);
select public.t_try('Finance writes the explanation', $q$update store_counts set explanation = 'lost' where item_id = t_val('item')::uuid$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer explains', $q$update store_counts set explanation = 'One bolt used on the pump, not booked' where item_id = t_val('item')::uuid$q$);
select public.t_try('Engineer signs it off', $q$update store_counts set signed_by = 'x' where item_id = t_val('item')::uuid$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance signs it off', $q$update store_counts set signed_by = 'x' where item_id = t_val('item')::uuid$q$);
insert into t_results (test, outcome) select 'stock after signed count', current_stock::text from store_items where id = t_val('item')::uuid;

-- ===== Purchasing =====
reset role; select public.t_act('HSE'); set local role authenticated;
select public.t_try('HSE requests 10 gloves at $15', $q$insert into purchase_requests (item, qty, est_price, reason, category) values ('TEST gloves', 10, 15, 'PPE for wash plant', 'other')$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
insert into purchase_requests (item, qty, est_price, reason, urgency, category) values ('TEST water pump', 1, 1000, 'Pit dewatering', 'Urgent', 'spares');
insert into purchase_requests (item, qty, est_price, reason, category) values ('TEST screen deck', 1, 6000, 'Plant screen worn', 'spares');
select public.t_try('Engineer sets own request to Approved', $q$update purchase_requests set status = 'Approved' where item = 'TEST water pump'$q$);
select public.t_try('Engineer approves via the button', $q$select purchase_decide((select id from purchase_requests where item = 'TEST gloves'), 'approve')$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
insert into purchase_requests (item, qty, est_price, reason, category) values ('TEST printer paper', 2, 10, 'Office', 'other');
select public.t_try('Finance approves own request', $q$select purchase_decide((select id from purchase_requests where item = 'TEST printer paper'), 'approve')$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves $150 gloves', $q$select purchase_decide((select id from purchase_requests where item = 'TEST gloves'), 'approve')$q$);
select public.t_try('Manager approves $1000 pump (limit $200)', $q$select purchase_decide((select id from purchase_requests where item = 'TEST water pump'), 'approve')$q$);
select public.t_try('Manager rejects paper with no reason', $q$select purchase_decide((select id from purchase_requests where item = 'TEST printer paper'), 'reject')$q$);
select public.t_try('Manager sends paper back with reason', $q$select purchase_decide((select id from purchase_requests where item = 'TEST printer paper'), 'send_back', 'Use the stock in the store')$q$);
insert into t_results (test, outcome) select 'Manager approves $6000 screen', purchase_decide((select id from purchase_requests where item = 'TEST screen deck'), 'approve');
reset role; select public.t_act('Finance'); set local role authenticated;
insert into t_results (test, outcome) select 'Finance approves $1000 pump', purchase_decide((select id from purchase_requests where item = 'TEST water pump'), 'approve');
insert into t_results (test, outcome) select 'Finance approves $6000 screen', purchase_decide((select id from purchase_requests where item = 'TEST screen deck'), 'approve');
select public.t_try('Finance orders pump at $1000, PO-T1', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'order', '{"supplier":"TEST Pumps","po_number":"PO-T1","order_amount":1000}')$q$);
select public.t_try('Finance records delivery', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'delivery', '{"delivered_qty":1,"delivery_note":"DN1"}')$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer checks delivery: 1 pump, DN 4471', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'delivery', '{"delivered_qty":1,"delivery_note":"DN 4471"}')$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance records invoice $1100', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'invoice', '{"invoice_no":"INV-77","invoice_original":1100,"invoice_date":"2020-02-03"}')$q$);
select public.t_try('Finance pays $1100 invoice on $1000 order', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'pay', '{"payment_ref":"EFT1"}')$q$);
select public.t_try('Finance corrects invoice to $1000', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'invoice', '{"invoice_no":"INV-77","invoice_original":1000,"invoice_date":"2020-02-03"}')$q$);
select public.t_try('Finance pays matched invoice', $q$select purchase_step((select id from purchase_requests where item = 'TEST water pump'), 'pay', '{"payment_ref":"EFT1"}')$q$);
select public.t_try('change a paid purchase', $q$update purchase_requests set supplier = 'X' where item = 'TEST water pump'$q$);
-- the automatic stores request: approve, order, deliver into stock
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('Manager approves the automatic bolts request', $q$select purchase_decide((select id from purchase_requests where store_item_id = t_val('item')::uuid), 'approve')$q$);
select public.t_try('Manager orders 7 bolts for $14', $q$select purchase_step((select id from purchase_requests where store_item_id = t_val('item')::uuid), 'order', '{"supplier":"TEST Hardware","po_number":"PO-T2","order_amount":14}')$q$);
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer receives the bolts', $q$select purchase_step((select id from purchase_requests where store_item_id = t_val('item')::uuid), 'delivery', format('{"delivered_qty":%s,"delivery_note":"DN 9"}', (select qty from purchase_requests where store_item_id = t_val('item')::uuid))::jsonb)$q$);
insert into t_results (test, outcome) select 'bolts stock after delivery', current_stock || ', last price $' || last_price from store_items where id = t_val('item')::uuid;
reset role; select public.t_act('Manager'); set local role authenticated;
insert into t_results (test, outcome) select 'commitments (approved, not invoiced)', string_agg(item || ' $' || amount || ' ' || status, '; ' order by item) from commitments where item like 'TEST%';

-- ===== Budget, month close, reports =====
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer sets a budget', $q$insert into budgets (month, category, amount) values ('2020-02-01', 'fuel', 500)$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
select public.t_try('Finance sets Feb fuel budget $500', $q$insert into budgets (month, category, amount) values ('2020-02-01', 'fuel', 500)$q$);
select public.t_try('Finance closes this month', $q$select finance_close_month(current_date)$q$);
select public.t_try('Finance closes January 2020', $q$select finance_close_month('2020-01-01', 'Test close')$q$);
reset role; select public.t_act('Manager'); set local role authenticated;
select public.t_try('new expense dated in closed January', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo) values (t_val('float')::uuid, '2020-01-25', 30, 'fees', 'TEST Council', 'Permit', 'r/4.jpg')$q$);
select public.t_try('same, marked as a correcting entry', $q$insert into cash_expenses (float_id, date, original_amount, category, supplier, purpose, receipt_photo, is_correction) values (t_val('float')::uuid, '2020-01-25', 30, 'fees', 'TEST Council', 'Permit missed in January', 'r/4.jpg', true)$q$);
select public.t_try('delete a January expense', $q$delete from cash_expenses where supplier = 'TEST Bus Co'$q$);
insert into t_results (test, outcome) select 'Bus Co expenses left after delete attempt (no delete permission)', count(*)::text from cash_expenses where supplier = 'TEST Bus Co';
reset role; select public.t_act('Engineer'); set local role authenticated;
select public.t_try('Engineer opens the month summary', $q$select * from finance_month_summary('2020-01-01')$q$);
reset role; select public.t_act('Finance'); set local role authenticated;
insert into t_results (test, outcome) select 'January 2020 summary', 'operating costs $' || operating_costs || ', setup $' || setup_costs || ', field cash balance $' || field_cash from finance_month_summary('2020-01-01');
insert into t_results (test, outcome) select 'cost entries Jan-Feb 2020', string_agg(source || ' ' || category || ' $' || amount, '; ' order by source, amount) from cost_entries where date between '2020-01-01' and '2020-02-28';
select public.t_try('Finance raises the Manager limit to $300', $q$update site_settings set value = 300 where key = 'approval_limit_manager'$q$);
insert into t_results (test, outcome) select 'Manager limit now', value::text from site_settings where key = 'approval_limit_manager';
reset role; select public.t_act('Goldroom'); set local role authenticated;
insert into t_results (test, outcome) select 'Goldroom sees purchase requests (own only)', count(*)::text from purchase_requests;

reset role;
drop function public.t_act(text); drop function public.t_try(text, text); drop function public.t_val(text);
do $$ begin
  raise exception E'STEP 6 TEST RESULTS (rolled back)\n%', (select string_agg(n || '. ' || test || ' -> ' || outcome, E'\n' order by n) from t_results);
end $$;
