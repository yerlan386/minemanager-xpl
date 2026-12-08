-- ============================================================================
-- Build instructions v1.0, step 6: finance and field cash, stores, purchasing.
--
-- Run AFTER v1_step5_fleet.sql, once, in Supabase -> SQL Editor.
-- Keeps data: the 10 consumables become store items with their stock as an
-- opening count. purchase_requests (empty) is rebuilt with the full flow.
--   * Field cash: floats, expenses with receipts, replenishment, weekly count.
--   * Budget by month and category; costs carry category and block, machine
--     or project task; commitments; cost per m3 and per gram; month close.
--   * Stores: items, movements, stock from movements (never below zero),
--     low stock raises a purchase request, monthly count with sign-off.
--   * Purchasing: Request -> Approval -> Order -> Delivery checked ->
--     Invoice matched -> Paid. Approval limits are settings. No self-approval.
-- Money is in US dollars. Local currency keeps original amount, rate and who
-- set the rate.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Settings and cost categories
-- ---------------------------------------------------------------------------
insert into site_settings (key, value) values
  ('approval_limit_manager', 200), ('approval_limit_finance', 5000), ('receipt_required_above', 20)
on conflict do nothing;
drop policy if exists m_write_fin on site_settings;
create policy m_write_fin on site_settings for update
  using (has_role('Finance') and key in ('fuel_gap_limit_l', 'approval_limit_manager', 'approval_limit_finance', 'receipt_required_above'))
  with check (has_role('Finance') and key in ('fuel_gap_limit_l', 'approval_limit_manager', 'approval_limit_finance', 'receipt_required_above'));

create table if not exists cost_categories (
  code            text primary key,
  name            text not null,
  accounting_code text,                       -- matches the accounting system's list
  sort            integer not null default 0
);
insert into cost_categories (code, name, sort) values
  ('fuel', 'Fuel', 1), ('hire', 'Hire', 2), ('labour', 'Labour', 3), ('camp', 'Camp', 4), ('spares', 'Spares', 5),
  ('transport', 'Transport', 6), ('fees', 'Fees', 7), ('other', 'Other', 8)
on conflict do nothing;

-- amount in USD from an original amount and rate (local currency per 1 USD)
create or replace function money_usd(p_currency text, p_original numeric, p_rate numeric)
returns numeric language sql immutable as $$
  select case when coalesce(p_currency, 'USD') = 'USD' then p_original else round(p_original / nullif(p_rate, 0), 2) end
$$;

-- ---------------------------------------------------------------------------
-- 1. Month close: closed months accept only correcting entries
-- ---------------------------------------------------------------------------
create table if not exists finance_month_close (
  month       date primary key,                -- first day of the month
  closed_by   text not null default my_name(),
  closed_at   timestamptz not null default now(),
  note        text
);
create or replace function month_is_closed(p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from finance_month_close where month = date_trunc('month', p_date)::date)
$$;
-- generic guard: rows dated in a closed month cannot be changed; new rows there must be corrections
create or replace function closed_month_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_old date; v_new date;
begin
  v_new := case when tg_op <> 'DELETE' then (to_jsonb(new)->>tg_argv[0])::date end;
  v_old := case when tg_op <> 'INSERT' then (to_jsonb(old)->>tg_argv[0])::date end;
  if tg_op in ('UPDATE', 'DELETE') and v_old is not null and month_is_closed(v_old) then
    raise exception 'The month % is closed: add a correcting entry instead of changing this one', to_char(v_old, 'FMMonth YYYY');
  end if;
  if tg_op in ('INSERT', 'UPDATE') and v_new is not null and month_is_closed(v_new)
     and not coalesce((to_jsonb(new)->>'is_correction')::boolean, false) then
    raise exception 'The month % is closed: only correcting entries can be added', to_char(v_new, 'FMMonth YYYY');
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Field cash
-- ---------------------------------------------------------------------------
create table if not exists cash_floats (
  id              uuid primary key default gen_random_uuid(),
  holder          text not null check (length(trim(holder)) > 0),
  limit_amount    numeric not null check (limit_amount > 0),
  opening_balance numeric not null default 0 check (opening_balance >= 0),
  opened_on       date not null default current_date,
  active          boolean not null default true,
  created_by      text default my_name(),
  created_at      timestamptz not null default now(),
  constraint chk_opening_le_limit check (opening_balance <= limit_amount)
);

create table if not exists cash_expenses (
  id                uuid primary key default gen_random_uuid(),
  float_id          uuid not null references cash_floats(id),
  date              date not null,
  currency          text not null default 'USD' check (currency in ('USD', 'ZiG', 'ZAR')),
  original_amount   numeric not null check (original_amount > 0),
  exchange_rate     numeric check (exchange_rate is null or exchange_rate > 0),
  rate_set_by       text,
  amount            numeric,                   -- USD, calculated
  category          text not null references cost_categories(code),
  supplier          text not null check (length(trim(supplier)) > 0),
  purpose           text not null check (length(trim(purpose)) > 0),
  block_id          uuid references mine_blocks(id),
  equipment_id      text references equipment(id) on update cascade,
  plan_task_id      uuid,
  is_setup          boolean not null default false,
  receipt_photo     text,
  no_receipt_reason text,
  duplicate_ok      boolean not null default false,
  status            text not null default 'Entered' check (status in ('Entered', 'Checked', 'Queried')),
  checked_by        text,
  checked_at        timestamptz,
  query_note        text,
  is_correction     boolean not null default false,
  created_by        text default my_name(),
  created_at        timestamptz not null default now()
);


