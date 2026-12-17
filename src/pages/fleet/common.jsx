import { useRef, useState, Children, isValidElement, cloneElement } from 'react'
import { DateText } from '../../components/ui/DateText'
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
/** Plain text of a rendered cell, for sorting. Dates sort by the real date, and data-sort wins. */
function cellText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(cellText).join('')
  if (isValidElement(node)) {
    if (node.props['data-sort'] !== undefined) return String(node.props['data-sort'])
    if (node.type === DateText) return node.props.iso || ''
    return cellText(node.props.children)
  }
  return ''
}
function sortValue(cell) {
  const t = cellText(cell).trim()
  const n = t.replace(/[$,\s]|m³|h$|L$|%/g, '')
  if (/^-?\d+(\.\d+)?$/.test(n)) return Number(n)
  return t === '—' ? '' : t.toLowerCase()
}

/**
 * Every list: tap a column heading to sort (again to reverse, a third time for the normal order).
 * Headings and the totals row stay in view while the list scrolls; on phones the first column stays put.
 * Rows with data-group (day subtotals) only show in the normal order.
 */
export function Table({ head, children, foot, exportName }) {
  const ref = useRef(null)
  const [sort, setSort] = useState(null) // { i, dir }
  function download() {
    const t = ref.current; if (!t) return
    const esc = v => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
    const lines = [...t.querySelectorAll('tr')].filter(tr => !tr.dataset.group).map(tr => [...tr.querySelectorAll('th,td')].map(c => esc((c.innerText || '').replace(/[▲▼]/g, '').replace(/\s+/g, ' ').trim())).join(','))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    a.download = `${exportName || (document.title.split('|')[0].trim() || 'list')}-${new Date().toISOString().slice(0, 10)}.csv`.replace(/\s+/g, '-').toLowerCase()
    a.click(); URL.revokeObjectURL(a.href)
  }
  let rows = Children.toArray(children)
  if (sort) {
    rows = rows.filter(r => !(isValidElement(r) && r.props['data-group']))
      .map((r, k) => ({ r, k, v: isValidElement(r) ? sortValue(Children.toArray(r.props.children).filter(isValidElement)[sort.i]) : '' }))
      .sort((a, b) => {
        if (a.v === '' && b.v !== '') return 1
        if (b.v === '' && a.v !== '') return -1
        const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v))
        return (c || a.k - b.k) * (sort.dir === 'asc' || !c ? 1 : -1)
      }).map(x => x.r)
  }
  const click = i => setSort(s => (!s || s.i !== i ? { i, dir: 'asc' } : s.dir === 'asc' ? { i, dir: 'desc' } : null))
  return (
    <div className="card p-0 relative">
      <div className="flex justify-end px-2 pt-1 print:hidden">
        <button type="button" onClick={download} title="Download this list as a spreadsheet (CSV)"
          className="text-[11px] font-semibold text-gray-500 hover:text-navy rounded px-1.5 py-0.5">CSV</button>
      </div>
      <div className="overflow-auto max-h-[75vh] rounded-b-2xl">
        <table ref={ref} className="w-full text-sm mm-table">
          <thead className="bg-slate text-left sticky top-0 z-10"><tr>{head.map((h, i) => {
            const label = h.l ?? h
            const on = sort?.i === i
            return (
              <th key={i} className={`p-0 bg-slate ${h.r ? 'text-right' : ''}`} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {label === '' ? <span className="block p-2" /> : (
                  <button type="button" onClick={() => click(i)} title="Sort by this column"
                    className={`w-full p-2 font-semibold ${h.r ? 'text-right' : 'text-left'} hover:text-teal-dark ${on ? 'text-teal-dark' : ''}`}>
                    {label}{on && <span aria-hidden="true" className="ml-1 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>}
                  </button>)}
              </th>)
          })}</tr></thead>
          <tbody>{rows}</tbody>
          {foot && <FootWrap>{foot}</FootWrap>}
        </table>
      </div>
    </div>
  )
}
/** Keeps the totals row in view at the bottom while the list scrolls. */
function FootWrap({ children }) {
  if (isValidElement(children) && children.type === 'tfoot') {
    return cloneElement(children, { className: `${children.props.className || ''} sticky bottom-0 z-10 bg-slate shadow-[0_-1px_0_#e5e7eb]` })
  }
  return children
}
