import { useMemo, useState } from 'react'
import { format, getDaysInMonth, parseISO } from 'date-fns'
import { useLocalData } from '../../hooks/useLocalData'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

// Mirrors the "Monthly Employee Roster" sheet of the HR & payroll file:
// one code per person per day. Tap a cell to cycle the code.
export const CODES = {
  W:  { label: 'Day shift',        paid: 1,   cls: 'bg-green-100 text-green-800' },
  N:  { label: 'Night shift',      paid: 1,   cls: 'bg-indigo-100 text-indigo-800' },
  HD: { label: 'Half day',         paid: 0.5, cls: 'bg-lime-100 text-lime-800' },
  H:  { label: 'Home day',         paid: 1,   cls: 'bg-sky-100 text-sky-800' },
  S:  { label: 'Sick',             paid: 1,   cls: 'bg-orange-100 text-orange-800' },
  L:  { label: 'Paid leave',       paid: 1,   cls: 'bg-teal-100 text-teal-800' },
  PH: { label: 'Public holiday',   paid: 1,   cls: 'bg-purple-100 text-purple-800' },
  T:  { label: 'Travel / training', paid: 1,  cls: 'bg-gray-200 text-gray-800' },
  A:  { label: 'Absent',           paid: 0,   cls: 'bg-red-100 text-red-700' },
  U:  { label: 'Unpaid leave',     paid: 0,   cls: 'bg-rose-100 text-rose-700' },
}
const ORDER = ['W', 'N', 'HD', 'H', 'S', 'L', 'PH', 'T', 'A', 'U', '']

export default function Timesheet() {
  const { user } = useAuth()
  const canEdit = can(user, 'timesheet')
  const { rows: employees } = useLocalData('employees')
  const { rows: days, upsert, remove } = useLocalData('roster_days')
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'))
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState('')

  const months = useMemo(() => {
    const s = new Set([format(new Date(), 'yyyy-MM'), ...days.map(d => d.date?.slice(0, 7))])
    return [...s].filter(Boolean).sort().reverse()
  }, [days])

  const n = getDaysInMonth(parseISO(month + '-01'))
  const dates = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  const map = useMemo(() => {
    const m = {}
    days.forEach(d => { if (d.date?.startsWith(month)) m[`${d.employee_id}|${d.date}`] = d })
    return m
  }, [days, month])
  // People on this month's roster, plus anyone on last month's, plus anyone added here.
  const prev = format(new Date(parseISO(month + '-01').getTime() - 86400000), 'yyyy-MM')
  const rostered = new Set(days.filter(d => d.date?.startsWith(month) || d.date?.startsWith(prev)).map(d => d.employee_id))
  const [added, setAdded] = useState([])
  const people = employees
    .filter(e => rostered.has(e.id) || added.includes(e.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  const addable = employees.filter(e => !people.includes(e) && e.status !== 'Inactive' && e.employment_type !== 'Outsourced')
    .sort((a, b) => a.name.localeCompare(b.name))

  async function cycle(emp, date) {
    if (!canEdit) return
    const key = `${emp.id}|${date}`
    const cur = map[key]
    const next = ORDER[(ORDER.indexOf(cur?.code || '') + 1) % ORDER.length]
    setBusy(key); setErr('')
    try {
      if (!next) await remove(cur.id)
      else await upsert({ id: cur?.id || crypto.randomUUID(), employee_id: emp.id, date, code: next })
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }

  function summary(emp) {
    let paid = 0, worked = 0, unmarked = 0
    dates.forEach(d => {
      const c = map[`${emp.id}|${d}`]?.code
      if (!c) { unmarked++; return }
      paid += CODES[c].paid
      if (c === 'W' || c === 'N') worked += 1
      if (c === 'HD') worked += 0.5
    })
    return { paid, worked, unmarked }
  }

  return (
    <div className="space-y-3">
      <select className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
        {months.map(m => <option key={m} value={m}>{format(parseISO(m + '-01'), 'MMMM yyyy')}</option>)}
      </select>
      <div className="flex flex-wrap gap-1 text-xs">
        {Object.entries(CODES).map(([c, v]) => <span key={c} className={`px-2 py-0.5 rounded ${v.cls}`}><b>{c}</b> {v.label}</span>)}
      </div>
      {canEdit && <p className="text-xs text-gray-500">Tap a day to change its code. Tap through to blank to clear it.</p>}
      {canEdit && addable.length > 0 && (
        <select className="form-select" value="" onChange={e => e.target.value && setAdded(a => [...a, e.target.value])}>
          <option value="">+ Add a person to this month…</option>
          {addable.map(e => <option key={e.id} value={e.id}>{e.name} – {e.role}</option>)}
        </select>
      )}
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="card p-0 overflow-x-auto">
        <table className="text-xs border-collapse">
          <thead>
            <tr className="bg-gray-50 text-gray-500">
              <th className="sticky left-0 bg-gray-50 p-2 text-left min-w-[140px]">Employee</th>
              {dates.map(d => <th key={d} className="p-1 w-7 font-medium">{+d.slice(8)}<div className="text-[9px] text-gray-400">{format(parseISO(d), 'EEEEE')}</div></th>)}
              <th className="p-2">Worked</th><th className="p-2">Paid</th><th className="p-2">Blank</th>
            </tr>
          </thead>
          <tbody>
            {people.map(emp => {
              const s = summary(emp)
              return (
                <tr key={emp.id} className="border-t">
                  <td className="sticky left-0 bg-white p-2">
                    <p className="font-semibold text-navy">{emp.name}</p>
                    <p className="text-[10px] text-gray-400">{emp.role}</p>
                  </td>
                  {dates.map(d => {
                    const c = map[`${emp.id}|${d}`]?.code
                    const key = `${emp.id}|${d}`
                    return (
                      <td key={d} className="p-0.5">
                        <button onClick={() => cycle(emp, d)} disabled={busy === key}
                          className={`w-7 h-7 rounded text-[10px] font-bold ${c ? CODES[c].cls : 'bg-gray-50 text-gray-300'} ${busy === key ? 'opacity-50' : ''}`}>
                          {c || '·'}
                        </button>
                      </td>
                    )
                  })}
                  <td className="p-2 text-center">{s.worked}</td>
                  <td className="p-2 text-center font-semibold">{s.paid}</td>
                  <td className={`p-2 text-center ${s.unmarked ? 'text-red-600' : 'text-gray-400'}`}>{s.unmarked}</td>
                </tr>
              )
            })}
            {!people.length && <tr><td colSpan={n + 4} className="p-6 text-center text-gray-400">No employees</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