create or replace function cash_expense_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limit numeric; v_bal numeric;
begin
  if tg_op = 'UPDATE' and old.status = 'Checked' and (new.original_amount, new.date, new.supplier, new.category, new.currency)
       is distinct from (old.original_amount, old.date, old.supplier, old.category, old.currency) then
    raise exception 'A checked expense cannot be changed: add a correcting entry';
  end if;
  if new.currency <> 'USD' then
    if new.exchange_rate is null then raise exception 'Give the exchange rate for % (how many % for 1 USD)', new.currency, new.currency; end if;
    new.rate_set_by := coalesce(nullif(trim(new.rate_set_by), ''), my_name());
  else
    new.exchange_rate := null; new.rate_set_by := null;
  end if;
  new.amount := money_usd(new.currency, new.original_amount, new.exchange_rate);
  select value into v_limit from site_settings where key = 'receipt_required_above';
  if coalesce(new.receipt_photo, '') = '' then
    if new.amount > coalesce(v_limit, 20) then
      raise exception 'A receipt photo is required above $%', coalesce(v_limit, 20);
    elsif coalesce(trim(new.no_receipt_reason), '') = '' then
      raise exception 'No receipt: give the reason';
    end if;
  end if;
  if tg_op = 'INSERT' then
    if not new.duplicate_ok and exists (select 1 from cash_expenses where date = new.date and amount = new.amount
                                          and lower(trim(supplier)) = lower(trim(new.supplier))) then
      raise exception 'Possible duplicate: an expense of $% to % on % already exists', new.amount, new.supplier, new.date;
    end if;
    v_bal := cash_float_balance(new.float_id, null);
    if new.amount > v_bal then raise exception 'Only $% left in this cash float', round(v_bal, 2); end if;
  end if;
  -- Finance checks (not the person who entered it)
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('Checked', 'Queried') then
    if not has_role('Finance', 'Manager') then raise exception 'Finance checks field cash'; end if;
    if lower(coalesce(old.created_by, '')) = lower(my_name()) then raise exception 'You entered this expense: someone else must check it'; end if;
    if new.status = 'Queried' and coalesce(trim(new.query_note), '') = '' then raise exception 'Say what is wrong with the expense'; end if;
    new.checked_by := my_name(); new.checked_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_cash_expense_guard on cash_expenses;
create trigger trg_cash_expense_guard before insert or update on cash_expenses for each row execute function cash_expense_guard();

create table if not exists cash_replenishments (
  id                 uuid primary key default gen_random_uuid(),
  float_id           uuid not null references cash_floats(id),
  amount             numeric not null check (amount > 0),
  balance_at_request numeric,                  -- calculated
  checked_total      numeric,                  -- checked expenses since the last replenishment, calculated
  unchecked_count    integer,                  -- calculated
  status             text not null default 'Requested' check (status in ('Requested', 'Approved', 'Rejected', 'Received')),
  reject_reason      text,
  requested_by       text default my_name(),
  requested_uid      uuid default auth.uid(),
  approved_by        text,
  approved_at        timestamptz,
  received_at        timestamptz,
  created_at         timestamptz not null default now()
);
create or replace function cash_float_balance(p_float uuid, p_at date default null)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select opening_balance from cash_floats where id = p_float), 0)
       + coalesce((select sum(amount) from cash_replenishments where float_id = p_float and status = 'Received'
                     and received_at::date <= coalesce(p_at, 'infinity'::date)), 0)
       - coalesce((select sum(amount) from cash_expenses where float_id = p_float and date <= coalesce(p_at, 'infinity'::date)), 0)
$$;

create or replace function cash_replenish_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_last timestamptz; v_lim numeric;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'Requested' then raise exception 'A replenishment starts as a request'; end if;
    new.balance_at_request := cash_float_balance(new.float_id, null);
    select max(received_at) into v_last from cash_replenishments where float_id = new.float_id and status = 'Received';
    select coalesce(sum(amount) filter (where status = 'Checked'), 0), count(*) filter (where status <> 'Checked')
      into new.checked_total, new.unchecked_count
      from cash_expenses where float_id = new.float_id and created_at > coalesce(v_last, '-infinity'::timestamptz);
    select limit_amount into v_lim from cash_floats where id = new.float_id;
    if new.balance_at_request + new.amount > v_lim then
      raise exception 'This would take the float to $%, above its $% limit', new.balance_at_request + new.amount, v_lim;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if old.status in ('Rejected', 'Received') then raise exception 'This replenishment is finished'; end if;
    if new.status in ('Approved', 'Rejected') then
      if old.status <> 'Requested' then raise exception 'Only a request can be approved or rejected'; end if;
      if not has_role('Finance', 'Manager') then raise exception 'Finance or the Manager approves field cash replenishment'; end if;
      if old.requested_uid = auth.uid() then raise exception 'You cannot approve your own request'; end if;
      if new.status = 'Rejected' and coalesce(trim(new.reject_reason), '') = '' then raise exception 'Give the reason for rejecting'; end if;
      if new.status = 'Approved' then
        select count(*) into new.unchecked_count from cash_expenses where float_id = old.float_id and status <> 'Checked';
        if new.unchecked_count > 0 then
          raise exception 'Check the % unchecked expenses behind this request first', new.unchecked_count;
        end if;
      end if;
      new.approved_by := my_name(); new.approved_at := now();
    elsif new.status = 'Received' then
      if old.status <> 'Approved' then raise exception 'Finance must approve before the cash is sent'; end if;
      new.received_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_cash_replenish_guard on cash_replenishments;
