// What each role can see and do in the app. The database enforces the same rules
// (supabase/v1_step1_roles_audit.sql); this file only shapes the screens.
//
// Only six roles exist. Job titles live on the employee record and never create roles.
// Manager has full access (Earl, 8 Dec 2026).
export const APP_ROLES = ['Manager', 'Engineer', 'HR', 'Finance', 'Goldroom', 'HSE']

const ALL = ['shift', 'shift_write', 'production_write', 'hr_full', 'hr_self', 'onboard', 'pay',
  'operations', 'maintenance', 'equipment', 'equipment_write', 'procurement', 'procurement_request',
  'hse', 'hse_write', 'regulatory', 'reports', 'goldroom', 'goldroom_write', 'users', 'audit',
  'security', 'security_pay', 'timesheet', 'planning', 'planning_edit', 'finance', 'stores', 'stores_write', 'training', 'earthmoving']

export const ROLE_ACCESS = {
  Manager:  ALL,
  Engineer: ['shift', 'production_write', 'operations', 'maintenance', 'equipment', 'equipment_write',
             'procurement_request', 'hse', 'regulatory', 'reports', 'security', 'planning', 'planning_edit',
             'stores', 'stores_write', 'training', 'earthmoving'],
  HR:       ['hr_full', 'onboard', 'pay', 'timesheet', 'procurement_request', 'planning', 'reports'],
  Finance:  ['hr_full', 'pay', 'timesheet', 'operations', 'equipment', 'procurement', 'procurement_request', 'reports',
             'security', 'security_pay', 'goldroom', 'planning', 'finance', 'stores', 'earthmoving'],
  Goldroom: ['goldroom', 'goldroom_write', 'procurement_request', 'planning', 'reports'],
  HSE:      ['shift', 'hse', 'hse_write', 'regulatory', 'reports', 'security', 'procurement_request', 'planning', 'training', 'earthmoving'],
}

export function can(user, perm) {
  return !!user && user.active !== false && (ROLE_ACCESS[user.role] ?? []).includes(perm)
}

// Gold appears only for Manager, Finance and Goldroom. Pay only for Manager, HR and Finance.
export const seesGold = user => can(user, 'goldroom')
export const seesPay = user => can(user, 'pay')
