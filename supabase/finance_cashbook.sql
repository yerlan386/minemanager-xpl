-- ============================================================================
-- Finance cash book: chart of accounts (CF Zimb) + transactions, from Oct 2026.
--
-- Finance records each month's money as single transactions, in the same
-- columns as the "Expenses EMPL" (cash held by employees), "Expenses Bank"
-- and "Cash in" sheets. The app adds them up into the CF Zimb cash-flow
-- statement (Cash / Bank / Total per month, per chart-of-accounts line).
--
-- Run once in Supabase -> SQL Editor, after v1_step6_finance.sql.
-- Holds NO financial data: the transactions are imported separately.
-- Manager and Finance only (read and write). Closed months (finance_month_close)
-- accept only correcting entries.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Chart of accounts: the lines of CF Zimb, in the same order and nesting.
--    kind: group (a subtotal line, cannot be posted to), receipt (money in),
--    expense (money out), imprest (cash moved between employees: nets to zero),
--    opening (opening balance of a cash holder or the bank).
--    sheet_name: the "Budget item" text used in the sheets, when it differs.
-- ---------------------------------------------------------------------------
create table if not exists fin_accounts (
  code        text primary key,
  parent_code text references fin_accounts(code),
  kind        text not null check (kind in ('group', 'receipt', 'expense', 'imprest', 'opening')),
  name_en     text not null check (length(trim(name_en)) > 0),
  name_ru     text,
  sheet_name  text,
  sort        integer not null default 0,
  active      boolean not null default true
);

