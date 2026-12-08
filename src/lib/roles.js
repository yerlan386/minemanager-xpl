// Single source of truth for what each role can see in the UI.
// The database enforces the same rules (supabase/harden_rls.sql); this only shapes the screens.
//
// Current accounts use: Manager (everything), Engineer, Finance, HR/Admin, Goldroom.
// Older role names are kept so existing data still works.
const ALL = ['shift', 'shift_write', 'production_write', 'hr_full', 'hr_self', 'onboard',
  'operations', 'maintenance', 'equipment', 'procurement', 'hse', 'regulatory', 'reports',
  'goldroom', 'users', 'security', 'security_pay', 'timesheet', 'planning', 'planning_edit']

export const ROLE_ACCESS = {
  Manager:  ALL,
  Engineer: ['shift', 'shift_write', 'production_write', 'hr_self',
             'operations', 'maintenance', 'equipment', 'procurement_request', 'hse', 'regulatory', 'reports',
             'security', 'planning', 'planning_edit'],
  Finance:  ['shift', 'hr_full', 'onboard', 'timesheet', 'operations', 'equipment', 'procurement', 'reports',
             'security', 'security_pay', 'planning'],
  Goldroom: ['shift', 'goldroom', 'planning'],

  // legacy roles
  Owner: ALL,
  'Mine Manager': ALL.filter(p => p !== 'users'),
  'Camp Manager': ['shift', 'onboard', 'hr_self', 'planning'],
  'Shift Supervisor': ['shift', 'shift_write', 'production_write', 'hr_self', 'operations', 'maintenance', 'equipment', 'hse', 'planning'],
  Metallurgist: ['shift', 'goldroom', 'hr_self', 'planning'],
  'HSE Officer': ['shift', 'hse', 'regulatory', 'reports', 'hr_self', 'planning'],
  'HR/Admin': ['hr_full', 'onboard', 'timesheet', 'planning'],   // hr@celestium.zw
}

export const ACCOUNT_ROLES = ['Manager', 'Engineer', 'Finance', 'HR/Admin', 'Goldroom']

export function can(user, perm) {
  return !!user && (ROLE_ACCESS[user.role] ?? []).includes(perm)
}
