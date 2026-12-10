// Njeni Equipment Tracker (V3) formulas, worked out from the app's records.
//   Daily Log:  equipment cost for the day = day hours x day rate + night hours x night rate + shifts x shift rate
//   Fuel Log:   fuel cost = litres x price per litre
//   Payments:   balance on invoice = invoiced - paid
//   Pivot 1:    hire cost by contractor and machine type, day/night hours, shifts, downtime
//   Pivot 2:    fuel by contractor, split by who paid (mine or contractor), average price = cost / litres
//   Pivot 3:    total accrued = hire cost + fuel supplied by the mine; accrued not invoiced = accrued - invoiced;
//               invoiced not paid = invoiced - paid; balance outstanding = accrued - paid
const n = v => Number(v || 0)

export const MACHINE_TYPES = ['Excavator', 'Front End Loader', 'Tipper', 'Dozer', 'Grader', 'ADT', 'Water bowser', 'Generator', 'Pump', 'Other']
export const PAYMENT_METHODS = ['Bank transfer', 'Cash', 'Cheque', 'Mobile money', 'Other']

/** Machine group used by the pivots: Excavator, Loader, Tipper or Other. */
export function typeGroup(type = '') {
  if (/excavat/i.test(type)) return 'Excavator'
  if (/loader|fel\b/i.test(type)) return 'Loader'
  if (/tipper|truck|dump|adt/i.test(type)) return 'Tipper'
  return 'Other'
}

/** Cost for a day as on the Daily Log sheet (rates from the register). Owned machines cost 0. */
export function dayCost(m, { day = 0, night = 0, shifts = 0 } = {}) {
  if (!m || m.ownership !== 'Hired') return 0
  if (m.paid_per === 'Day') return (n(day) > 0 || n(night) > 0) ? n(m.day_rate) : 0
  if (m.paid_per === 'Shift') return n(shifts) * n(m.shift_rate)
  return n(day) * n(m.day_rate) + n(night) * n(m.night_rate) + n(shifts) * n(m.shift_rate)
}

/** One row per machine per day (Daily Log sheet) from the per-shift hour log rows. */
export function dailyRows(logs = [], machines = []) {
  const byId = Object.fromEntries(machines.map(m => [m.id, m]))
  const out = {}
  for (const l of logs) {
    const k = `${l.date}|${l.equipment_id}`
    const m = byId[l.equipment_id] || {}
    const r = (out[k] ||= { key: k, date: l.date, equipment_id: l.equipment_id, type: m.type || '—', contractor: m.contractor || (m.ownership === 'Owned' ? 'Njeni (own)' : '—'),
      ownership: m.ownership, day: 0, night: 0, shifts: 0, downtime: 0, cost: 0, work: [], notes: [], ids: [],
      day_rate: m.day_rate, night_rate: m.night_rate, shift_rate: m.shift_rate })
    if (l.shift === 'Night') r.night += n(l.hours_worked); else r.day += n(l.hours_worked)
    r.shifts += n(l.shifts); r.downtime += n(l.downtime_hours); r.cost += n(l.expected_cost); r.ids.push(l.id)
    if (l.work_done) r.work.push(l.work_done)
    if (l.fault_noticed) r.notes.push(l.fault_noticed)
  }
  return Object.values(out).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.equipment_id.localeCompare(b.equipment_id)))
}

export const contractorOf = m => (m ? (m.contractor || (m.ownership === 'Owned' ? 'Njeni (own)' : 'No contractor set')) : 'Unknown machine')
export const fuelPaidBy = f => (f.paid_by === 'Contractor' ? 'Contractor' : 'Mine')

/** The three pivot tables, one row per contractor. */
export function contractorPivots({ machines = [], logs = [], fuel = [], payments = [], invoices = [], contractors = [] }) {
  const byId = Object.fromEntries(machines.map(m => [m.id, m]))
  const names = new Set([...contractors.map(c => c.company), ...machines.map(contractorOf), ...payments.map(p => p.contractor)].filter(Boolean))
  const blank = name => ({ name, Excavator: 0, Loader: 0, Tipper: 0, Other: 0, hire: 0, day: 0, night: 0, shifts: 0, downtime: 0,
    litres: 0, fuelCost: 0, mineL: 0, mineCost: 0, conL: 0, conCost: 0, fuellings: 0, invoiced: 0, paid: 0 })
  const rows = Object.fromEntries([...names].map(x => [x, blank(x)]))
  const row = name => (rows[name] ||= blank(name))
  for (const l of logs) {
    const m = byId[l.equipment_id]; const r = row(contractorOf(m)); const c = n(l.expected_cost)
    r[typeGroup(m?.type)] += c; r.hire += c
    if (l.shift === 'Night') r.night += n(l.hours_worked); else r.day += n(l.hours_worked)
    r.shifts += n(l.shifts); r.downtime += n(l.downtime_hours)
  }
  for (const f of fuel) {
    const r = row(contractorOf(byId[f.equipment_id]))
    r.litres += n(f.litres); r.fuelCost += n(f.cost); r.fuellings += 1
    if (fuelPaidBy(f) === 'Mine') { r.mineL += n(f.litres); r.mineCost += n(f.cost) } else { r.conL += n(f.litres); r.conCost += n(f.cost) }
  }
  for (const p of payments) { const r = row(p.contractor); r.invoiced += n(p.amount_invoiced); r.paid += n(p.amount_paid) }
  for (const i of invoices) { const r = row(i.supplier || contractorOf(byId[i.equipment_id])); r.invoiced += n(i.invoice_amount); if (i.status === 'Paid') r.paid += n(i.invoice_amount) }
  return Object.values(rows).map(r => {
    const accrued = r.hire + r.mineCost
    return { ...r, avgPrice: r.litres > 0 ? r.fuelCost / r.litres : null, accrued, notInvoiced: accrued - r.invoiced, notPaid: r.invoiced - r.paid, outstanding: accrued - r.paid }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export function sumBy(rows, k) { return rows.reduce((s, r) => s + n(r[k]), 0) }
export const inRange = (from, to) => r => (!from || r.date >= from) && (!to || r.date <= to)
