import { Fragment, useRef, useState, Children, isValidElement, cloneElement } from 'react'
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
 * Phones: pass rows + cards(row) => { title, sub, value, lines: [[label, value]], action } and each row shows as a
 * small card with the key figures instead of a wide table (cardFoot = the totals line under the cards).
 */
export function Table({ head, children, foot, exportName, rows: cardRows, cards, cardFoot }) {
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
  const phoneCards = cards && cardRows
  return (
    <>
    {phoneCards && (
      <div className="sm:hidden space-y-2">
        <div className="space-y-2" role="list">
          {cardRows.map((r, i) => { const c = cards(r); return <PhoneCard key={r.id ?? r.key ?? i} {...c} /> })}
        </div>
        {cardFoot && <div className="card p-3 bg-slate text-sm font-semibold text-navy">{cardFoot}</div>}
        <div className="flex justify-end"><button type="button" onClick={download} title="Download this list as a spreadsheet (CSV)"
          className="inline-flex items-center text-xs font-semibold text-gray-600 hover:text-navy rounded px-3 min-h-[44px]">CSV</button></div>
      </div>)}
    <div className={`card p-0 relative ${phoneCards ? 'hidden sm:block' : ''}`}>
      <div className="flex justify-end px-2 pt-1 print:hidden">
        <button type="button" onClick={download} title="Download this list as a spreadsheet (CSV)"
          className="inline-flex items-center text-xs font-semibold text-gray-600 hover:text-navy rounded px-3 min-h-[44px] sm:min-h-[32px]">CSV</button>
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
                    {label}{on && <span aria-hidden="true" className="ml-1 text-xs">{sort.dir === 'asc' ? '▲' : '▼'}</span>}
                  </button>)}
              </th>)
          })}</tr></thead>
          <tbody>{rows}</tbody>
          {foot && <FootWrap>{foot}</FootWrap>}
        </table>
      </div>
    </div>
    </>
  )
}

/** "Excavator · APATRON" as separate pieces, so the Russian switch can translate each word it knows. */
export function Parts({ items }) {
  return <>{items.filter(Boolean).map((p, i) => <Fragment key={i}>{i > 0 && ' · '}<span>{p}</span></Fragment>)}</>
}

/** One list row as a phone card: what it is, its main figure, then a few labelled details. */
export function PhoneCard({ title, sub, value, valueClass = 'text-navy', lines = [], action, badge }) {
  const shown = lines.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== '—')
  return (
    <div role="listitem" className="card p-3">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-semibold text-navy truncate">{title}</p>
            {value !== undefined && <p className={`font-bold whitespace-nowrap ${valueClass}`}>{value}</p>}
          </div>
          {(sub || badge) && <div className="flex items-center gap-2 mt-0.5">{sub && <p className="text-xs text-gray-600 truncate">{sub}</p>}{badge}</div>}
          {shown.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-xs">
              {shown.map(([l, v]) => <div key={l} className="min-w-0"><dt className="text-gray-600">{l}</dt><dd className="font-semibold text-gray-900 break-words">{v}</dd></div>)}
            </dl>)}
        </div>
        {action}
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
