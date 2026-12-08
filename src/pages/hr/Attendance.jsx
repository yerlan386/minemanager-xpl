// Daily attendance against the roster, approval, corrections (HR reason, Finance approval)
// and the headcount on site now. The server checks every rule again.
import { useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { Users } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table } from '../fleet/common'
import { useMoneyRole, sameName } from '../finance/common'
import { CODES } from './Roster'

export const ATT_STATUSES = ['Present', 'Half day', 'Absent', 'Leave', 'Sick', 'Travel', 'Home day', 'Public holiday', 'Unpaid leave']
const FROM_CODE = { W: ['Present', 'Day'], N: ['Present', 'Night'], HD: ['Half day', 'Day'], H: ['Home day'], S: ['Sick'], L: ['Leave'], PH: ['Public holiday'], T: ['Travel'], A: ['Absent'], U: ['Unpaid leave'] }
const statusColor = s => ({ Present: 'green', 'Half day': 'green', Absent: 'red', Sick: 'amber', 'Unpaid leave': 'red' }[s] || 'gray')

function hoursOf(r) {
  if (!r.check_in || !r.check_out) return null
  const [a, b] = [r.check_in, r.check_out].map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m })
  return Math.round(((b - a + (b <= a ? 1440 : 0)) / 60) * 100) / 100
}

export function Headcount() {
  const [h, setH] = useState(null)
  useEffect(() => { opsRpc('site_headcount', { p_date: today() }).then(r => setH(r?.[0] || null)).catch(() => setH(null)) }, [])
  if (!h) return null
  return (
    <div className="card flex flex-wrap items-center gap-4">
      <Users className="text-navy" />
      <div><p className="text-xs text-gray-600">On site now (attendance)</p><p className="text-2xl font-bold text-navy">{h.present}</p></div>
      <div><p className="text-xs text-gray-600">Rostered today</p><p className="text-xl font-bold">{h.rostered}</p></div>
      <div><p className="text-xs text-gray-600">Rostered, not marked</p><p className={`text-xl font-bold ${h.not_marked ? 'text-amber-700' : ''}`}>{h.not_marked}</p></div>
      <div><p className="text-xs text-gray-600">In camp tonight</p><p className="text-xl font-bold">{h.in_camp}</p></div>
      {h.names_present && <p className="text-xs text-gray-600 basis-full">Muster list: {h.names_present}</p>}
    </div>
  )
}

