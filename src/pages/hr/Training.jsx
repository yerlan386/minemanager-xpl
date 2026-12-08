// Induction, safety training, first aid, machine licences and medical dates with
// reminders at 60, 30 and 7 days. An expired machine licence blocks that operator
// on that machine type in the daily machine log (server rule).
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert } from '../../lib/ops'
import { Input, Select } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table } from '../fleet/common'
import { useMoneyRole } from '../finance/common'

const KINDS = ['Induction', 'Safety training', 'First aid', 'Machine licence', 'Medical', 'Other']
const MACHINE_TYPES = ['Excavator', 'Dump truck', 'Front loader', 'Dozer', 'Grader', 'TLB', 'Tractor', 'Generator', 'Light vehicle']
const color = r => ({ Expired: 'red', '7 days': 'red', '30 days': 'amber', '60 days': 'amber', OK: 'green' }[r] || 'gray')

export default function Training() {
  const { isManager, user } = useMoneyRole()
  const canEdit = isManager || ['HR', 'HSE'].includes(user?.role)
  const emps = useRows('staff_directory', { order: 'name', ascending: true, select: 'id,name,status' })
  const rows = useRows('training_due', { order: 'expiry_date', ascending: true })
  const [n, setN] = useState(null); const [filter, setFilter] = useState('Due')
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  if (emps.rows === null || rows.rows === null) return <LoadingRecords />
  const list = rows.rows.filter(r => filter === 'All' || !['OK', 'No expiry'].includes(r.reminder))

  function save() {
    const e = {}
    if (!n.employee_id) e.employee_id = 'Pick the person.'
    if (n.kind === 'Machine licence' && !n.machine_type) e.machine_type = 'Pick the machine type.'
    if (n.expiry_date && n.issued_on && n.expiry_date < n.issued_on) e.expiry_date = 'Expiry must be after the issue date.'
    setErrs(e); if (Object.keys(e).length) return
    setErr(''); setOk('')
    opsInsert('training_records', { employee_id: n.employee_id, kind: n.kind, machine_type: n.kind === 'Machine licence' ? n.machine_type : null, title: n.title || null,
      issued_on: n.issued_on || null, expiry_date: n.expiry_date || null, document: n.doc[0] || null, notes: n.notes || null })
      .then(() => { setN(null); setOk('Saved.'); rows.reload() }).catch(x => setErr(x.message))
  }
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {rows.err && <LoadError message={rows.err} onRetry={rows.reload} />}
      <div className="flex flex-wrap gap-2">
        {['Due', 'All'].map(f => <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 text-sm font-semibold rounded-lg ${filter === f ? 'bg-navy text-white' : 'bg-white border'}`}>{f === 'Due' ? 'Expired or due in 60 days' : 'All'}</button>)}
        <span className="flex-1" />
        {canEdit && !n && <button className="btn-primary gap-1.5 text-sm" onClick={() => { setN({ employee_id: '', kind: 'Induction', machine_type: '', title: '', issued_on: '', expiry_date: '', notes: '', doc: [] }); setErrs({}) }}><Plus size={16} /> Add record</button>}
      </div>
      {n && <div className="card space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Select label="Person" required placeholder="Pick person" options={emps.rows.map(e => ({ value: e.id, label: e.name }))} value={n.employee_id} onChange={e => setN(p => ({ ...p, employee_id: e.target.value }))} error={errs.employee_id} />
          <Select label="Kind" options={user?.role === 'HSE' ? KINDS.filter(k => k !== 'Medical') : KINDS} value={n.kind} onChange={e => setN(p => ({ ...p, kind: e.target.value }))} />
          {n.kind === 'Machine licence' && <Select label="Machine type" required placeholder="Pick type" options={MACHINE_TYPES} value={n.machine_type} onChange={e => setN(p => ({ ...p, machine_type: e.target.value }))} error={errs.machine_type} />}
          <Input label="Title / certificate" value={n.title} onChange={e => setN(p => ({ ...p, title: e.target.value }))} />
          <Input label="Issued" type="date" value={n.issued_on} onChange={e => setN(p => ({ ...p, issued_on: e.target.value }))} />
          <Input label="Expires" type="date" value={n.expiry_date} onChange={e => setN(p => ({ ...p, expiry_date: e.target.value }))} error={errs.expiry_date} />
          <Input label="Notes" value={n.notes} onChange={e => setN(p => ({ ...p, notes: e.target.value }))} hint={n.kind === 'Medical' ? 'Medical notes are seen only by the Manager, HR and Finance.' : ''} />
        </div>
        <PhotoField label="Certificate photo" folder="training" bucket="ops-photos" paths={n.doc} onChange={p => setN(x => ({ ...x, doc: p.slice(-1) }))} />
        <div className="flex gap-2"><button className="btn-primary flex-1" onClick={save}>Save</button><button className="btn-outline" onClick={() => setN(null)}>Cancel</button></div>
      </div>}
      {list.length === 0 ? <EmptyState title={filter === 'Due' ? 'Nothing expired or due in 60 days' : 'No training records yet'} description="Record inductions, licences, first aid and medicals with their expiry dates." /> : (
        <Table head={['Person', 'Record', 'Issued', 'Expires', 'Reminder']}>
          {list.map(r => <tr key={r.id} className="border-t">
            <td className="p-2 font-semibold">{r.employee_name}</td>
            <td className="p-2">{r.kind}{r.machine_type ? `: ${r.machine_type}` : ''}{r.title ? <span className="text-gray-600"> · {r.title}</span> : ''}</td>
            <td className="p-2">{r.issued_on || '—'}</td><td className="p-2">{r.expiry_date || '—'}</td>
            <td className="p-2"><Badge color={color(r.reminder)}>{r.reminder === 'Expired' ? `Expired ${-r.days_left} d ago` : r.days_left != null && r.reminder !== 'OK' ? `${r.days_left} d left` : r.reminder}</Badge>
              {r.reminder === 'Expired' && r.kind === 'Machine licence' && <p className="text-xs text-red-700">Blocked on {r.machine_type}</p>}</td>
          </tr>)}
        </Table>
      )}
    </div>
  )
}