insert into fin_accounts (code, parent_code, kind, name_en, name_ru, sheet_name, sort) values
  ('0', null, 'opening', 'Opening balance', 'Входящий остаток', null, 0),
  ('1', null, 'group', 'Cash receipts', 'Поступления денежных средств', null, 10),
  ('1.1', '1', 'receipt', 'Payment from Shareholders', 'Приход от акционеров', null, 20),
  ('1.2', '1', 'receipt', 'Payment from Shareholders - additional (Lyudmila report)', 'Приход от акционеров - дополнительно (отчёт Людмилы)', null, 30),
  ('1.3', '1', 'receipt', 'Other refunds', 'Прочие возвраты', null, 40),
  ('2', null, 'group', 'Total disposal', 'Итого выбытия', null, 50),
  ('2.1', '2', 'group', 'Operating expenses', 'Операционная деятельность', null, 60),
  ('2.1.1', '2.1', 'group', 'Production expenses', 'Производственные расходы', null, 70),
  ('2.1.1.01', '2.1.1', 'expense', 'Rent of Equipment and Tools', 'Аренда оборудования и ТМЦ', null, 80),
  ('2.1.1.02', '2.1.1', 'expense', 'Purchase of inventory', 'Приобретение товарно-материальных ценностей', null, 90),
  ('2.1.1.03', '2.1.1', 'expense', 'Transport Expense', 'Расходы по автотранспорту', null, 100),
  ('2.1.1.04', '2.1.1', 'expense', 'Consultant services on the project', 'Услуги консультантов на проекте', null, 110),
  ('2.1.1.05', '2.1.1', 'expense', 'Laboratory expenses', 'Расходы по лаборатории', null, 120),
  ('2.1.1.06', '2.1.1', 'expense', 'Security services', 'Услуги охраны', null, 130),
  ('2.1.1.07', '2.1.1', 'expense', 'Other services', 'Прочие производственные услуги', null, 140),
  ('2.1.1.08', '2.1.1', 'expense', 'Geological exploration expenses', 'Расходы по геологоразведке', null, 150),
  ('2.1.2', '2.1', 'group', 'Operating expenses (fixed)', 'Операционные затраты (постоянные)', null, 160),
  ('2.1.2.01', '2.1.2', 'expense', 'Wages & Salaries', 'Выплата заработной платы', null, 170),
  ('2.1.2.02', '2.1.2', 'group', 'Administrative and management expenses', 'Административные расходы', null, 180),
  ('2.1.2.02.1', '2.1.2.02', 'expense', 'Travel & Subsistence', 'Командировочные расходы', null, 190),
  ('2.1.2.02.2', '2.1.2.02', 'expense', 'Accomodation', 'Проживание и питание персонала', null, 200),
  ('2.1.2.02.3', '2.1.2.02', 'expense', 'Rent Expense', 'Аренда офиса и прочих помещений', null, 210),
  ('2.1.2.02.4', '2.1.2.02', 'expense', 'Legal and consulting services', 'Юридические и консультационные услуги', null, 220),
  ('2.1.2.02.5', '2.1.2.02', 'expense', 'Meeting Expense', 'Расходы на деловые встречи', null, 230),
  ('2.1.2.02.6', '2.1.2.02', 'expense', 'Banking services', 'Банковские услуги', null, 240),
  ('2.1.2.02.7', '2.1.2.02', 'expense', 'Other Expenses', 'Прочие услуги', null, 250),
  ('2.1.2.03', '2.1.2', 'group', 'Taxes', 'Налоги', null, 260),
  ('2.1.2.03.1', '2.1.2.03', 'expense', 'Land tax', 'Налог на землю', null, 270),
  ('2.1.2.03.2', '2.1.2.03', 'expense', 'Property tax', 'Налог на имущество', null, 280),
  ('2.1.2.03.3', '2.1.2.03', 'expense', 'Transport tax', 'Налог на транспорт', null, 290),
  ('2.1.2.03.4', '2.1.2.03', 'expense', 'Land use fee', 'Плата за пользование земельными участками', null, 300),
  ('2.1.2.03.5', '2.1.2.03', 'expense', 'Pollution fee', 'Плата за загрязнение ОС', null, 310),
  ('2.1.2.03.6', '2.1.2.03', 'expense', 'CIT', 'КПН', null, 320),
  ('2.1.2.03.7', '2.1.2.03', 'expense', 'VAT', 'НДС', null, 330),
  ('2.1.2.03.8', '2.1.2.03', 'expense', 'Taxes and custom services', 'Прочие налоги и сборы', null, 340),
  ('2.2', '2', 'group', 'Investment expenses', 'Инвестиционная деятельность', null, 350),
  ('2.2.1', '2.2', 'group', 'CAPEX', 'Капитальные затраты', null, 360),
  ('2.2.1.1', '2.2.1', 'expense', 'Commitment Fee - Licenses', 'Проектирование. Оплата за обязательства - Лицензии', null, 370),
  ('2.2.1.2', '2.2.1', 'expense', 'Design', 'Дизайн', null, 380),
  ('2.2.1.3', '2.2.1', 'expense', 'Construction of site', 'Создание лагеря', null, 390),
  ('2.2.1.4', '2.2.1', 'expense', 'Construction of a processing plant', 'Строительство ЗИФ (перерабатывающего завода)', null, 400),
  ('2.2.2', '2.2', 'group', 'Other fixed assets', 'Прочие основные средства', null, 410),
  ('2.2.2.1', '2.2.2', 'expense', 'Purchase of office equipment', 'Приобретение офисной оргтехники', null, 420),
  ('2.2.2.2', '2.2.2', 'expense', 'Purchase of furniture', 'Приобретение мебели', null, 430),
  ('2.2.2.3', '2.2.2', 'expense', 'Purchase of household appliances', 'Приобретение бытовой техники', null, 440),
  ('2.2.2.4', '2.2.2', 'expense', 'Purchase of Equipment and Tools', 'Приобретение вспомогательного оборудования', null, 450),
  ('2.2.2.5', '2.2.2', 'expense', 'Purchase of Fixed assets', 'Приобретение прочих основных средств', null, 460),
  ('2.2.2.6', '2.2.2', 'expense', 'Purchase of Intangible Assets', 'Приобретение нематериальных активов', null, 470),
  ('2.2.3', '2.2', 'imprest', 'Imprest accounts to be reported for', 'Подотчётные суммы к отчёту', 'Imprest Account', 480)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Transactions
--    channel: cash (money held by employees on site) or bank.
--    ledger:  which sheet the line belongs to: employee (Expenses EMPL),
--             bank (Expenses Bank) or cash_in (Cash in).
-- ---------------------------------------------------------------------------
create table if not exists fin_transactions (
  id            uuid primary key default gen_random_uuid(),
  txn_date      date not null,
  period        date generated always as ((date_trunc('month', txn_date::timestamp))::date) stored,
  channel       text not null check (channel in ('cash', 'bank')),
  ledger        text not null check (ledger in ('employee', 'bank', 'cash_in')),
  account_code  text not null references fin_accounts(code) on update cascade,
  description   text not null check (length(trim(description)) > 0),
  project       text not null default 'Njeni',
  cash_in       numeric(14,2) not null default 0 check (cash_in >= 0),
  cash_out      numeric(14,2) not null default 0 check (cash_out >= 0),
  employee      text,                      -- who holds / spent the cash (cash channel)
  receipt       text check (receipt is null or receipt in ('Yes', 'No')),
  notes         text,
  purpose_ru    text,                      -- "Payment purpose" (Russian) / bank note 2
  category_ru   text,                      -- detail category used in the monthly analysis
  question      text,                      -- open question on the line
  sender        text,                      -- cash in: who sent the money
  fee_wallet    numeric(14,2),             -- cash in: wallet fee (booked separately as Banking services)
  fee_transfer  numeric(14,2),             -- cash in: transfer fee (booked separately as Banking services)
  is_correction boolean not null default false,
  import_ref    text unique,               -- source line of an imported sheet; keeps re-imports from doubling
  created_by    text default my_name(),
  created_at    timestamptz not null default now(),
  constraint fin_txn_one_side check ((cash_in > 0) <> (cash_out > 0))
);
create index if not exists fin_txn_period_idx on fin_transactions (period, channel, account_code);
create index if not exists fin_txn_employee_idx on fin_transactions (employee, period);

