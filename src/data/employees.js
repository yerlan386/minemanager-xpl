// Reference lists for the employee register. No personal names live in code:
// staff come from the database (employees table / staff_directory view).
export { APP_ROLES as SYSTEM_ROLES } from '../lib/roles'

export const DEPARTMENTS = [
  'Production Leadership',
  'HSE',
  'Geology',
  'Admin & Support',
  'Plant Operations',
  'Mining & Earthmoving',
  'Maintenance'
]

// Job titles (stored on the employee record). These are not app roles.
export const JOB_TITLES = [
  'Director',
  'Site Manager',
  'Mine Engineer',
  'Geologist',
  'Plant Supervisor',
  'Gold Room Officer',
  'Safety Officer',
  'HR Officer',
  'Accounts Officer',
  'Camp Supervisor',
  'Plant Operator',
  'Artisan',
  'Driver',
  'Security',
  'Excavator Operator',
  'Dump Truck Driver',
  'Dozer Operator',
  'General Worker'
]
export const ROLES = JOB_TITLES

// Demo mode only (no database configured). Kept empty: no sample people.
export const EMPLOYEES = []
export const DEMO_USERS = []