create trigger trg_cash_replenish_guard before insert or update on cash_replenishments for each row execute function cash_replenish_guard();

create table if not exists cash_counts (
  id            uuid primary key default gen_random_uuid(),
  float_id      uuid not null references cash_floats(id),
  date          date not null,
  cash_counted  numeric not null check (cash_counted >= 0),
  expected      numeric,                       -- calculated: opening + received - expenses to that date
  difference    numeric,                       -- counted - expected
  explanation   text,
  counted_by    text default my_name(),
  created_at    timestamptz not null default now(),
  unique (float_id, date)
);
create or replace function cash_count_calc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.expected := cash_float_balance(new.float_id, new.date);
  new.difference := round(new.cash_counted - new.expected, 2);
  if new.difference <> 0 and coalesce(trim(new.explanation), '') = '' then
    raise exception 'Cash counted differs from the book balance by $%: write an explanation', new.difference;
  end if;
  return new;
end $$;
drop trigger if exists trg_cash_count_calc on cash_counts;
create trigger trg_cash_count_calc before insert or update on cash_counts for each row execute function cash_count_calc();

create or replace view cash_float_position with (security_invoker = true) as
  select f.id, f.holder, f.limit_amount, f.opening_balance, f.active,
         cash_float_balance(f.id, null) as balance,
         (select coalesce(sum(amount), 0) from cash_expenses e where e.float_id = f.id and e.status <> 'Checked') as unchecked_amount,
         (select max(date) from cash_counts c where c.float_id = f.id) as last_count
  from cash_floats f;
grant select on cash_float_position to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Stores
-- ---------------------------------------------------------------------------
create table if not exists store_items (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique check (length(trim(name)) > 0),
  unit          text not null default 'each',
  category      text not null default 'spares' references cost_categories(code),
  min_stock     numeric not null default 0 check (min_stock >= 0),
  location      text,
  supplier      text,
  last_price    numeric check (last_price is null or last_price >= 0),
  current_stock numeric not null default 0,    -- maintained from movements only
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint chk_stock_nonneg check (current_stock >= 0)
);

create table if not exists store_movements (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references store_items(id),
  date          date not null default current_date,
  kind          text not null check (kind in ('Opening', 'Received', 'Issued', 'Returned', 'Count adjustment')),
  qty           numeric not null,              -- positive; direction comes from kind (count adjustment may be negative)
  unit_price    numeric check (unit_price is null or unit_price >= 0),
  value         numeric,                       -- calculated
  person        text,
  equipment_id  text references equipment(id) on update cascade,
  job_card_id   uuid references job_cards(id),
  block_id      uuid references mine_blocks(id),
  reason        text,
  purchase_id   uuid,
  count_id      uuid,
  created_by    text default my_name(),
  created_at    timestamptz not null default now()
);

create or replace function store_movement_apply() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_item store_items; v_delta numeric;
begin
  if tg_op <> 'INSERT' then raise exception 'Stock movements cannot be changed: record a return or a count'; end if;
  select * into v_item from store_items where id = new.item_id for update;
  if new.kind <> 'Count adjustment' and new.qty <= 0 then raise exception 'Quantity must be more than zero'; end if;
  if new.kind = 'Issued' then
    if coalesce(trim(new.person), '') = '' then raise exception 'Name the person who took the item'; end if;
    if new.equipment_id is null and new.job_card_id is null and new.block_id is null and coalesce(trim(new.reason), '') = '' then
      raise exception 'Say which machine, job or block the item is for';
    end if;
    if coalesce(trim(new.reason), '') = '' then raise exception 'Give the reason for the issue'; end if;
  end if;
  if new.kind = 'Returned' and coalesce(trim(new.reason), '') = '' then raise exception 'Give the reason for the return'; end if;
  if new.kind = 'Count adjustment' and new.count_id is null then raise exception 'Count adjustments come from a signed-off stock count'; end if;
  v_delta := case new.kind when 'Issued' then -new.qty else new.qty end;
  if v_item.current_stock + v_delta < 0 then
    raise exception 'Only % % of % in stock: this would take stock below zero', v_item.current_stock, v_item.unit, v_item.name;
  end if;
  new.unit_price := coalesce(new.unit_price, v_item.last_price);
  new.value := round(abs(new.qty) * coalesce(new.unit_price, 0), 2);
  update store_items set current_stock = current_stock + v_delta,
         last_price = case when new.kind = 'Received' and new.unit_price is not null then new.unit_price else last_price end
   where id = new.item_id;
  return new;
end $$;
drop trigger if exists trg_store_movement_apply on store_movements;
create trigger trg_store_movement_apply before insert or update or delete on store_movements for each row execute function store_movement_apply();

-- an issue against a job card adds the part to the card; low stock raises a purchase request
create or replace function store_movement_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_item store_items;
begin
  select * into v_item from store_items where id = new.item_id;
  if new.kind = 'Issued' and new.job_card_id is not null then
    if exists (select 1 from job_cards where id = new.job_card_id and status = 'Closed') then
      raise exception 'That job card is closed';
    end if;
    update job_cards set parts = coalesce(parts, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'item', v_item.name, 'qty', new.qty, 'cost', new.value, 'store_movement_id', new.id))
     where id = new.job_card_id;
  end if;
  if v_item.current_stock <= v_item.min_stock and v_item.min_stock > 0
     and not exists (select 1 from purchase_requests where store_item_id = v_item.id and status not in ('Rejected', 'Paid', 'Cancelled')) then
    insert into purchase_requests (item, qty, unit, est_price, reason, urgency, needed_by, requester, requester_uid, store_item_id, category, auto_created)
    values (v_item.name, greatest(v_item.min_stock * 2 - v_item.current_stock, 1), v_item.unit, coalesce(v_item.last_price, 0),
            'Stock ' || v_item.current_stock || ' ' || v_item.unit || ' is at or below the minimum of ' || v_item.min_stock,
            'Routine', current_date + 14, 'Stores (automatic)', null, v_item.id, v_item.category, true);
  end if;
  return null;
