import { useEffect, useMemo, useState } from 'react'
import { opsRpc } from '../../lib/ops'
import { format, getDaysInMonth, parseISO } from 'date-fns'
import { useLocalData } from '../../hooks/useLocalData'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { Modal } from '../../components/ui/Modal'
import { showDate } from '../../lib/dates'

// The roster is the actual attendance: one code per person per day (the layout of the HR file's
// monthly sheet). A code for today or an earlier day is that day's approved attendance (the server
// writes it, see supabase/roster_is_attendance.sql), and Attendance page entries show here too.
// Future days are not filled in (no plan); approved leave may still show L, S or U ahead.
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
// A code the app does not know (for example from an import) shows as a grey "?" and counts as unpaid.
const UNKNOWN = { label: 'Unknown code', paid: 0, cls: 'bg-gray-200 text-gray-700' }
const codeOf = c => CODES[c] || UNKNOWN
// Phones and tablets: a tap opens a picker. Mouse: a click moves to the next code.
const touch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

export default function Roster() {
  const { user } = useAuth()
  // HR and the Manager write the roster; everyone else with HR access reads it (names only)
  const canEdit = ['Manager', 'HR'].includes(user?.role) && can(user, 'timesheet')
  const { rows: employees } = useLocalData(can(user, 'hr_full') ? 'employees' : 'staff_directory')
  const { rows: days, upsert, remove } = useLocalData('roster_days')
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'))
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState('')
  const [gaps, setGaps] = useState([])

  const months = useMemo(() => {
    const s = new Set([format(new Date(), 'yyyy-MM'), ...days.map(d => d.date?.slice(0, 7))])
    return [...s].filter(Boolean).sort().reverse()
  }, [days])

  const n = getDaysInMonth(parseISO(month + '-01'))
  useEffect(() => {
    opsRpc('roster_gaps', { p_from: `${month}-01`, p_to: `${month}-${String(n).padStart(2, '0')}` }).then(r => setGaps(r || [])).catch(() => setGaps([]))
  }, [month, n, days])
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
  const addable = employees.filter(e => !people.includes(e) && e.status !== 'Inactive' && e.status !== 'Outsourced' && e.employment_type !== 'Outsourced')
    .sort((a, b) => a.name.localeCompare(b.name))

  const [pick, setPick] = useState(null)   // { emp, date } while the phone picker is open
  const todayIso = format(new Date(), 'yyyy-MM-dd')
  const future = d => d > todayIso
  function tap(emp, date) {
    if (!canEdit || future(date)) return
    if (touch()) { setPick({ emp, date }); return }
    const cur = map[`${emp.id}|${date}`]
    setCode(emp, date, ORDER[(ORDER.indexOf(cur?.code || '') + 1) % ORDER.length])
  }
  async function setCode(emp, date, next) {
    setPick(null)
    const key = `${emp.id}|${date}`
    const cur = map[key]
    if ((cur?.code || '') === next) return
    if (!next && !cur) return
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
      paid += codeOf(c).paid
      if (c === 'W' || c === 'N') worked += 1
      if (c === 'HD') worked += 0.5
    })
    return { paid, worked, unmarked }
  }

  return (
    <div className="space-y-3">
      <select aria-label="Roster month" className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
        {months.map(m => <option key={m} value={m}>{format(parseISO(m + '-01'), 'MMMM yyyy')}</option>)}
      </select>
      <div className="flex flex-wrap gap-1 text-xs">
        {Object.entries(CODES).map(([c, v]) => <span key={c} className={`px-2 py-0.5 rounded ${v.cls}`}><b>{c}</b> {v.label}</span>)}
      </div>
      <p className="text-xs text-gray-600">The roster is the actual attendance: each code is what happened that day and counts for pay. Future days stay blank.</p>
      {canEdit && <p className="text-xs text-gray-600">Tap a day to pick its code. With a mouse, each click moves to the next code.</p>}
      {canEdit && addable.length > 0 && (
        <select aria-label="Add a person to this month" className="form-select" value="" onChange={e => e.target.value && setAdded(a => [...a, e.target.value])}>
          <option value="">+ Add a person to this month…</option>
          {addable.map(e => <option key={e.id} value={e.id}>{e.name} – {e.role}</option>)}
        </select>
      )}
      {err && <p className="text-sm text-red-600">{err}</p>}
      {gaps.length > 0 && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <p className="font-semibold">Roster gaps this month</p>
        <ul className="list-disc ml-5">{gaps.slice(0, 12).map(g => <li key={g.date + g.shift + g.problem}>{format(parseISO(g.date), 'EEE d MMM')} {g.shift}: {g.problem}</li>)}</ul>
        {gaps.length > 12 && <p>and {gaps.length - 12} more.</p>}
        <p className="text-xs mt-1">Shift managers and Goldroom cover are ticked on each employee. Clean-up days come from the clean-up weekday setting.</p>
      </div>}
      <div className="card p-0 overflow-x-auto">
        <table className="text-xs border-collapse">
          <thead>
            <tr className="bg-slate text-gray-600">
              <th className="sticky left-0 bg-slate p-2 text-left min-w-[140px]">Employee</th>
              {dates.map(d => <th key={d} className="p-1 w-7 font-medium">{+d.slice(8)}<div className="text-xs font-normal text-gray-600">{format(parseISO(d), 'EEEEE')}</div></th>)}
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
                    <p className="text-xs text-gray-600">{emp.role}</p>
                  </td>
                  {dates.map(d => {
                    const c = map[`${emp.id}|${d}`]?.code
                    const key = `${emp.id}|${d}`
                    return (
                      <td key={d} className="p-0.5">
                        <button onClick={() => tap(emp, d)} disabled={busy === key || (future(d) && !c)}
                          aria-label={`${emp.name}, ${showDate(d)}: ${c ? codeOf(c).label : 'blank'}`}
                          className={`w-10 h-10 sm:w-7 sm:h-7 rounded text-xs font-bold ${c ? codeOf(c).cls : 'bg-slate text-gray-400'} ${busy === key || future(d) ? 'opacity-50' : ''}`}>
                          {c ? (CODES[c] ? c : '?') : '·'}
                        </button>
                      </td>
                    )
                  })}
                  <td className="p-2 text-center">{s.worked}</td>
                  <td className="p-2 text-center font-semibold">{s.paid}</td>
                  <td className={`p-2 text-center ${s.unmarked ? 'text-red-600' : 'text-gray-600'}`}>{s.unmarked}</td>
                </tr>
              )
            })}
            {!people.length && <tr><td colSpan={n + 4} className="p-6 text-center text-gray-600">No employees</td></tr>}
          </tbody>
        </table>
      </div>
      <Modal open={!!pick} onClose={() => setPick(null)} size="sm" title={pick ? `${pick.emp.name} · ${showDate(pick.date)}` : ''}>
        {pick && (
          <div className="grid grid-cols-2 gap-2">
            {ORDER.filter(Boolean).map(c => (
              <button key={c} type="button" onClick={() => setCode(pick.emp, pick.date, c)}
                className={`min-h-[48px] rounded-xl px-3 text-left text-sm font-semibold ${CODES[c].cls} ${map[`${pick.emp.id}|${pick.date}`]?.code === c ? 'ring-2 ring-navy' : ''}`}>
                <b>{c}</b> {CODES[c].label}
              </button>))}
            <button type="button" onClick={() => setCode(pick.emp, pick.date, '')} className="min-h-[48px] rounded-xl px-3 text-left text-sm font-semibold bg-slate text-gray-700 col-span-2">
              Clear this day
            </button>
          </div>)}
      </Modal>
    </div>
  )
}