export default function Attendance() {
  const { name, isManager, isFinance, user } = useMoneyRole()
  const canEnter = isManager || user?.role === 'HR'
  const [date, setDate] = useState(today())
  const emps = useRows('employees', { order: 'name', ascending: true, select: 'id,name,role,status,crew' })
  const att = useRows('attendance', { order: 'employee_id', ascending: true, match: { date } })
  const roster = useRows('roster_days', { order: 'employee_id', ascending: true, match: { date } })
  const changes = useRows('attendance_changes', { order: 'created_at' })
  const [edit, setEdit] = useState({}); const [corr, setCorr] = useState(null)
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); att.reload(); changes.reload() } catch (e) { setErr(e.message) } }

  const rows = useMemo(() => (emps.rows || []).filter(e => e.status !== 'Inactive').map(e => {
    const a = (att.rows || []).find(x => x.employee_id === e.id)
    const r = (roster.rows || []).find(x => x.employee_id === e.id)
    const [st, sh] = r ? FROM_CODE[r.code] || [] : []
    const d = edit[e.id] || (a ? { status: a.status, shift: a.shift, check_in: a.check_in?.slice(0, 5) || '', check_out: a.check_out?.slice(0, 5) || '', absent_reason: a.absent_reason || '' }
      : { status: st || '', shift: sh || 'Day', check_in: '', check_out: '', absent_reason: '' })
    return { e, a, r, d }
  }), [emps.rows, att.rows, roster.rows, edit])

  if ([emps, att, roster, changes].some(t => t.rows === null)) return <LoadingRecords />
  const setD = (id, k, v, base) => setEdit(x => ({ ...x, [id]: { ...(x[id] || base), [k]: v } }))
  const unsaved = rows.filter(x => x.d.status && !x.a)
  const unapproved = (att.rows || []).filter(a => !a.approved)
  const mismatch = rows.filter(x => x.r && x.a && FROM_CODE[x.r.code] && FROM_CODE[x.r.code][0] !== x.a.status)

  async function save(x) {
    const d = x.d
    if (!d.status) throw new Error(`Pick a status for ${x.e.name}.`)
    if (d.status === 'Absent' && !d.absent_reason.trim()) throw new Error(`${x.e.name}: absent needs a reason.`)
    if ((d.check_in === '') !== (d.check_out === '')) throw new Error(`${x.e.name}: give both check-in and check-out.`)
    if (d.check_in && d.shift === 'Day' && d.check_out <= d.check_in) throw new Error(`${x.e.name}: check-out must be after check-in on a day shift.`)
    const row = { status: d.status, shift: d.shift || 'Day', check_in: d.check_in || null, check_out: d.check_out || null, absent_reason: d.absent_reason || null }
    if (x.a) await opsUpdate('attendance', { id: x.a.id }, row)
    else await opsInsert('attendance', { ...row, date, employee_id: x.e.id })
  }

  return (
    <div className="space-y-4">
      <Headcount />
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Date" type="date" max={today()} value={date} onChange={e => { setDate(e.target.value); setEdit({}) }} />
        {canEnter && <button className="btn-primary mb-1" disabled={!unsaved.length && !Object.keys(edit).length} onClick={() => run(async () => {
          for (const x of rows.filter(x => (edit[x.e.id] || (!x.a && x.d.status)) && !x.a?.approved)) await save(x)
          setEdit({})
        }, 'Attendance saved.')}>Save sheet</button>}
        {canEnter && unapproved.length > 0 && <button className="btn-outline mb-1" onClick={() => run(async () => {
          for (const a of unapproved) await opsUpdate('attendance', { id: a.id }, { approved: true })
        }, `Approved ${unapproved.length} entr${unapproved.length > 1 ? 'ies' : 'y'}. Pay inputs now include them.`)}>Approve day ({unapproved.length})</button>}
        <p className="text-xs text-gray-600 mb-2 flex-1">Rows start from the roster. Times are optional; with both, hours and overtime are calculated.</p>
      </div>
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {att.err && <LoadError message={att.err} onRetry={att.reload} />}
      {mismatch.length > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Differs from the roster: {mismatch.map(x => `${x.e.name} (roster ${x.r.code}, marked ${x.a.status})`).join(', ')}</div>}
      <Table head={['Person', 'Roster', 'Status', 'Shift', 'In', 'Out', 'Hours', 'Reason / note', '']}>
        {rows.map(x => { const locked = x.a?.approved || !canEnter; const h = hoursOf(x.d); return (
          <tr key={x.e.id} className="border-t align-top">
            <td className="p-2"><p className="font-semibold">{x.e.name}</p><p className="text-xs text-gray-500">{x.e.role}</p></td>
            <td className="p-2">{x.r ? <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${CODES[x.r.code]?.cls}`}>{x.r.code}</span> : <span className="text-xs text-gray-400">—</span>}</td>
            <td className="p-2"><select aria-label={`${x.e.name} status`} disabled={locked} className="form-select py-1 text-sm" value={x.d.status} onChange={ev => setD(x.e.id, 'status', ev.target.value, x.d)}>
              <option value="">—</option>{ATT_STATUSES.map(s => <option key={s}>{s}</option>)}</select></td>
            <td className="p-2"><select aria-label={`${x.e.name} shift`} disabled={locked} className="form-select py-1 text-sm" value={x.d.shift} onChange={ev => setD(x.e.id, 'shift', ev.target.value, x.d)}><option>Day</option><option>Night</option></select></td>
            <td className="p-2"><input aria-label={`${x.e.name} check-in`} type="time" disabled={locked || !['Present', 'Half day'].includes(x.d.status)} className="form-input py-1 text-sm w-28" value={x.d.check_in} onChange={ev => setD(x.e.id, 'check_in', ev.target.value, x.d)} /></td>
            <td className="p-2"><input aria-label={`${x.e.name} check-out`} type="time" disabled={locked || !['Present', 'Half day'].includes(x.d.status)} className="form-input py-1 text-sm w-28" value={x.d.check_out} onChange={ev => setD(x.e.id, 'check_out', ev.target.value, x.d)} /></td>
            <td className="p-2 text-right">{x.a ? <>{x.a.hours}{Number(x.a.overtime_hours) > 0 && <span className="text-xs text-blue-700"> +{x.a.overtime_hours} OT</span>}</> : h ?? ''}</td>
            <td className="p-2">{x.d.status === 'Absent' ? <input aria-label={`${x.e.name} reason`} disabled={locked} className="form-input py-1 text-sm" placeholder="Reason" value={x.d.absent_reason} onChange={ev => setD(x.e.id, 'absent_reason', ev.target.value, x.d)} /> : <span className="text-xs text-gray-500">{x.a?.notes || ''}</span>}</td>
            <td className="p-2">{x.a?.approved ? <div><Badge color={statusColor(x.a.status)}>Approved</Badge>
              {canEnter && <button className="block text-xs underline text-navy mt-1" onClick={() => setCorr({ a: x.a, name: x.e.name, new_status: x.a.status, new_shift: x.a.shift, new_check_in: '', new_check_out: '', new_absent_reason: '', reason: '' })}>Request correction</button>}</div>
              : x.a ? <Badge color="amber">Not approved</Badge> : null}</td>
          </tr>) })}
      </Table>

      {corr && <div className="card space-y-2">
        <h3 className="font-bold text-navy">Correct {corr.name}, {format(new Date(corr.a.date), 'd MMM yyyy')} (approved: {corr.a.status})</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <select aria-label="New status" className="form-select" value={corr.new_status} onChange={e => setCorr(c => ({ ...c, new_status: e.target.value }))}>{ATT_STATUSES.map(s => <option key={s}>{s}</option>)}</select>
          <select aria-label="New shift" className="form-select" value={corr.new_shift} onChange={e => setCorr(c => ({ ...c, new_shift: e.target.value }))}><option>Day</option><option>Night</option></select>
          <input aria-label="New check-in" type="time" className="form-input" value={corr.new_check_in} onChange={e => setCorr(c => ({ ...c, new_check_in: e.target.value }))} />
          <input aria-label="New check-out" type="time" className="form-input" value={corr.new_check_out} onChange={e => setCorr(c => ({ ...c, new_check_out: e.target.value }))} />
          {corr.new_status === 'Absent' && <input aria-label="Absent reason" className="form-input" placeholder="Absent reason" value={corr.new_absent_reason} onChange={e => setCorr(c => ({ ...c, new_absent_reason: e.target.value }))} />}
        </div>
        <Input label="Reason for the correction (Finance sees this)" required value={corr.reason} onChange={e => setCorr(c => ({ ...c, reason: e.target.value }))} />
        <div className="flex gap-2"><button className="btn-primary" onClick={() => {
          if (!corr.reason.trim()) { setErr('Give the reason for the correction.'); return }
          run(async () => { await opsInsert('attendance_changes', { attendance_id: corr.a.id, new_status: corr.new_status, new_shift: corr.new_shift, new_check_in: corr.new_check_in || null, new_check_out: corr.new_check_out || null, new_absent_reason: corr.new_absent_reason || null, reason: corr.reason.trim() }); setCorr(null) }, 'Correction sent to Finance for approval.')
        }}>Send to Finance</button><button className="btn-outline" onClick={() => setCorr(null)}>Cancel</button></div>
      </div>}

      {(changes.rows || []).length > 0 && <section className="space-y-2"><h3 className="font-bold text-navy">Corrections to approved attendance</h3>
        <Table head={['Asked', 'Change', 'Reason', 'Status', '']}>
          {changes.rows.map(c => <tr key={c.id} className="border-t">
            <td className="p-2 text-xs">{c.requested_by}<br />{format(new Date(c.created_at), 'd MMM HH:mm')}</td>
            <td className="p-2">to {c.new_status}{c.new_check_in ? ` ${c.new_check_in.slice(0, 5)}–${(c.new_check_out || '').slice(0, 5)}` : ''}</td>
            <td className="p-2">{c.reason}</td>
            <td className="p-2"><Badge color={{ Approved: 'green', Rejected: 'red' }[c.status] || 'amber'}>{c.status}</Badge>{c.decided_by && <p className="text-xs text-gray-500">{c.decided_by}</p>}</td>
            <td className="p-2">{c.status === 'Requested' && isFinance && !sameName(c.requested_by, name) && <div className="flex gap-1">
              <button className="btn-primary text-xs py-1" onClick={() => run(() => opsUpdate('attendance_changes', { id: c.id }, { status: 'Approved' }), 'Correction approved and applied.')}>Approve</button>
              <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('attendance_changes', { id: c.id }, { status: 'Rejected' }), 'Correction rejected.')}>Reject</button></div>}</td>
          </tr>)}
        </Table></section>}
    </div>
  )
}