end $$;
drop trigger if exists trg_store_movement_after on store_movements;
create trigger trg_store_movement_after after insert on store_movements for each row execute function store_movement_after();

create table if not exists store_counts (
  id            uuid primary key default gen_random_uuid(),
  month         date not null,                 -- first day of the month counted
  item_id       uuid not null references store_items(id),
  system_qty    numeric,                       -- calculated when entered
  counted_qty   numeric not null check (counted_qty >= 0),
  variance      numeric,                       -- counted - system
  explanation   text,                          -- Engineer
  counted_by    text default my_name(),
  signed_by     text,                          -- Finance
  signed_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (month, item_id)
);
create or replace function store_count_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.month := date_trunc('month', new.month)::date;
    select current_stock into new.system_qty from store_items where id = new.item_id;
    new.variance := new.counted_qty - new.system_qty;
    new.signed_by := null; new.signed_at := null;
    return new;
  end if;
  if old.signed_by is not null then raise exception 'This count is signed off'; end if;
  if (new.counted_qty, new.system_qty) is distinct from (old.counted_qty, old.system_qty) then
    raise exception 'Enter a new count instead of changing this one';
  end if;
  if (new.item_id, new.month, new.variance) is distinct from (old.item_id, old.month, old.variance) then
    raise exception 'Enter a new count instead of changing this one';
  end if;
  if new.explanation is distinct from old.explanation and not has_role('Engineer', 'Manager') then
    raise exception 'The Engineer explains stock count variances';
  end if;
  if new.signed_by is not null then
    if not has_role('Finance', 'Manager') then raise exception 'Finance signs off stock counts'; end if;
    if lower(coalesce(old.counted_by, '')) = lower(my_name()) then raise exception 'You counted this stock: someone else must sign it off'; end if;
    if new.variance <> 0 and coalesce(trim(new.explanation), '') = '' then raise exception 'The Engineer must explain the variance first'; end if;
    new.signed_by := my_name(); new.signed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_store_count_guard on store_counts;
