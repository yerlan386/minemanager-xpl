-- ============================================================================
-- Build instructions v1.0, step 3: Goldroom chain
--   clean-up -> container -> safe -> custody / transport -> sale
--   pour (containers -> bar), safe openings, safe checks and adjustments,
--   monthly metal reconciliation.
--
-- Run AFTER v1_step1_roles_audit.sql, once, in Supabase -> SQL Editor.
-- The three old gold tables were empty on 8 Dec 2026 and are rebuilt here.
--
-- Rules enforced here (not only on screen):
--   * Only Goldroom (and Manager, full access) create, edit a draft or close
--     a gold record.  Manager and Finance view.  Engineer, HR, HSE see nothing.
--   * Closed gold records cannot be edited; nothing in Goldroom can be deleted.
--   * Containers and bars move only through the functions below, so every
--     status change writes a custody record.  Nobody types a safe total.
--   * Seal numbers can never be reused.  The same gold cannot be sold twice.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------------
create or replace function gold_viewer() returns boolean language sql stable as $$
  select has_role('Manager', 'Finance', 'Goldroom')
$$;
create or replace function gold_writer() returns boolean language sql stable as $$
  select has_role('Manager', 'Goldroom')
$$;
create or replace function gold_no_delete() returns trigger language plpgsql as $$
begin
  raise exception 'Gold records cannot be deleted. Make a correction entry instead.';
end $$;
create or replace function my_name() returns text language sql stable security definer set search_path = public as $$
  select name from user_profiles where id = auth.uid()
$$;

