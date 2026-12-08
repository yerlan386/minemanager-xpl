// Leave: HR records the employee's request, the Manager approves or rejects,
// and approved leave writes the roster (L, S or U) automatically.
import { useState } from 'react'
import { differenceInDays, parseISO } from 'date-fns'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate } from '../../lib/ops'
import { Input, Select } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table } from '../fleet/common'
import { useMoneyRole } from '../finance/common'

const TYPES = ['Annual', 'Sick', 'Compassionate', 'Unpaid', 'Maternity', 'Study', 'Other']
const color = s => ({ Approved: 'green', Rejected: 'red', Cancelled: 'gray' }[s] || 'amber')

export default function Leave() {
  const { isManager, user } = useMoneyRole()
  const canRecord = isManager || user?.role === 'HR'
  const emps = useRows('employees', { order: 'name', ascending: true, select: 'id,name,status' })
  const leave = useRows('leave_records', { order: 'start_date' })
  const [n, setN] = useState(null); const [why, setWhy] = useState({})
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); leave.reload() } catch (e) { setErr(e.message) } }
  if (emps.rows === null || leave.rows === null) return <LoadingRecords />
  const name = id => (emps.rows.find(e => e.id === id) || {}).name || id
  const days = n && n.start_date && n.end_date && n.end_date >= n.start_date ? differenceInDays(parseISO(n.end_date), parseISO(n.start_date)) + 1 : null
  const year = new Date().getFullYear()
  const taken = id => leave.rows.filter(l => l.employee_id === id && l.status === 'Approved' && l.leave_type === 'Annual' && l.start_date?.startsWith(String(year))).reduce((s, l) => s + Number(l.days_taken || 0), 0)

  function save() {
    const e = {}
    if (!n.employee_id) e.employee_id = 'Pick the person.'
    if (!n.start_date || !n.end_date) e.start_date = 'Give the first and last day.'
    else if (n.end_date < n.start_date) e.start_date = 'The last day must be on or after the first day.'
    const clash = leave.rows.find(l => l.employee_id === n.employee_id && ['Requested', 'Approved'].includes(l.status) && l.start_date <= n.end_date && l.end_date >= n.start_date)
    if (clash) e.start_date = `${name(n.employee_id)} already has leave ${clash.start_date} to ${clash.end_date}.`
    setErrs(e); if (Object.keys(e).length) return
    run(async () => { await opsInsert('leave_records', { employee_id: n.employee_id, leave_type: n.leave_type, start_date: n.start_date, end_date: n.end_date, reason: n.reason || null }); setN(null) }, 'Leave request recorded. The Manager approves it.')
  }

  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {leave.err && <LoadError message={leave.err} onRetry={leave.reload} />}
      {canRecord && !n && <button className="btn-primary gap-1.5 text-sm" onClick={() => { setN({ employee_id: '', leave_type: 'Annual', start_date: '', end_date: '', reason: '' }); setErrs({}) }}><Plus size={16} /> Record leave request</button>}
      {n && <div className="card space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Select label="Person" required placeholder="Pick person" options={emps.rows.filter(e => e.status !== 'Inactive').map(e => ({ value: e.id, label: e.name }))} value={n.employee_id} onChange={e => setN(p => ({ ...p, employee_id: e.target.value }))} error={errs.employee_id} />
          <Select label="Type" options={TYPES} value={n.leave_type} onChange={e => setN(p => ({ ...p, leave_type: e.target.value }))} />
          <Input label="First day" type="date" required value={n.start_date} onChange={e => setN(p => ({ ...p, start_date: e.target.value }))} error={errs.start_date} />
          <Input label="Last day" type="date" required min={n.start_date} value={n.end_date} onChange={e => setN(p => ({ ...p, end_date: e.target.value }))} />
          <Input label="Reason" value={n.reason} onChange={e => setN(p => ({ ...p, reason: e.target.value }))} />
        </div>
        {days && <p className="text-sm" aria-live="polite"><b>{days} day{days > 1 ? 's' : ''}</b>{n.employee_id && n.leave_type === 'Annual' ? ` · annual leave already taken in ${year}: ${taken(n.employee_id)} days` : ''}</p>}
        <div className="flex gap-2"><button className="btn-primary flex-1" onClick={save}>Save request</button><button className="btn-outline" onClick={() => setN(null)}>Cancel</button></div>
      </div>}
      {leave.rows.length === 0 ? <EmptyState title="No leave recorded" description="HR records each request; the Manager approves and the roster updates itself." /> : (
        <Table head={['Person', 'Type', 'Dates', 'Days', 'Reason', 'Status', '']}>
          {leave.rows.map(l => <tr key={l.id} className="border-t align-top">
            <td className="p-2 font-semibold">{name(l.employee_id)}</td><td className="p-2">{l.leave_type}</td>
            <td className="p-2 whitespace-nowrap">{l.start_date} to {l.end_date}</td><td className="p-2">{l.days_taken}</td>
            <td className="p-2">{l.reason}{l.reject_reason && <p className="text-xs text-red-700">{l.reject_reason}</p>}</td>
            <td className="p-2"><Badge color={color(l.status)}>{l.status}</Badge>{l.approved_by && <p className="text-xs text-gray-500">{l.approved_by}</p>}</td>
            <td className="p-2">
              {l.status === 'Requested' && isManager && <div className="flex flex-col gap-1 min-w-[9rem]">
                <button className="btn-primary text-xs py-1" onClick={() => run(() => opsUpdate('leave_records', { id: l.id }, { status: 'Approved' }), 'Leave approved. The roster now shows it.')}>Approve</button>
                <input className="form-input text-xs py-1" placeholder="Reason to reject" value={why[l.id] || ''} onChange={e => setWhy(w => ({ ...w, [l.id]: e.target.value }))} />
                <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('leave_records', { id: l.id }, { status: 'Rejected', reject_reason: why[l.id] || '' }), 'Leave rejected.')}>Reject</button></div>}
              {l.status === 'Requested' && !isManager && <span className="text-xs text-gray-500">Waiting for the Manager</span>}
              {l.status === 'Approved' && canRecord && <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('leave_records', { id: l.id }, { status: 'Cancelled' }), 'Leave cancelled. Future roster days cleared.')}>Cancel</button>}
            </td>
          </tr>)}
        </Table>
      )}
    </div>
  )
}