-- Lines go on posting accounts only (not on subtotal lines), and a receipt
-- line is money in, an expense line money out.
create or replace function fin_txn_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_kind text;
begin
  select kind into v_kind from fin_accounts where code = new.account_code and active;
  if v_kind is null then raise exception 'Pick an active account from the chart of accounts'; end if;
  if v_kind = 'group' then raise exception 'This is a subtotal line: pick one of the accounts under it'; end if;
  if v_kind = 'opening' and new.cash_in <= 0 then raise exception 'An opening balance is entered as cash in'; end if;
  if v_kind = 'receipt' and new.cash_in <= 0 and not new.is_correction then
    raise exception 'A receipt account takes cash in. Use a correcting entry to reverse one'; end if;
  if v_kind = 'expense' and new.cash_out <= 0 and not new.is_correction then
    raise exception 'An expense account takes cash out. Use a correcting entry to reverse one'; end if;
  if new.ledger = 'bank' and new.channel <> 'bank' then raise exception 'Bank sheet lines are on the bank channel'; end if;
  if new.ledger in ('employee', 'cash_in') and new.channel <> 'cash' then raise exception 'Employee and cash-in lines are on the cash channel'; end if;
  if new.txn_date > current_date + 1 then raise exception 'The date cannot be in the future'; end if;
  return new;
end $$;
drop trigger if exists trg_fin_txn_check on fin_transactions;
create trigger trg_fin_txn_check before insert or update on fin_transactions for each row execute function fin_txn_check();

drop trigger if exists trg_closed_month on fin_transactions;
create trigger trg_closed_month before insert or update or delete on fin_transactions
  for each row execute function closed_month_guard('txn_date');

drop trigger if exists zz_audit on fin_transactions;
create trigger zz_audit after insert or update or delete on fin_transactions for each row execute function audit_row();
drop trigger if exists zz_audit on fin_accounts;
create trigger zz_audit after insert or update or delete on fin_accounts for each row execute function audit_row();

-- ---------------------------------------------------------------------------
-- 3. Monthly totals the CF Zimb screen is built from (RLS of the caller applies)
-- ---------------------------------------------------------------------------
create or replace view fin_month_totals with (security_invoker = true) as
  select period, channel, account_code, sum(cash_in) as cash_in, sum(cash_out) as cash_out, count(*) as lines
  from fin_transactions group by period, channel, account_code;

create or replace view fin_holder_month with (security_invoker = true) as
  select period, channel, coalesce(employee, case when channel = 'bank' then 'Bank' else 'Unassigned' end) as holder,
         sum(cash_in) as cash_in, sum(cash_out) as cash_out, count(*) as lines
  from fin_transactions group by 1, 2, 3;

-- ---------------------------------------------------------------------------
-- 4. Who may see and change it: Manager and Finance
-- ---------------------------------------------------------------------------
alter table fin_accounts enable row level security;
alter table fin_transactions enable row level security;
drop policy if exists m_read on fin_accounts;
drop policy if exists m_write on fin_accounts;
drop policy if exists m_update on fin_accounts;
create policy m_read on fin_accounts for select using (has_role('Manager', 'Finance'));
create policy m_write on fin_accounts for insert with check (has_role('Manager', 'Finance'));
create policy m_update on fin_accounts for update using (has_role('Manager', 'Finance')) with check (has_role('Manager', 'Finance'));
drop policy if exists m_read on fin_transactions;
drop policy if exists m_insert on fin_transactions;
drop policy if exists m_update on fin_transactions;
drop policy if exists m_delete on fin_transactions;
create policy m_read on fin_transactions for select using (has_role('Manager', 'Finance'));
create policy m_insert on fin_transactions for insert with check (has_role('Manager', 'Finance'));
create policy m_update on fin_transactions for update using (has_role('Manager', 'Finance')) with check (has_role('Manager', 'Finance'));
create policy m_delete on fin_transactions for delete using (has_role('Manager', 'Finance'));
grant select, insert, update on fin_accounts to authenticated;
grant select, insert, update, delete on fin_transactions to authenticated;
grant select on fin_month_totals, fin_holder_month to authenticated;
revoke all on fin_accounts, fin_transactions, fin_month_totals, fin_holder_month from anon;