-- ---------------------------------------------------------------------------
-- 1. Mine blocks and expected grade (geology step 9 adds more)
--    Block names are visible to everyone; the expected grade is a gold
--    figure, so it lives in its own table for Manager, Finance, Goldroom.
-- ---------------------------------------------------------------------------
create table if not exists mine_blocks (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  planned_overburden_m3 numeric check (planned_overburden_m3 is null or planned_overburden_m3 >= 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists mine_block_grades (
  block_id    uuid primary key references mine_blocks(id),
  expected_grade_g_m3 numeric not null check (expected_grade_g_m3 >= 0),
  updated_at  timestamptz not null default now(),
  updated_by  text default my_name()
);
alter table mine_blocks enable row level security;
alter table mine_block_grades enable row level security;
drop policy if exists m_read on mine_blocks;
drop policy if exists m_write on mine_blocks;
create policy m_read on mine_blocks for select using (get_my_role() is not null);
create policy m_write on mine_blocks for all using (has_role('Manager', 'Engineer')) with check (has_role('Manager', 'Engineer'));
drop policy if exists m_read on mine_block_grades;
drop policy if exists m_write on mine_block_grades;
create policy m_read on mine_block_grades for select using (gold_viewer());
create policy m_write on mine_block_grades for all using (has_role('Manager')) with check (has_role('Manager'));

-- Washing volume comes from the daily production log (step 4 builds the full washing entry).
alter table production_logs add column if not exists block_id uuid references mine_blocks(id);
alter table production_logs add column if not exists gravel_washed_m3 numeric;
alter table production_logs drop constraint if exists chk_washed_nonneg;
alter table production_logs add constraint chk_washed_nonneg check (gravel_washed_m3 is null or gravel_washed_m3 >= 0);

-- ---------------------------------------------------------------------------
-- 2. Scales (calibration must be checked monthly)
-- ---------------------------------------------------------------------------
create table if not exists gold_scales (
  id               uuid primary key default gen_random_uuid(),
  name             text not null unique,
  last_calibrated  date,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);
alter table gold_scales enable row level security;
drop policy if exists m_read on gold_scales;
drop policy if exists m_write on gold_scales;
create policy m_read on gold_scales for select using (gold_viewer());
create policy m_write on gold_scales for all using (gold_writer()) with check (gold_writer());

-- ---------------------------------------------------------------------------
-- 3. Rebuild the gold tables (they were empty)
-- ---------------------------------------------------------------------------
drop table if exists goldroom_custody cascade;
drop table if exists goldroom_pours cascade;
drop table if exists goldroom_cleanups cascade;
drop function if exists prevent_goldroom_update() cascade;

-- Every seal number ever used.  The primary key blocks reuse.
create table gold_seals (
  seal_no   text primary key check (length(trim(seal_no)) > 0),
  used_at   timestamptz not null default now(),
  used_for  text
);

create table goldroom_cleanups (
  id                  uuid primary key default gen_random_uuid(),
  date                date not null default current_date,
  started_at          timestamptz not null default now(),
  block_id            uuid references mine_blocks(id),
  period_from         date,
  period_to           date,
  volume_washed_m3    numeric,             -- calculated
  expected_grade_g_m3 numeric,             -- copied from the block
  expected_gold_g     numeric,             -- calculated
  goldroom_person     text,
  witness             text,
  mat_condition       text,
  method              text,
  comment             text,
  wet_concentrate_g   numeric check (wet_concentrate_g is null or wet_concentrate_g >= 0),
  dried_concentrate_g numeric check (dried_concentrate_g is null or dried_concentrate_g >= 0),
  cleaned_gold_g      numeric check (cleaned_gold_g is null or cleaned_gold_g >= 0),
  scale_id            uuid references gold_scales(id),
  container_no        text,
  seal_no             text,
  photos              jsonb not null default '{}'::jsonb,   -- {mats:[paths], concentrate:[..], scale:[..]}
  signatures          jsonb not null default '{}'::jsonb,   -- {person:{name,at,image}, witness:{...}}
  recovered_grade_g_m3 numeric,            -- calculated
  variance_pct        numeric,             -- calculated
  variance_comment    text,
  review_needed       boolean not null default false,
  reviewed_by         text,
  reviewed_at         timestamptz,
  review_note         text,
  status              text not null default 'Draft' check (status in ('Draft', 'Closed')),
  closed_at           timestamptz,
  closed_by           text,
  created_by          text default my_name(),
  created_at          timestamptz not null default now(),
  constraint chk_people_differ check (goldroom_person is null or witness is null or lower(trim(goldroom_person)) <> lower(trim(witness))),
  constraint chk_period check (period_from is null or period_to is null or period_to >= period_from)
);
create unique index goldroom_cleanups_container_uniq on goldroom_cleanups (lower(container_no)) where container_no is not null;
create unique index goldroom_cleanups_seal_uniq on goldroom_cleanups (lower(seal_no)) where seal_no is not null;

-- Containers and bars: one row each, one status at a time.
create table gold_items (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('Container', 'Bar')),
  number          text not null,
  seal_no         text,
  weight_g        numeric not null check (weight_g >= 0),
  purity_pct      numeric check (purity_pct is null or purity_pct between 0 and 100),
  status          text not null check (status in ('Cleaned', 'Sealed', 'In safe', 'In transit', 'With buyer', 'Sold', 'Poured')),
  holder          text,                   -- who has it now (person or "Safe")
  seal_hold       boolean not null default false,  -- broken or changed seal: no movement until Manager clears it
  cleanup_id      uuid references goldroom_cleanups(id),
  pour_id         uuid,
  sale_id         uuid,
  in_safe_since   timestamptz,
  last_checked_by text,
  last_checked_at timestamptz,
  created_at      timestamptz not null default now()
);
create unique index gold_items_number_uniq on gold_items (kind, lower(number));

create table goldroom_pours (
  id              uuid primary key default gen_random_uuid(),
  date_of_pour    date not null default current_date,
  container_ids   uuid[] not null default '{}',
  input_weight_g  numeric,                -- calculated from the containers
  bar_weight_g    numeric check (bar_weight_g is null or bar_weight_g >= 0),
  loss_g          numeric generated always as (input_weight_g - bar_weight_g) stored,
  loss_reason     text,
  bar_number      text,
  bar_seal_no     text,
  purity_pct      numeric check (purity_pct is null or purity_pct between 0 and 100),
  poured_by       text,
  witness         text,
  photos          jsonb not null default '{}'::jsonb,   -- {scale:[..], bar:[..]}
  signatures      jsonb not null default '{}'::jsonb,
  status          text not null default 'Draft' check (status in ('Draft', 'Closed')),
  closed_at       timestamptz,
  closed_by       text,
  created_by      text default my_name(),
  created_at      timestamptz not null default now(),
  constraint chk_people_differ check (poured_by is null or witness is null or lower(trim(poured_by)) <> lower(trim(witness)))
);
create unique index goldroom_pours_bar_uniq on goldroom_pours (lower(bar_number)) where bar_number is not null;

-- Every movement or status change of a container or bar.
create table goldroom_custody (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references gold_items(id),
  from_status     text,
  to_status       text not null,
  seal_no         text,
  weight_check_g  numeric check (weight_check_g is null or weight_check_g >= 0),
  from_person     text,
  to_person       text,
  place           text,
  moved_at        timestamptz not null default now(),
  vehicle         text,
  driver          text,
  escort          text,
  destination     text,
  departure_at    timestamptz,
  arrival_confirmed_at timestamptz,
  arrival_confirmed_by text,
  signatures      jsonb not null default '{}'::jsonb,
  note            text,
  source          text,                   -- cleanup, pour, move, sale, adjustment, seal
  source_id       uuid,
  recorded_by     text default my_name(),
  created_at      timestamptz not null default now()
);
create index goldroom_custody_item_idx on goldroom_custody (item_id, moved_at);

create table gold_safe_openings (
  id          uuid primary key default gen_random_uuid(),
  opened_at   timestamptz not null default now(),
  person_1    text not null,
  person_2    text not null,
  reason      text not null check (length(trim(reason)) > 0),
  recorded_by text default my_name(),
  created_at  timestamptz not null default now(),
  constraint chk_two_people check (lower(trim(person_1)) <> lower(trim(person_2)))
);

create table gold_adjustments (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references gold_items(id),
  expected_g   numeric not null,
  counted_g    numeric not null check (counted_g >= 0),
  difference_g numeric generated always as (counted_g - expected_g) stored,
  reason       text not null check (length(trim(reason)) > 0),
  status       text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected')),
  raised_by    text default my_name(),
  raised_by_id uuid default auth.uid(),
  decided_by   text,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);

create table gold_sales (
  id               uuid primary key default gen_random_uuid(),
  sale_date        date not null default current_date,
  buyer            text,
  item_ids         uuid[] not null default '{}',
  weight_sold_g    numeric,               -- calculated from the items
  purity_pct       numeric check (purity_pct is null or purity_pct between 0 and 100),
  assay_ref        text,
  price_per_g      numeric check (price_per_g is null or price_per_g >= 0),
  fees             numeric not null default 0 check (fees >= 0),
  total_amount     numeric generated always as (round(coalesce(weight_sold_g, 0) * coalesce(price_per_g, 0) - fees, 2)) stored,
  payment_received numeric check (payment_received is null or payment_received >= 0),
  payment_date     date,
  finance_ref      text,
  status           text not null default 'Draft' check (status in ('Draft', 'Closed')),
  closed_at        timestamptz,
  closed_by        text,
  created_by       text default my_name(),
  created_at       timestamptz not null default now()
);

create table gold_reconciliations (
  id              uuid primary key default gen_random_uuid(),
  month           date not null unique check (extract(day from month) = 1),
  opening_g       numeric not null default 0,
  recovered_g     numeric not null default 0,
  sold_g          numeric not null default 0,
  closing_g       numeric not null default 0,
  in_transit_g    numeric not null default 0,
  losses_g        numeric not null default 0,
  difference_g    numeric generated always as (round(recovered_g + opening_g - sold_g - closing_g - in_transit_g - losses_g, 3)) stored,
  explanation     text,
  goldroom_signed_by text,
  goldroom_signed_at timestamptz,
  finance_signed_by  text,
  finance_signed_at  timestamptz,
  manager_approved_by text,
  manager_approved_at timestamptz,
  status          text not null default 'Open' check (status in ('Open', 'Closed')),
  created_at      timestamptz not null default now()
);

-- RLS: view Manager, Finance, Goldroom.  Direct writes only where a person types a draft.
do $$
declare t text;
begin
  foreach t in array array['gold_seals','goldroom_cleanups','gold_items','goldroom_pours','goldroom_custody',
                           'gold_safe_openings','gold_adjustments','gold_sales','gold_reconciliations']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy m_read on %I for select using (gold_viewer())', t);
    execute format('create trigger no_delete before delete on %I for each row execute function gold_no_delete()', t);
    execute format('drop trigger if exists zz_audit on %I', t);
    execute format('create trigger zz_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop;
  foreach t in array array['goldroom_cleanups','goldroom_pours','gold_sales','gold_safe_openings']
  loop
    execute format('create policy m_insert on %I for insert with check (gold_writer())', t);
  end loop;
  foreach t in array array['goldroom_cleanups','goldroom_pours','gold_sales']
  loop
    execute format('create policy m_update on %I for update using (gold_writer() and status = %L) with check (gold_writer())', t, 'Draft');
  end loop;
  -- gold_items, goldroom_custody, gold_seals, gold_adjustments, gold_reconciliations:
  -- written only by the functions below (security definer).
end $$;

-- future dates blocked on records of work done
drop trigger if exists trg_no_future_date on goldroom_cleanups;
create trigger trg_no_future_date before insert or update of date on goldroom_cleanups
  for each row execute function block_future_date();
create or replace function block_future_named_date() returns trigger language plpgsql as $$
declare v date;
begin
  v := (to_jsonb(new)->>tg_argv[0])::date;
  if v > (now() at time zone 'Africa/Harare')::date then
    raise exception '% cannot be in the future', initcap(replace(tg_argv[0], '_', ' '));
  end if;
  return new;
end $$;
create trigger trg_no_future_date before insert or update on goldroom_pours
  for each row execute function block_future_named_date('date_of_pour');
create trigger trg_no_future_date before insert or update on gold_sales
  for each row execute function block_future_named_date('sale_date');

-- ---------------------------------------------------------------------------
-- 4. Volume washed since the last clean-up, and clean-up due
-- ---------------------------------------------------------------------------
create or replace function gold_volume_washed(p_block uuid, p_from date, p_to date)
returns numeric language plpgsql stable security definer set search_path = public as $$
begin
  if not gold_viewer() then raise exception 'Gold figures are for Manager, Finance and Goldroom only'; end if;
  return coalesce((select sum(gravel_washed_m3) from production_logs
                    where (p_block is null or block_id = p_block)
                      and date > coalesce(p_from, '-infinity'::date) and date <= coalesce(p_to, current_date)), 0);
end $$;
grant execute on function gold_volume_washed(uuid, date, date) to authenticated;

-- Last closed clean-up for a block (or any block), plant hours and volume since then.
create or replace function gold_cleanup_status(p_block uuid default null)
returns table (last_cleanup date, plant_hours numeric, volume_washed_m3 numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_last date;
begin
  if not gold_viewer() then raise exception 'Gold figures are for Manager, Finance and Goldroom only'; end if;
  select max(coalesce(period_to, date)) into v_last from goldroom_cleanups
   where status = 'Closed' and (p_block is null or block_id = p_block);
  return query
    select v_last,
           coalesce((select sum(plant_runtime_hrs) from production_logs
                      where date > coalesce(v_last, '-infinity'::date)), 0),
           gold_volume_washed(p_block, v_last, current_date);
end $$;
grant execute on function gold_cleanup_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Clean-up: calculations, closing rules, container into the safe
-- ---------------------------------------------------------------------------
create or replace function gold_custody_entry(p_item uuid, p_from text, p_to text, p_seal text, p_weight numeric,
                                              p_from_person text, p_to_person text, p_place text,
                                              p_source text, p_source_id uuid, p_note text default null,
                                              p_signatures jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into goldroom_custody (item_id, from_status, to_status, seal_no, weight_check_g, from_person, to_person, place,
                                source, source_id, note, signatures)
  values (p_item, p_from, p_to, p_seal, p_weight, p_from_person, p_to_person, p_place, p_source, p_source_id, p_note,
          coalesce(p_signatures, '{}'::jsonb));
end $$;
revoke all on function gold_custody_entry(uuid, text, text, text, numeric, text, text, text, text, uuid, text, jsonb) from public, anon, authenticated;

create or replace function gold_cleanup_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_last date;
begin
  if tg_op = 'UPDATE' and old.status = 'Closed' then
    if current_setting('app.gold_review', true) = 'on' then return new; end if;
    raise exception 'A closed clean-up cannot be changed. Make a correction entry instead.';
  end if;
  if tg_op = 'INSERT' and new.status <> 'Draft' then
    raise exception 'A new clean-up starts as Draft';
  end if;
  -- calculations (nobody types these)
  if new.block_id is not null then
    select max(coalesce(period_to, date)) into v_last from goldroom_cleanups
     where status = 'Closed' and block_id = new.block_id and id <> new.id;
    new.period_from := coalesce(new.period_from, v_last + 1);
    new.period_to   := coalesce(new.period_to, new.date);
    new.volume_washed_m3 := coalesce((select sum(gravel_washed_m3) from production_logs
                                       where block_id = new.block_id
                                         and date >= coalesce(new.period_from, '-infinity'::date)
                                         and date <= new.period_to), 0);
    select expected_grade_g_m3 into new.expected_grade_g_m3 from mine_block_grades where block_id = new.block_id;
  end if;
  new.expected_gold_g := case when new.expected_grade_g_m3 is not null and new.volume_washed_m3 is not null
                              then round(new.volume_washed_m3 * new.expected_grade_g_m3, 3) end;
  new.recovered_grade_g_m3 := case when coalesce(new.volume_washed_m3, 0) > 0 and new.cleaned_gold_g is not null
                                   then round(new.cleaned_gold_g / new.volume_washed_m3, 4) end;
  new.variance_pct := case when coalesce(new.expected_grade_g_m3, 0) > 0 and new.recovered_grade_g_m3 is not null
                           then round((new.recovered_grade_g_m3 - new.expected_grade_g_m3) / new.expected_grade_g_m3 * 100, 1) end;
  new.review_needed := coalesce(abs(new.variance_pct) > 25, false);

  if new.status = 'Closed' then
    if new.block_id is null then raise exception 'Block is required'; end if;
    if coalesce(trim(new.goldroom_person), '') = '' or coalesce(trim(new.witness), '') = '' then
      raise exception 'Goldroom person and witness are both required';
    end if;
    if new.cleaned_gold_g is null or new.wet_concentrate_g is null or new.dried_concentrate_g is null then
      raise exception 'Wet concentrate, dried concentrate and cleaned gold weights are required';
    end if;
    if new.scale_id is null then raise exception 'Scale is required'; end if;
    if coalesce(trim(new.container_no), '') = '' or coalesce(trim(new.seal_no), '') = '' then
      raise exception 'Container number and seal number are required';
    end if;
    if jsonb_array_length(coalesce(new.photos->'mats', '[]')) = 0
       or jsonb_array_length(coalesce(new.photos->'concentrate', '[]')) = 0
       or jsonb_array_length(coalesce(new.photos->'scale', '[]')) = 0 then
      raise exception 'Photos of the mats, the concentrate and the scale reading are all required to close';
    end if;
    if new.signatures->'person' is null or new.signatures->'witness' is null then
      raise exception 'Goldroom person and witness must both sign';
    end if;
    if new.review_needed and coalesce(trim(new.variance_comment), '') = '' then
      raise exception 'Variance is more than 25 percent: a Goldroom comment is required';
    end if;
    new.closed_at := now();
    new.closed_by := my_name();
  end if;
  return new;
end $$;
create trigger trg_cleanup_before before insert or update on goldroom_cleanups
  for each row execute function gold_cleanup_before();

create or replace function gold_cleanup_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_item uuid;
begin
  if new.status = 'Closed' and (tg_op = 'INSERT' or old.status <> 'Closed') then
    begin
      insert into gold_seals (seal_no, used_for) values (trim(new.seal_no), 'Clean-up container ' || new.container_no);
    exception when unique_violation then
      raise exception 'Seal number % has been used before. Use a new seal.', new.seal_no;
    end;
    insert into gold_items (kind, number, seal_no, weight_g, status, holder, cleanup_id, in_safe_since)
    values ('Container', trim(new.container_no), trim(new.seal_no), new.cleaned_gold_g, 'In safe', 'Safe', new.id, now())
    returning id into v_item;
    perform gold_custody_entry(v_item, null, 'Cleaned', null, new.cleaned_gold_g, null, new.goldroom_person, 'Gold room', 'cleanup', new.id);
    perform gold_custody_entry(v_item, 'Cleaned', 'Sealed', new.seal_no, new.cleaned_gold_g, new.goldroom_person, new.goldroom_person, 'Gold room', 'cleanup', new.id);
    perform gold_custody_entry(v_item, 'Sealed', 'In safe', new.seal_no, new.cleaned_gold_g, new.goldroom_person, 'Safe', 'Safe', 'cleanup', new.id,
                               'Placed in safe; witness ' || new.witness, new.signatures);
  end if;
  return new;
end $$;
create trigger trg_cleanup_after after insert or update on goldroom_cleanups
  for each row execute function gold_cleanup_after();

-- Manager reviews a large variance (after closing).
create or replace function gold_review_cleanup(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Manager') then raise exception 'Only the Manager reviews a clean-up variance'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Write a review note'; end if;
  perform set_config('app.gold_review', 'on', true);
  update goldroom_cleanups set reviewed_by = my_name(), reviewed_at = now(), review_note = trim(p_note)
   where id = p_id and status = 'Closed';
  if not found then raise exception 'Closed clean-up not found'; end if;
  perform set_config('app.gold_review', 'off', true);
end $$;
grant execute on function gold_review_cleanup(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Pour: containers become one bar.  Never creates gold.
-- ---------------------------------------------------------------------------
create or replace function gold_pour_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bad int;
begin
  if tg_op = 'UPDATE' and old.status = 'Closed' then
    raise exception 'A closed pour cannot be changed. Make a correction entry instead.';
  end if;
  if tg_op = 'INSERT' and new.status <> 'Draft' then raise exception 'A new pour starts as Draft'; end if;
  new.input_weight_g := (select sum(weight_g) from gold_items where id = any(new.container_ids));
  if new.status = 'Closed' then
    if cardinality(new.container_ids) = 0 then raise exception 'Pick at least one container to pour'; end if;
    select count(*) into v_bad from unnest(new.container_ids) c
     where not exists (select 1 from gold_items i where i.id = c and i.kind = 'Container' and i.status = 'In safe' and not i.seal_hold);
    if v_bad > 0 then raise exception 'Every container must be in the safe, sealed and not on hold'; end if;
    if new.bar_weight_g is null then raise exception 'Poured bar weight is required'; end if;
    if new.bar_weight_g > new.input_weight_g then
      raise exception 'Bar weight (% g) cannot be more than the input weight (% g): pouring never creates gold',
        new.bar_weight_g, new.input_weight_g;
    end if;
    if new.bar_weight_g < new.input_weight_g and coalesce(trim(new.loss_reason), '') = '' then
      raise exception 'Explain the pour loss of % g', new.input_weight_g - new.bar_weight_g;
    end if;
    if coalesce(trim(new.bar_number), '') = '' or coalesce(trim(new.bar_seal_no), '') = '' then
      raise exception 'Bar number and bar seal number are required';
    end if;
    if coalesce(trim(new.poured_by), '') = '' or coalesce(trim(new.witness), '') = '' then
      raise exception 'Person pouring and witness are both required';
    end if;
    if jsonb_array_length(coalesce(new.photos->'scale', '[]')) = 0 or jsonb_array_length(coalesce(new.photos->'bar', '[]')) = 0 then
      raise exception 'Photos of the scale and the bar are required to close';
    end if;
    if new.signatures->'person' is null or new.signatures->'witness' is null then
      raise exception 'Person pouring and witness must both sign';
    end if;
    new.closed_at := now();
    new.closed_by := my_name();
  end if;
  return new;
end $$;
create trigger trg_pour_before before insert or update on goldroom_pours
  for each row execute function gold_pour_before();

create or replace function gold_pour_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bar uuid; r record;
begin
  if new.status = 'Closed' and (tg_op = 'INSERT' or old.status <> 'Closed') then
    begin
      insert into gold_seals (seal_no, used_for) values (trim(new.bar_seal_no), 'Bar ' || new.bar_number);
    exception when unique_violation then
      raise exception 'Seal number % has been used before. Use a new seal.', new.bar_seal_no;
    end;
    for r in select * from gold_items where id = any(new.container_ids) for update loop
      update gold_items set status = 'Poured', holder = null, in_safe_since = null, pour_id = new.id where id = r.id;
      perform gold_custody_entry(r.id, 'In safe', 'Poured', r.seal_no, r.weight_g, 'Safe', new.poured_by, 'Gold room', 'pour', new.id,
                                 'Poured into bar ' || new.bar_number);
    end loop;
    insert into gold_items (kind, number, seal_no, weight_g, purity_pct, status, holder, pour_id, in_safe_since)
    values ('Bar', trim(new.bar_number), trim(new.bar_seal_no), new.bar_weight_g, new.purity_pct, 'In safe', 'Safe', new.id, now())
    returning id into v_bar;
    perform gold_custody_entry(v_bar, null, 'In safe', new.bar_seal_no, new.bar_weight_g, new.poured_by, 'Safe', 'Safe', 'pour', new.id,
                               'Bar poured; witness ' || new.witness, new.signatures);
  end if;
  return new;
end $$;
create trigger trg_pour_after after insert or update on goldroom_pours
  for each row execute function gold_pour_after();

-- ---------------------------------------------------------------------------
-- 7. Custody movements (safe -> transport -> buyer, and back)
-- ---------------------------------------------------------------------------
create or replace function gold_move(p_item uuid, p_to_status text, p_seal_no text, p_weight_check numeric,
                                     p_from_person text, p_to_person text, p_place text,
                                     p_transport jsonb default '{}'::jsonb, p_signatures jsonb default '{}'::jsonb,
                                     p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare it gold_items; v_id uuid;
begin
  if not gold_writer() then raise exception 'Only Goldroom can move gold'; end if;
  select * into it from gold_items where id = p_item for update;
  if not found then raise exception 'Container or bar not found'; end if;
  if it.seal_hold then
    raise exception 'This item is on hold for a seal problem. The Manager must approve the next step first.';
  end if;
  if coalesce(trim(p_from_person), '') = '' or coalesce(trim(p_to_person), '') = '' then
    raise exception 'From person and to person are both required';
  end if;
  if lower(trim(p_from_person)) = lower(trim(p_to_person)) then
    raise exception 'From and to cannot be the same person';
  end if;
  if coalesce(trim(p_seal_no), '') <> coalesce(it.seal_no, '') then
    raise exception 'Seal % does not match the last custody record (%). Report a seal problem instead.', p_seal_no, it.seal_no;
  end if;
  if p_weight_check is null or p_weight_check < 0 then raise exception 'Weight check is required'; end if;
  if p_signatures->'from' is null or p_signatures->'to' is null then raise exception 'Both people must sign'; end if;
  if not ((it.status = 'In safe' and p_to_status = 'In transit')
       or (it.status = 'In transit' and p_to_status in ('With buyer', 'In safe'))
       or (it.status = 'With buyer' and p_to_status = 'In safe')) then
    raise exception 'A % item cannot move to %', lower(it.status), lower(p_to_status);
  end if;
  if p_to_status = 'In transit' and (coalesce(p_transport->>'vehicle', '') = '' or coalesce(p_transport->>'driver', '') = ''
       or coalesce(p_transport->>'escort', '') = '' or coalesce(p_transport->>'destination', '') = '') then
    raise exception 'Transport needs vehicle, driver, escort and destination';
  end if;
  insert into goldroom_custody (item_id, from_status, to_status, seal_no, weight_check_g, from_person, to_person, place,
                                vehicle, driver, escort, destination, departure_at, signatures, note, source)
  values (p_item, it.status, p_to_status, it.seal_no, p_weight_check, trim(p_from_person), trim(p_to_person), p_place,
          p_transport->>'vehicle', p_transport->>'driver', p_transport->>'escort', p_transport->>'destination',
          case when p_to_status = 'In transit' then coalesce((p_transport->>'departure_at')::timestamptz, now()) end,
          p_signatures, p_note, 'move')
  returning id into v_id;
  update gold_items set status = p_to_status,
         holder = case when p_to_status = 'In safe' then 'Safe' else trim(p_to_person) end,
         in_safe_since = case when p_to_status = 'In safe' then now() end
   where id = p_item;
  return v_id;
end $$;
grant execute on function gold_move(uuid, text, text, numeric, text, text, text, jsonb, jsonb, text) to authenticated;

create or replace function gold_confirm_arrival(p_custody uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not gold_viewer() then raise exception 'Not allowed'; end if;
  update goldroom_custody set arrival_confirmed_at = now(), arrival_confirmed_by = my_name()
   where id = p_custody and to_status = 'In transit' and arrival_confirmed_at is null;
  if not found then raise exception 'Open transport record not found'; end if;
end $$;
grant execute on function gold_confirm_arrival(uuid) to authenticated;

-- Broken or changed seal: item goes on hold and an incident is opened.
create or replace function gold_report_seal_problem(p_item uuid, p_found_seal text, p_description text)
returns uuid language plpgsql security definer set search_path = public as $$
declare it gold_items; v_inc uuid := gen_random_uuid();
begin
  if not gold_viewer() then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Describe what was found'; end if;
  select * into it from gold_items where id = p_item for update;
  if not found then raise exception 'Container or bar not found'; end if;
  execute 'insert into incidents (id, date, type, severity, location, description, status, created_by) values ($1, current_date, $2, $3, $4, $5, $6, $7)'
    using v_inc, 'Incident', 'High', 'Gold room', format('Gold seal problem on %s %s: expected seal %s, found %s. %s',
                                     lower(it.kind), it.number, it.seal_no, coalesce(nullif(trim(p_found_seal), ''), 'none'), trim(p_description)),
          'Open', my_name();
  update gold_items set seal_hold = true where id = p_item;
  perform gold_custody_entry(p_item, it.status, it.status, p_found_seal, null, null, null, null, 'seal', v_inc,
                             'Seal problem reported: ' || trim(p_description));
  return v_inc;
end $$;
grant execute on function gold_report_seal_problem(uuid, text, text) to authenticated;

-- Manager approves the next step after a seal problem: weigh again and fit a new seal.
create or replace function gold_clear_seal_hold(p_item uuid, p_new_seal text, p_weight numeric, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare it gold_items;
begin
  if not has_role('Manager') then raise exception 'Only the Manager clears a seal hold'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Write what was decided'; end if;
  select * into it from gold_items where id = p_item for update;
  if not it.seal_hold then raise exception 'This item is not on hold'; end if;
  begin
    insert into gold_seals (seal_no, used_for) values (trim(p_new_seal), 'Re-seal ' || it.kind || ' ' || it.number);
  exception when unique_violation then
    raise exception 'Seal number % has been used before. Use a new seal.', p_new_seal;
  end;
  update gold_items set seal_hold = false, seal_no = trim(p_new_seal) where id = p_item;
  perform gold_custody_entry(p_item, it.status, it.status, trim(p_new_seal), p_weight, null, null, null, 'seal', null,
                             'Manager approved re-seal: ' || trim(p_note));
  if p_weight is not null and p_weight <> it.weight_g then
    insert into gold_adjustments (item_id, expected_g, counted_g, reason)
    values (p_item, it.weight_g, p_weight, 'Weight after seal problem: ' || trim(p_note));
  end if;
end $$;
grant execute on function gold_clear_seal_hold(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Safe: openings, checks, adjustments (Manager approves)
-- ---------------------------------------------------------------------------
create or replace function gold_check_item(p_item uuid, p_counted numeric, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare it gold_items;
begin
  if not gold_writer() then raise exception 'Only Goldroom checks the safe'; end if;
  select * into it from gold_items where id = p_item for update;
  if it.status <> 'In safe' then raise exception 'Only items in the safe can be checked'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Counted weight cannot be negative'; end if;
  update gold_items set last_checked_by = my_name(), last_checked_at = now() where id = p_item;
  if p_counted <> it.weight_g then
    if coalesce(trim(p_reason), '') = '' then
      raise exception 'Counted weight differs from the safe list by % g: a reason is required', p_counted - it.weight_g;
    end if;
    insert into gold_adjustments (item_id, expected_g, counted_g, reason) values (p_item, it.weight_g, p_counted, trim(p_reason));
  end if;
end $$;
grant execute on function gold_check_item(uuid, numeric, text) to authenticated;

create or replace function gold_decide_adjustment(p_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare a gold_adjustments;
begin
  if not has_role('Manager') then raise exception 'Only the Manager approves a gold adjustment'; end if;
  select * into a from gold_adjustments where id = p_id for update;
  if a.status <> 'Pending' then raise exception 'This adjustment was already decided'; end if;
  if a.raised_by_id = auth.uid() then raise exception 'You cannot approve your own adjustment'; end if;
  perform set_config('app.gold_adjust', 'on', true);
  update gold_adjustments set status = case when p_approve then 'Approved' else 'Rejected' end,
         decided_by = my_name(), decided_at = now() where id = p_id;
  if p_approve then
    update gold_items set weight_g = a.counted_g where id = a.item_id;
    perform gold_custody_entry(a.item_id, null, (select status from gold_items where id = a.item_id), null, a.counted_g,
                               null, null, 'Safe', 'adjustment', a.id, 'Adjustment approved: ' || a.reason);
  end if;
end $$;
grant execute on function gold_decide_adjustment(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Sale: items leave the safe register; the same gold cannot be sold twice
-- ---------------------------------------------------------------------------
create or replace function gold_sale_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bad int;
begin
  if tg_op = 'UPDATE' and old.status = 'Closed' then
    if current_setting('app.gold_payment', true) = 'on' then return new; end if;
    raise exception 'A closed sale cannot be changed. Make a correction entry instead.';
  end if;
  if tg_op = 'INSERT' and new.status <> 'Draft' then raise exception 'A new sale starts as Draft'; end if;
  new.weight_sold_g := (select sum(weight_g) from gold_items where id = any(new.item_ids));
  if new.status = 'Closed' then
    if cardinality(new.item_ids) = 0 then raise exception 'Pick the containers or bars sold'; end if;
    select count(*) into v_bad from unnest(new.item_ids) c
     where not exists (select 1 from gold_items i where i.id = c and i.status in ('In safe', 'With buyer') and not i.seal_hold);
    if v_bad > 0 then raise exception 'An item in this sale is not available (already sold, poured, in transit or on hold)'; end if;
    if coalesce(trim(new.buyer), '') = '' then raise exception 'Buyer is required'; end if;
    if new.price_per_g is null or new.price_per_g <= 0 then raise exception 'Price per gram is required'; end if;
    new.closed_at := now();
    new.closed_by := my_name();
  end if;
  return new;
end $$;
create trigger trg_sale_before before insert or update on gold_sales
  for each row execute function gold_sale_before();

create or replace function gold_sale_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status = 'Closed' and (tg_op = 'INSERT' or old.status <> 'Closed') then
    for r in select * from gold_items where id = any(new.item_ids) for update loop
      if r.status not in ('In safe', 'With buyer') then
        raise exception '% % has already left the safe or been sold', r.kind, r.number;
      end if;
      update gold_items set status = 'Sold', holder = new.buyer, in_safe_since = null, sale_id = new.id where id = r.id;
      perform gold_custody_entry(r.id, r.status, 'Sold', r.seal_no, r.weight_g, coalesce(r.holder, 'Safe'), new.buyer, null, 'sale', new.id,
                                 'Sold to ' || new.buyer);
    end loop;
  end if;
  return new;
end $$;
create trigger trg_sale_after after insert or update on gold_sales
  for each row execute function gold_sale_after();

-- Finance records the payment on a closed sale.
create or replace function gold_record_payment(p_sale uuid, p_amount numeric, p_date date, p_finance_ref text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Manager', 'Finance') then raise exception 'Only Finance records a gold payment'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Payment cannot be negative'; end if;
  if p_date is null or p_date > (now() at time zone 'Africa/Harare')::date then raise exception 'Payment date cannot be empty or in the future'; end if;
  perform set_config('app.gold_payment', 'on', true);
  update gold_sales set payment_received = p_amount, payment_date = p_date, finance_ref = nullif(trim(p_finance_ref), '')
   where id = p_sale and status = 'Closed';
  if not found then raise exception 'Closed sale not found'; end if;
  perform set_config('app.gold_payment', 'off', true);
end $$;
grant execute on function gold_record_payment(uuid, numeric, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Monthly metal reconciliation
--   recovered + opening safe stock = sold + closing safe stock + in transit + approved losses
-- ---------------------------------------------------------------------------
create or replace function gold_reconcile(p_month date)
returns gold_reconciliations language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; e date; rec gold_reconciliations;
        v_open numeric; v_rec numeric; v_sold numeric; v_close numeric; v_transit numeric; v_loss numeric;
begin
  if not gold_viewer() then raise exception 'Not allowed'; end if;
  e := (m + interval '1 month')::date;
  select * into rec from gold_reconciliations where month = m;
  if found and rec.status = 'Closed' then return rec; end if;
  v_open := coalesce((select closing_g + in_transit_g from gold_reconciliations where month = (m - interval '1 month')::date), 0);
  v_rec  := coalesce((select sum(cleaned_gold_g) from goldroom_cleanups where status = 'Closed' and date >= m and date < e), 0);
  v_sold := coalesce((select sum(weight_sold_g) from gold_sales where status = 'Closed' and sale_date >= m and sale_date < e), 0);
  v_close   := coalesce((select sum(weight_g) from gold_items where status = 'In safe'), 0);
  v_transit := coalesce((select sum(weight_g) from gold_items where status in ('In transit', 'With buyer')), 0);
  v_loss := coalesce((select sum(loss_g) from goldroom_pours where status = 'Closed' and date_of_pour >= m and date_of_pour < e), 0)
          - coalesce((select sum(difference_g) from gold_adjustments where status = 'Approved' and decided_at >= m and decided_at < e), 0);
  insert into gold_reconciliations (month, opening_g, recovered_g, sold_g, closing_g, in_transit_g, losses_g)
  values (m, v_open, v_rec, v_sold, v_close, v_transit, v_loss)
  on conflict (month) do update set opening_g = excluded.opening_g, recovered_g = excluded.recovered_g, sold_g = excluded.sold_g,
     closing_g = excluded.closing_g, in_transit_g = excluded.in_transit_g, losses_g = excluded.losses_g,
     goldroom_signed_by = null, goldroom_signed_at = null, finance_signed_by = null, finance_signed_at = null,
     manager_approved_by = null, manager_approved_at = null
  returning * into rec;
  return rec;
end $$;
grant execute on function gold_reconcile(date) to authenticated;

create or replace function gold_recon_explain(p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('Manager', 'Goldroom', 'Finance') then raise exception 'Not allowed'; end if;
  update gold_reconciliations set explanation = nullif(trim(p_text), ''),
         goldroom_signed_by = null, goldroom_signed_at = null, finance_signed_by = null, finance_signed_at = null,
         manager_approved_by = null, manager_approved_at = null
   where id = p_id and status = 'Open';
  if not found then raise exception 'Open reconciliation not found'; end if;
end $$;
grant execute on function gold_recon_explain(uuid, text) to authenticated;

-- Goldroom signs, Finance signs, Manager approves any loss or adjustment.  Closes when complete.
create or replace function gold_recon_sign(p_id uuid)
returns gold_reconciliations language plpgsql security definer set search_path = public as $$
declare rec gold_reconciliations; v_role text := get_my_role();
begin
  select * into rec from gold_reconciliations where id = p_id for update;
  if not found or rec.status <> 'Open' then raise exception 'Open reconciliation not found'; end if;
  if rec.difference_g <> 0 and coalesce(trim(rec.explanation), '') = '' then
    raise exception 'The difference of % g must be explained before signing', rec.difference_g;
  end if;
  if v_role = 'Goldroom' then
    update gold_reconciliations set goldroom_signed_by = my_name(), goldroom_signed_at = now() where id = p_id;
  elsif v_role = 'Finance' then
    update gold_reconciliations set finance_signed_by = my_name(), finance_signed_at = now() where id = p_id;
  elsif v_role = 'Manager' then
    if rec.goldroom_signed_by is null or rec.finance_signed_by is null then
      raise exception 'Goldroom and Finance sign first';
    end if;
    update gold_reconciliations set manager_approved_by = my_name(), manager_approved_at = now() where id = p_id;
  else
    raise exception 'Only Goldroom, Finance and Manager sign the reconciliation';
  end if;
  select * into rec from gold_reconciliations where id = p_id;
  if rec.goldroom_signed_by is not null and rec.finance_signed_by is not null
     and (rec.manager_approved_by is not null or (rec.losses_g = 0 and rec.difference_g = 0)) then
    update gold_reconciliations set status = 'Closed' where id = p_id returning * into rec;
  end if;
  return rec;
end $$;
grant execute on function gold_recon_sign(uuid) to authenticated;

create or replace function gold_recon_guard() returns trigger language plpgsql as $$
begin
  if old.status = 'Closed' then raise exception 'A closed reconciliation cannot be changed'; end if;
  return new;
end $$;
create trigger trg_recon_guard before update on gold_reconciliations
  for each row execute function gold_recon_guard();

create or replace function gold_adjust_guard() returns trigger language plpgsql as $$
begin
  if old.status <> 'Pending' then raise exception 'A decided adjustment cannot be changed'; end if;
  if current_setting('app.gold_adjust', true) is distinct from 'on' then
    raise exception 'Only the Manager decides an adjustment';
  end if;
  return new;
end $$;
create trigger trg_adjust_guard before update on gold_adjustments
  for each row execute function gold_adjust_guard();

-- ---------------------------------------------------------------------------
-- 11. Photos: private bucket.  Goldroom uploads; gold roles view.  No delete.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gold-photos', 'gold-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;
drop policy if exists gold_photos_read on storage.objects;
drop policy if exists gold_photos_insert on storage.objects;
create policy gold_photos_read on storage.objects for select
  using (bucket_id = 'gold-photos' and public.gold_viewer());
create policy gold_photos_insert on storage.objects for insert
  with check (bucket_id = 'gold-photos' and public.gold_writer());

-- Check result
select 'gold tables ready' as result,
       (select count(*) from pg_tables where schemaname = 'public' and tablename like 'gold%') as gold_tables;
