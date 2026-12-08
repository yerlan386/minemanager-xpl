// Number and date checks shared by every form (build instructions, section 2).
// Each rule returns a plain-words message or null. The database runs the same
// checks (supabase/v1_step1_roles_audit.sql), so a wrong number is refused even
// if it gets past the screen.
import { format } from 'date-fns'

const num = v => (v === '' || v === null || v === undefined ? null : Number(v))

export const rules = {
  required: (label) => v => (v === '' || v === null || v === undefined ? `${label} is required.` : null),
  nonNegative: (label) => v => {
    const n = num(v); if (n === null) return null
    if (Number.isNaN(n)) return `${label} must be a number.`
    return n < 0 ? `${label} cannot be negative.` : null
  },
  positive: (label) => v => {
    const n = num(v); if (n === null) return null
    if (Number.isNaN(n)) return `${label} must be a number.`
    return n <= 0 ? `${label} must be more than zero.` : null
  },
  wholeNumber: (label) => v => {
    const n = num(v); if (n === null) return null
    return Number.isInteger(n) ? null : `${label} must be a whole number.`
  },
  hoursInDay: (label) => v => {
    const n = num(v); if (n === null) return null
    if (n < 0) return `${label} cannot be negative.`
    return n > 24 ? `${label} cannot be more than 24 hours in one day.` : null
  },
  maxValue: (label, max, unit = '') => v => {
    const n = num(v); if (n === null) return null
    return n > max ? `${label} cannot be more than ${max}${unit}.` : null
  },
  percent: (label) => v => {
    const n = num(v); if (n === null) return null
    return n < 0 || n > 100 ? `${label} must be between 0 and 100.` : null
  },
  notFuture: (label = 'Date') => v => (v && v > today() ? `${label} cannot be in the future.` : null),
  endAfterStart: (startLabel, endLabel) => (end, start) =>
    start && end && end <= start ? `${endLabel} must be after ${startLabel.toLowerCase()}.` : null,
}

export function today() { return format(new Date(), 'yyyy-MM-dd') }

/** Run a { field: [rule, ...] } map over a record. Returns { field: message } for the first failing rule per field. */
export function check(record, schema) {
  const errors = {}
  for (const [field, list] of Object.entries(schema)) {
    for (const rule of list) {
      const msg = rule(record[field], record)
      if (msg) { errors[field] = msg; break }
    }
  }
  return errors
}

/** Throw the first rule failure as an Error (for save handlers that show one message). */
export function assertValid(record, schema) {
  const first = Object.values(check(record, schema))[0]
  if (first) throw new Error(first)
}

/** Minutes between two "HH:MM" times, or null. */
export function minutesBetween(start, end) {
  if (!start || !end) return null
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  return (eh * 60 + em) - (sh * 60 + sm)
}

// Database messages turned into plain words.
const DB_MESSAGES = [
  [/equipment_daily_log_equipment_id_date_shift_key/, 'There is already a log for this machine, date and shift.'],
  [/prestart_checks_equipment_id_date_shift_key/, 'This machine already has a pre-start check for this date and shift.'],
  [/hire_invoices_equipment_id_invoice_no_key/, 'This invoice number is already recorded for this machine.'],
  [/fuel_dips_date_key/, 'A dip is already recorded for this date.'],
  [/equipment_pkey/, 'This fleet number is already used.'],
  [/contractors_company_key/, 'This contractor is already in the register.'],
  [/dump_place_check/, 'Dump place is required.'],
  [/area_check/, 'Say which area of the block.'],
  [/(pump_hours|generator_hours)_check/, 'Pump and generator hours must be between 0 and 24.'],
  [/outage_minutes_check/, 'Outage minutes must be between 0 and 1,440.'],
  [/production_logs_date_shift_uniq/, 'There is already a shift log for this date and shift. Open it instead.'],
  [/chk_done_comment/, 'Write how the action was done.'],
  [/chk_load_size/, 'Load size must be more than zero.'],
  [/chk_hours_0_24|chk_runtime_0_24/, 'Hours cannot be more than 24 in one day, or negative.'],
  [/chk_downtime_le_day/, 'Hours worked plus downtime cannot be more than 24 in one day.'],
  [/chk_litres_pos/, 'Litres must be more than zero.'],
  [/chk_.*nonneg|chk_qty_pos|chk_counts_nonneg/, 'Numbers cannot be negative.'],
  [/chk_end_after_start/, 'The end date must be on or after the start date.'],
  [/shift_handovers.*chk_people_differ/, 'Outgoing and incoming person cannot be the same.'],
  [/chk_people_differ/, 'The witness must be a different person.'],
  [/chk_people_on_submit/, 'Pick both the outgoing and incoming person before submitting.'],
  [/chk_days_range/, 'Days must be between 0 and 31.'],
  [/production_logs_date_shift_uniq/, 'A production log for this date and shift already exists. Open that one instead.'],
  [/goldroom_cleanups_container_uniq/, 'This container number is already used.'],
  [/goldroom_cleanups_seal_uniq|gold_seals_pkey/, 'This seal number has been used before. Use a new seal.'],
  [/goldroom_pours_bar_uniq|gold_items_number_uniq/, 'This bar or container number is already used.'],
  [/chk_washed_nonneg/, 'Gravel washed cannot be negative.'],
  [/chk_two_people/, 'Two different people must be present.'],
  [/chk_weight_nonneg/, 'Weight cannot be negative.'],
  [/duplicate key/, 'This record already exists.'],
  [/row-level security|permission denied|42501/, 'Your role is not allowed to do this.'],
  [/JWT|not signed in/i, 'Your sign-in has expired. Sign in again.'],
]

export function friendlyError(error) {
  if (!error) return ''
  const msg = String(error.message || error)
  for (const [re, text] of DB_MESSAGES) if (re.test(msg) || re.test(error.code || '')) return text
  // Messages raised by our own database checks are already plain words.
  return msg
}
