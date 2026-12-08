-- ============================================================
-- MineManager XPL — Njeni start-up plan (Gantt) + staff directory
-- Run after ops_tables.sql. Safe to re-run.
-- ============================================================

-- Staff directory: names/roles only (no pay), for pick-lists on every screen.
-- The view runs as its owner so Goldroom etc. can see names without reading pay rates.
create or replace view staff_directory with (security_barrier) as
  select id, name, role, department, status
  from employees
  where auth.uid() is not null;
revoke all on staff_directory from anon;
grant select on staff_directory to authenticated;

-- Plan items: phases, tasks and milestones for starting operations
create table if not exists plan_tasks (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  kind           text not null default 'Task' check (kind in ('Phase','Task','Milestone')),
  phase_id       uuid references plan_tasks(id) on delete set null,   -- parent phase
  responsible_id text references employees(id) on delete set null,
  responsible    text,                                                -- free text if not on staff (contractor etc.)
  start_date     date,
  end_date       date,
  deadline       date,
  status         text not null default 'Not started'
                   check (status in ('Not started','In progress','Blocked','Done','Cancelled')),
  progress       integer not null default 0 check (progress between 0 and 100),
  depends_on     uuid[] not null default '{}',
  priority       text default 'Normal' check (priority in ('Low','Normal','High','Critical')),
  notes          text,
  sort_order     integer default 0,
  created_by     uuid default auth.uid(),
  created_at     timestamptz default now(),
  updated_at     timestamptz default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index if not exists plan_tasks_phase_idx on plan_tasks(phase_id);

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_plan_tasks_touch on plan_tasks;
create trigger trg_plan_tasks_touch before update on plan_tasks
  for each row execute function touch_updated_at();

alter table plan_tasks enable row level security;
-- Everyone signed in can see the plan; admins (Manager etc.) and Engineer edit it.
drop policy if exists "rbac_read"   on plan_tasks;
drop policy if exists "rbac_insert" on plan_tasks;
drop policy if exists "rbac_update" on plan_tasks;
drop policy if exists "rbac_delete" on plan_tasks;
create policy "rbac_read"   on plan_tasks for select using (auth.uid() is not null);
create policy "rbac_insert" on plan_tasks for insert with check (has_role('Owner','Mine Manager','Manager','Engineer'));
create policy "rbac_update" on plan_tasks for update using (has_role('Owner','Mine Manager','Manager','Engineer'))
                                                with check (has_role('Owner','Mine Manager','Manager','Engineer'));
create policy "rbac_delete" on plan_tasks for delete using (has_role('Owner','Mine Manager','Manager'));