create trigger trg_store_count_guard before insert or update on store_counts for each row execute function store_count_guard();
-- after sign-off the stock is set to the counted quantity
create or replace function store_count_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.signed_by is not null and old.signed_by is null and new.variance <> 0 then
    insert into store_movements (item_id, date, kind, qty, reason, count_id)
    values (new.item_id, current_date, 'Count adjustment', new.variance, 'Stock count ' || to_char(new.month, 'FMMonth YYYY') || ': ' || new.explanation, new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_store_count_after on store_counts;
create trigger trg_store_count_after after update on store_counts for each row execute function store_count_after();
-- the count adjustment may go negative in qty; the before-trigger allows it only for counts
alter table store_movements drop constraint if exists chk_count_sign;

-- ---------------------------------------------------------------------------
-- 4. Purchasing (purchase_requests was empty: rebuilt)
-- ---------------------------------------------------------------------------
drop table if exists purchase_requests cascade;
create table purchase_requests (
  id                 uuid primary key default gen_random_uuid(),
  number             serial,
  item               text not null check (length(trim(item)) > 0),
  qty                numeric not null check (qty > 0),
  unit               text not null default 'each',
  est_price          numeric not null check (est_price >= 0),
  total              numeric generated always as (round(qty * est_price, 2)) stored,
  reason             text not null check (length(trim(reason)) > 0),
  urgency            text not null default 'Routine' check (urgency in ('Routine', 'Urgent', 'Critical')),
  needed_by          date,
  requester          text not null default my_name(),
  requester_uid      uuid default auth.uid(),
  store_item_id      uuid references store_items(id),
  job_card_id        uuid references job_cards(id),
  equipment_id       text references equipment(id) on update cascade,
  block_id           uuid references mine_blocks(id),
  plan_task_id       uuid,
  category           text not null default 'other' references cost_categories(code),
  is_setup           boolean not null default false,
  auto_created       boolean not null default false,
  status             text not null default 'Requested' check (status in
                       ('Requested', 'Sent back', 'Rejected', 'Approved', 'Ordered', 'Delivered', 'Invoiced', 'Paid', 'Cancelled')),
  decision_note      text,
  manager_approved_by text, manager_approved_at timestamptz,
  finance_approved_by text, finance_approved_at timestamptz,
  supplier           text,
  po_number          text unique,
  order_amount       numeric check (order_amount is null or order_amount >= 0),
  ordered_by         text, ordered_at timestamptz,
  delivered_qty      numeric check (delivered_qty is null or delivered_qty >= 0),
  delivery_note      text,
  delivery_photo     text,
  delivered_by       text, delivered_at timestamptz,
  invoice_no         text,
  invoice_date       date,
  invoice_currency   text not null default 'USD' check (invoice_currency in ('USD', 'ZiG', 'ZAR')),
  invoice_original   numeric check (invoice_original is null or invoice_original >= 0),
  invoice_rate       numeric check (invoice_rate is null or invoice_rate > 0),
  invoice_rate_set_by text,
  invoice_amount     numeric,                  -- USD, calculated
  paid_by            text, paid_at timestamptz, payment_ref text,
  is_correction      boolean not null default false,
  created_at         timestamptz not null default now()
);

-- who may approve: <= Manager limit: Manager or Finance; <= Finance limit: Finance; above: Manager and Finance
create or replace function purchase_needs(p_total numeric) returns text
language sql stable security definer set search_path = public as $$
  select case when p_total <= coalesce((select value from site_settings where key = 'approval_limit_manager'), 200) then 'Manager or Finance'
              when p_total <= coalesce((select value from site_settings where key = 'approval_limit_finance'), 5000) then 'Finance'
              else 'Manager and Finance' end
$$;
grant execute on function purchase_needs(numeric) to authenticated;

create or replace function purchase_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'Requested' then raise exception 'A purchase starts as a request'; end if;
    new.requester := coalesce(nullif(new.requester, ''), my_name());
    return new;
  end if;
  if old.status in ('Paid', 'Rejected', 'Cancelled') then raise exception 'This purchase is finished and cannot be changed'; end if;
  -- request details may change only while the request is with the requester
  if (new.item, new.qty, new.est_price, new.category) is distinct from (old.item, old.qty, old.est_price, old.category)
     and old.status not in ('Requested', 'Sent back') then
    raise exception 'The request is approved: its item, quantity and price cannot change';
  end if;
  if (new.manager_approved_by, new.finance_approved_by) is distinct from (old.manager_approved_by, old.finance_approved_by)
     and current_setting('mm.purchase_rpc', true) is distinct from 'on' then
    raise exception 'Approvals go through Approve, Reject or Send back';
  end if;
  if new.status is distinct from old.status and current_setting('mm.purchase_rpc', true) is distinct from 'on' then
    if not (old.status = 'Sent back' and new.status = 'Requested' and old.requester_uid = auth.uid())
       and not (new.status = 'Cancelled' and (old.requester_uid = auth.uid() or has_role('Manager')) and old.status in ('Requested', 'Sent back')) then
      raise exception 'Use the purchase steps (approve, order, delivery, invoice, pay) to change the status';
    end if;
    if new.status = 'Requested' then new.manager_approved_by := null; new.finance_approved_by := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_purchase_guard on purchase_requests;
create trigger trg_purchase_guard before insert or update on purchase_requests for each row execute function purchase_guard();

create or replace function purchase_decide(p_id uuid, p_action text, p_note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare r purchase_requests; v_need text; v_role text := get_my_role();
begin
  select * into r from purchase_requests where id = p_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.status <> 'Requested' then raise exception 'Only a waiting request can be decided (this one is %)', r.status; end if;
  if v_role not in ('Manager', 'Finance') then raise exception 'Only the Manager or Finance approve purchases'; end if;
  if r.requester_uid = auth.uid() then raise exception 'You cannot approve, reject or send back your own request'; end if;
  perform set_config('mm.purchase_rpc', 'on', true);
  if p_action in ('reject', 'send_back') then
    if coalesce(trim(p_note), '') = '' then raise exception 'Give the reason'; end if;
    update purchase_requests set status = case p_action when 'reject' then 'Rejected' else 'Sent back' end, decision_note = trim(p_note) where id = p_id;
    perform set_config('mm.purchase_rpc', 'off', true);
    return case p_action when 'reject' then 'Rejected' else 'Sent back' end;
  end if;
  if p_action <> 'approve' then raise exception 'Unknown action'; end if;
  v_need := purchase_needs(r.total);
  if v_need = 'Finance' and v_role <> 'Finance' then
    raise exception 'A request of $% needs Finance approval (the Manager limit is $%)', r.total, (select value from site_settings where key = 'approval_limit_manager');
  end if;
  if v_role = 'Manager' then update purchase_requests set manager_approved_by = my_name(), manager_approved_at = now() where id = p_id;
  else update purchase_requests set finance_approved_by = my_name(), finance_approved_at = now() where id = p_id; end if;
  select * into r from purchase_requests where id = p_id;
  if v_need <> 'Manager and Finance' or (r.manager_approved_by is not null and r.finance_approved_by is not null) then
    update purchase_requests set status = 'Approved', decision_note = coalesce(nullif(trim(p_note), ''), decision_note) where id = p_id;
    perform set_config('mm.purchase_rpc', 'off', true);
    return 'Approved';
  end if;
  perform set_config('mm.purchase_rpc', 'off', true);
  return 'Waiting for ' || case when r.manager_approved_by is null then 'Manager' else 'Finance' end;
end $$;
grant execute on function purchase_decide(uuid, text, text) to authenticated;

-- Order (Finance or Manager), delivery checked (Engineer or Manager), invoice and payment (Finance)
create or replace function purchase_step(p_id uuid, p_step text, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r purchase_requests; v_inv numeric;
begin
  select * into r from purchase_requests where id = p_id for update;
  if r.id is null then raise exception 'Purchase not found'; end if;
  perform set_config('mm.purchase_rpc', 'on', true);
  if p_step = 'order' then
    if r.status <> 'Approved' then raise exception 'Only an approved request can be ordered'; end if;
    if not has_role('Finance', 'Manager') then raise exception 'Finance or the Manager places orders'; end if;
    if coalesce(trim(p->>'supplier'), '') = '' then raise exception 'Name the supplier'; end if;
    if coalesce(trim(p->>'po_number'), '') = '' then raise exception 'Give the order number'; end if;
    if coalesce((p->>'order_amount')::numeric, -1) < 0 then raise exception 'Give the order amount'; end if;
    if (p->>'order_amount')::numeric > r.total * 1.1 and purchase_needs((p->>'order_amount')::numeric) <> purchase_needs(r.total) then
      raise exception 'The order ($%) is above the approved request and needs a new approval', p->>'order_amount';
    end if;
    update purchase_requests set status = 'Ordered', supplier = trim(p->>'supplier'), po_number = trim(p->>'po_number'),
           order_amount = (p->>'order_amount')::numeric, ordered_by = my_name(), ordered_at = now() where id = p_id;
  elsif p_step = 'delivery' then
    if r.status <> 'Ordered' then raise exception 'Only an ordered purchase can be delivered'; end if;
    if not has_role('Engineer', 'Manager') then raise exception 'The Engineer checks deliveries'; end if;
    if coalesce((p->>'delivered_qty')::numeric, -1) < 0 then raise exception 'Give the quantity delivered'; end if;
    if coalesce(trim(p->>'delivery_note'), '') = '' then raise exception 'Give the delivery note number'; end if;
    update purchase_requests set status = 'Delivered', delivered_qty = (p->>'delivered_qty')::numeric, delivery_note = trim(p->>'delivery_note'),
           delivery_photo = p->>'delivery_photo', delivered_by = my_name(), delivered_at = now() where id = p_id;
    if r.store_item_id is not null and (p->>'delivered_qty')::numeric > 0 then
      insert into store_movements (item_id, kind, qty, unit_price, reason, purchase_id, person)
      values (r.store_item_id, 'Received', (p->>'delivered_qty')::numeric,
              round(coalesce(r.order_amount, r.total) / nullif((p->>'delivered_qty')::numeric, 0), 4), 'Delivery for PO ' || r.po_number, r.id, my_name());
    end if;
  elsif p_step = 'invoice' then
    if r.status not in ('Delivered', 'Invoiced') then raise exception 'Record the delivery before the invoice'; end if;
    if not has_role('Finance', 'Manager') then raise exception 'Finance records supplier invoices'; end if;
    if coalesce(trim(p->>'invoice_no'), '') = '' then raise exception 'Give the invoice number'; end if;
    if coalesce((p->>'invoice_original')::numeric, -1) < 0 then raise exception 'Give the invoice amount'; end if;
    if coalesce(p->>'invoice_currency', 'USD') <> 'USD' and coalesce((p->>'invoice_rate')::numeric, 0) <= 0 then raise exception 'Give the exchange rate'; end if;
    v_inv := money_usd(coalesce(p->>'invoice_currency', 'USD'), (p->>'invoice_original')::numeric, (p->>'invoice_rate')::numeric);
    if month_is_closed(coalesce((p->>'invoice_date')::date, current_date)) then raise exception 'That month is closed'; end if;
    update purchase_requests set status = 'Invoiced', invoice_no = trim(p->>'invoice_no'), invoice_date = coalesce((p->>'invoice_date')::date, current_date),
           invoice_currency = coalesce(p->>'invoice_currency', 'USD'), invoice_original = (p->>'invoice_original')::numeric,
           invoice_rate = case when coalesce(p->>'invoice_currency', 'USD') = 'USD' then null else (p->>'invoice_rate')::numeric end,
           invoice_rate_set_by = case when coalesce(p->>'invoice_currency', 'USD') = 'USD' then null else my_name() end,
           invoice_amount = v_inv where id = p_id;
  elsif p_step = 'pay' then
    if r.status <> 'Invoiced' then raise exception 'Only an invoiced purchase can be paid'; end if;
    if not has_role('Finance', 'Manager') then raise exception 'Finance pays suppliers'; end if;
    -- three-way match: order, delivery and invoice must agree
    if abs(coalesce(r.invoice_amount, -1) - coalesce(r.order_amount, -2)) > 0.01 then
      raise exception 'Invoice ($%) does not match the order ($%): no payment', r.invoice_amount, r.order_amount;
    end if;
    if coalesce(r.delivered_qty, -1) <> r.qty then
      raise exception 'Delivered quantity (%) does not match the order (%): no payment', r.delivered_qty, r.qty;
    end if;
    update purchase_requests set status = 'Paid', paid_by = my_name(), paid_at = now(), payment_ref = p->>'payment_ref' where id = p_id;
  else
    raise exception 'Unknown step';
  end if;
  perform set_config('mm.purchase_rpc', 'off', true);
end $$;
grant execute on function purchase_step(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Budget, costs, income
-- ---------------------------------------------------------------------------
create table if not exists budgets (
  id              uuid primary key default gen_random_uuid(),
  month           date not null,
  category        text not null references cost_categories(code),
  amount          numeric not null check (amount >= 0),
  finance_comment text,
  created_at      timestamptz not null default now(),
  unique (month, category)
);
create or replace function budget_month_fix() returns trigger language plpgsql as $$
begin new.month := date_trunc('month', new.month)::date; return new; end $$;
drop trigger if exists trg_budget_month on budgets;
create trigger trg_budget_month before insert or update on budgets for each row execute function budget_month_fix();

-- Every cost with its category and, where relevant, block, machine or task. Money out only (no double counting
-- of stores issues or fuel issues, which are internal use of things already bought).
create or replace view cost_entries with (security_invoker = true) as
  select 'Field cash'::text as source, e.id, e.date, e.category, e.amount, e.supplier, e.purpose as description,
         e.block_id, e.equipment_id, e.plan_task_id, e.is_setup, e.currency, e.original_amount, e.exchange_rate, e.status
    from cash_expenses e
  union all
  select 'Purchase', p.id, coalesce(p.invoice_date, p.delivered_at::date), p.category, p.invoice_amount, p.supplier, p.item || ' x ' || p.qty,
         p.block_id, p.equipment_id, p.plan_task_id, p.is_setup, p.invoice_currency, p.invoice_original, p.invoice_rate, p.status
    from purchase_requests p where p.status in ('Invoiced', 'Paid')
  union all
  select 'Fuel delivery', d.id, d.date, 'fuel', d.total, d.supplier, d.litres || ' L', null, null, null, false, 'USD', d.total, null, 'Delivered'
    from fuel_deliveries d
  union all
  select 'Hire invoice', h.id, h.period_to, 'hire', h.invoice_amount, h.supplier, 'Invoice ' || h.invoice_no, null, h.equipment_id, null, false, 'USD', h.invoice_amount, null, h.status
    from hire_invoices h
  union all
  select 'Payroll', p.id, to_date(p.month || ' ' || p.year, 'FMMonth YYYY'), 'labour', coalesce(p.gross_pay, 0), 'Staff', 'Pay ' || p.month || ' ' || p.year,
         null, null, null, false, 'USD', p.gross_pay, null, coalesce(p.status, '')
    from payroll p where p.month is not null and p.year is not null;
grant select on cost_entries to authenticated;

create or replace view commitments with (security_invoker = true) as
  select id, number, item, supplier, po_number, coalesce(order_amount, total) as amount, category, ordered_at, status, created_at
    from purchase_requests where status in ('Approved', 'Ordered', 'Delivered');
grant select on commitments to authenticated;

-- gold sales flow into income; payment received is matched to the sale
create or replace view income_entries with (security_invoker = true) as
  select s.id, s.sale_date as date, s.buyer, s.weight_sold_g, s.total_amount as amount, s.payment_received, s.payment_date, s.finance_ref, s.status,
         case when s.payment_received is null then 'Unpaid'
              when abs(s.payment_received - s.total_amount) <= 0.01 then 'Matched' else 'Difference' end as payment_match
    from gold_sales s;
grant select on income_entries to authenticated;

-- monthly result and unit costs
create or replace function finance_month_summary(p_month date)
returns table (month date, gold_sold_g numeric, gold_income numeric, operating_costs numeric, setup_costs numeric,
               washed_m3 numeric, grams_recovered numeric, cost_per_m3 numeric, cost_per_gram numeric, field_cash numeric)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
        v_op numeric; v_set numeric; v_w numeric; v_g numeric;
begin
  if not has_role('Manager', 'Finance') then raise exception 'Finance reports are for the Manager and Finance'; end if;
  select coalesce(sum(c.amount) filter (where not c.is_setup), 0), coalesce(sum(c.amount) filter (where c.is_setup), 0)
    into v_op, v_set from cost_entries c where c.date between m and e;
  v_w := coalesce((select sum(w.washed_m3) from washing_entries w where w.date between m and e), 0)
       + coalesce((select sum(p.gravel_washed_m3) from production_logs p where p.date between m and e), 0);
  v_g := coalesce((select sum(g.cleaned_gold_g) from goldroom_cleanups g where g.status = 'Closed' and g.date between m and e), 0);
  return query select m,
    coalesce((select sum(s.weight_sold_g) from gold_sales s where s.sale_date between m and e), 0),
    coalesce((select sum(s.total_amount) from gold_sales s where s.sale_date between m and e), 0),
    v_op, v_set, v_w, v_g,
    case when v_w > 0 then round(v_op / v_w, 2) end,
    case when v_g > 0 then round(v_op / v_g, 2) end,
    coalesce((select sum(cash_float_balance(f.id, e)) from cash_floats f), 0);
end $$;
grant execute on function finance_month_summary(date) to authenticated;

create or replace function finance_close_month(p_month date, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Finance', 'Manager') then raise exception 'Finance closes the month'; end if;
  if date_trunc('month', p_month) >= date_trunc('month', current_date) then raise exception 'Only a past month can be closed'; end if;
  if exists (select 1 from cash_expenses where status <> 'Checked'
              and date_trunc('month', date) = date_trunc('month', p_month)) then
    raise exception 'Check all field cash expenses of % before closing it', to_char(p_month, 'FMMonth YYYY');
  end if;
  insert into finance_month_close (month, note) values (date_trunc('month', p_month)::date, p_note);
exception when unique_violation then raise exception 'That month is already closed';
end $$;
grant execute on function finance_close_month(date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Carry the consumables register into stores (opening stock)
-- ---------------------------------------------------------------------------
insert into store_items (name, unit, min_stock, category)
select c.name, coalesce(nullif(c.unit, ''), 'each'), coalesce(c.reorder_threshold, 0), 'spares'
  from consumables c where not exists (select 1 from store_items s where lower(s.name) = lower(c.name))
on conflict do nothing;
insert into store_movements (item_id, kind, qty, reason, person)
select s.id, 'Opening', c.current_qty, 'Opening stock from the consumables register', 'System'
  from consumables c join store_items s on lower(s.name) = lower(c.name)
 where coalesce(c.current_qty, 0) > 0
   and not exists (select 1 from store_movements m where m.item_id = s.id and m.kind = 'Opening');

-- ---------------------------------------------------------------------------
-- 7. Permissions, audit, dates, month close
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['cost_categories', 'finance_month_close', 'cash_floats', 'cash_expenses', 'cash_replenishments', 'cash_counts',
                           'store_items', 'store_movements', 'store_counts', 'purchase_requests', 'budgets'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists m_read on %I', t);
    execute format('drop policy if exists m_insert on %I', t);
    execute format('drop policy if exists m_update on %I', t);
    execute format('drop policy if exists m_delete on %I', t);
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
end $$;
-- Finance module: Manager and Finance see; Manager enters field cash; Finance the rest
create policy m_read on cost_categories for select using (get_my_role() is not null);
create policy m_update on cost_categories for update using (has_role('Finance', 'Manager')) with check (has_role('Finance', 'Manager'));
create policy m_read on finance_month_close for select using (has_role('Manager', 'Finance'));
create policy m_read on cash_floats for select using (has_role('Manager', 'Finance'));
create policy m_insert on cash_floats for insert with check (has_role('Finance', 'Manager'));
create policy m_update on cash_floats for update using (has_role('Finance', 'Manager')) with check (has_role('Finance', 'Manager'));
create policy m_read on cash_expenses for select using (has_role('Manager', 'Finance'));
create policy m_insert on cash_expenses for insert with check (has_role('Manager', 'Finance'));
create policy m_update on cash_expenses for update using (has_role('Manager', 'Finance')) with check (has_role('Manager', 'Finance'));
create policy m_read on cash_replenishments for select using (has_role('Manager', 'Finance'));
create policy m_insert on cash_replenishments for insert with check (has_role('Manager', 'Finance'));
create policy m_update on cash_replenishments for update using (has_role('Manager', 'Finance')) with check (has_role('Manager', 'Finance'));
create policy m_read on cash_counts for select using (has_role('Manager', 'Finance'));
create policy m_insert on cash_counts for insert with check (has_role('Manager', 'Finance'));
create policy m_read on budgets for select using (has_role('Manager', 'Finance'));
create policy m_insert on budgets for insert with check (has_role('Finance', 'Manager'));
create policy m_update on budgets for update using (has_role('Finance', 'Manager')) with check (has_role('Finance', 'Manager'));
-- Stores: Engineer owns; Finance sees and signs counts; Manager full
create policy m_read on store_items for select using (has_role('Manager', 'Engineer', 'Finance'));
create policy m_insert on store_items for insert with check (has_role('Manager', 'Engineer'));
create policy m_update on store_items for update using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));
create policy m_read on store_movements for select using (has_role('Manager', 'Engineer', 'Finance'));
create policy m_insert on store_movements for insert with check (has_role('Manager', 'Engineer'));
create policy m_read on store_counts for select using (has_role('Manager', 'Engineer', 'Finance'));
create policy m_insert on store_counts for insert with check (has_role('Manager', 'Engineer'));
create policy m_update on store_counts for update using (has_role('Manager', 'Engineer', 'Finance')) with check (has_role('Manager', 'Engineer', 'Finance'));
-- Purchasing: anyone signed in may request and sees their own requests; Manager, Finance, Engineer see all
create policy m_read on purchase_requests for select using (has_role('Manager', 'Finance', 'Engineer') or requester_uid = auth.uid());
create policy m_insert on purchase_requests for insert with check (get_my_role() is not null and requester_uid = auth.uid());
create policy m_update on purchase_requests for update using (has_role('Manager', 'Finance', 'Engineer') or requester_uid = auth.uid())
  with check (has_role('Manager', 'Finance', 'Engineer') or requester_uid = auth.uid());
-- Finance also needs to read the shift and goldroom figures behind unit costs (functions are security definer)

do $$
declare t text;
begin
  foreach t in array array['cash_expenses', 'cash_counts', 'store_movements'] loop
    execute format('drop trigger if exists trg_no_future_date on %I', t);
    execute format('create trigger trg_no_future_date before insert or update of date on %I for each row execute function block_future_date()', t);
  end loop;
end $$;
drop trigger if exists trg_closed_month on cash_expenses;
create trigger trg_closed_month before insert or update or delete on cash_expenses for each row execute function closed_month_guard('date');
drop trigger if exists trg_closed_month on budgets;
create trigger trg_closed_month before insert or update or delete on budgets for each row execute function closed_month_guard('month');
drop trigger if exists trg_closed_month on fuel_deliveries;
create trigger trg_closed_month before insert or update or delete on fuel_deliveries for each row execute function closed_month_guard('date');
drop trigger if exists trg_closed_month on hire_invoices;
-- hire invoices: a new invoice for a closed month must be a correction; paying an older invoice stays possible
alter table hire_invoices add column if not exists is_correction boolean not null default false;
create trigger trg_closed_month before insert or delete on hire_invoices for each row execute function closed_month_guard('period_to');
-- purchases: the invoice step refuses a closed month; payment of an older invoice stays possible

-- receipts, delivery notes and invoices go in the ops-photos bucket: Finance may now read and upload too
drop policy if exists ops_photos_read on storage.objects;
drop policy if exists ops_photos_insert on storage.objects;
create policy ops_photos_read on storage.objects for select
  using (bucket_id = 'ops-photos' and public.has_role('Manager', 'Engineer', 'HSE', 'Finance'));
create policy ops_photos_insert on storage.objects for insert
  with check (bucket_id = 'ops-photos' and public.has_role('Manager', 'Engineer', 'HSE', 'Finance'));

select 'step 6 ready' as result, (select count(*) from store_items) as store_items,
       (select count(*) from store_movements) as opening_movements;
