import { useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { money } from '../../lib/gold'

export { money }
export const MACHINE_STATUSES = ['Working', 'Idle', 'Down', 'In workshop', 'Off site']
export const JOB_STATUSES = ['Open', 'In progress', 'Waiting for parts', 'Done', 'Closed']
export const PRIORITIES = ['Low', 'Medium', 'High', 'Machine down']
export const CAUSES = ['Wear', 'Operator error', 'Lack of service', 'Accident', 'Parts failure', 'Tyre', 'Electrical', 'Hydraulic', 'Other']
export const DOC_KINDS = ['Registration', 'Insurance', 'Hire contract', 'Fitness', 'Other']
// days a job card may stay open before it counts as overdue
export const PRIORITY_DAYS = { 'Machine down': 1, High: 3, Medium: 7, Low: 14 }

const TRACKED = /excavator|dozer|grader|tractor|crawler/i
/** Pre-start checklist by machine type. Brakes, steering, seat belt and safety items are safety-critical (the server decides). */
export function checklistFor(type = '') {
  const base = ['Engine oil', 'Coolant / water', TRACKED.test(type) ? 'Tracks' : 'Tyres', 'Leaks', 'Brakes', 'Lights', 'Seat belt', 'Safety items']
  if (/truck|tipper|adt/i.test(type)) base.push('Steering', 'Tipper / body')
  if (/excavator|loader/i.test(type)) base.push('Bucket and pins', 'Hydraulics')
  if (/gen/i.test(type)) return ['Engine oil', 'Coolant / water', 'Leaks', 'Fuel level', 'Battery', 'Safety items']
  return base
}
export const CRITICAL = ['Brakes', 'Steering', 'Safety items', 'Seat belt']

export function useFleetRole() {
  const { user } = useAuth()
  const r = user?.role
  return { user, canWrite: r === 'Manager' || r === 'Engineer', isManager: r === 'Manager', isFinance: r === 'Finance', isEngineer: r === 'Engineer' }
}

export function ErrorBox({ children }) {
  if (!children) return null
  return <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{children}</div>
}

export const statusColor = s => ({ Working: 'green', Idle: 'gray', Down: 'red', 'In workshop': 'amber', 'Off site': 'gray',
  Open: 'red', 'In progress': 'blue', 'Waiting for parts': 'amber', Done: 'blue', Closed: 'green',
  Overdue: 'red', 'Due soon': 'amber', OK: 'green', 'No rule': 'gray', Received: 'amber', Paid: 'green' }[s] || 'gray')

export const num = v => (v === '' || v === null || v === undefined ? null : Number(v))
export const fmt = (v, d = 1) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d }))

// Every list can be downloaded as a spreadsheet (CSV) from what is on screen.
export function Table({ head, children, foot, exportName }) {
  const ref = useRef(null)
  function download() {
    const t = ref.current; if (!t) return
    const esc = v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
    const lines = [...t.querySelectorAll('tr')].map(tr => [...tr.querySelectorAll('th,td')].map(c => esc((c.innerText || '').replace(/\s+/g, ' ').trim())).join(','))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    a.download = `${exportName || (document.title.split('|')[0].trim() || 'list')}-${new Date().toISOString().slice(0, 10)}.csv`.replace(/\s+/g, '-').toLowerCase()
    a.click(); URL.revokeObjectURL(a.href)
  }
  return (
    <div className="card overflow-x-auto p-0 relative">
      <button type="button" onClick={download} title="Download this list as a spreadsheet (CSV)"
        className="absolute right-1.5 top-1.5 text-[11px] font-semibold text-gray-500 hover:text-navy bg-white/90 rounded px-1.5 py-0.5 print:hidden">CSV</button>
      <table ref={ref} className="w-full text-sm">
        <thead className="bg-slate text-left"><tr>{head.map((h, i) => <th key={i} className={`p-2 ${h.r ? 'text-right' : ''} ${i === head.length - 1 ? 'pr-12' : ''}`}>{h.l ?? h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
        {foot}
      </table>
    </div>
  )
}
