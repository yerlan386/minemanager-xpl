// Breakdown job cards and the service schedule.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { differenceInDays, format, parseISO } from 'date-fns'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { JOB_STATUSES, PRIORITIES, CAUSES, PRIORITY_DAYS, useFleetRole, ErrorBox, statusColor, num, fmt, money, Table } from './common'
import { DateText } from '../../components/ui/DateText'
import { showDate } from '../../lib/dates'

const local = ts => (ts ? format(parseISO(ts), "yyyy-MM-dd'T'HH:mm") : '')
export const isOverdue = j => j.status !== 'Closed' && j.status !== 'Done' && differenceInDays(new Date(), parseISO(j.created_at)) > (PRIORITY_DAYS[j.priority] ?? 7)

export function validateJobCard(j, { closing } = {}) {
  const e = {}
  if (!j.equipment_id) e.equipment_id = 'Pick the machine.'
  if (!String(j.fault || '').trim()) e.fault = 'Describe the fault.'
  if (j.stopped_at && j.back_at && new Date(j.back_at) <= new Date(j.stopped_at)) e.back_at = 'Time back must be after the time stopped.'
  if (Number(j.labour_cost) < 0) e.labour_cost = 'Cannot be negative.'
  if ((j.parts || []).some(p => !String(p.item).trim() || !(Number(p.qty) > 0) || Number(p.cost) < 0)) e.parts = 'Each part needs a name, a quantity above zero and a cost of zero or more.'
  if (['Done', 'Closed'].includes(j.status) || closing) {
    if (!j.cause) e.cause = 'Pick the cause.'
    if (!String(j.work_done || '').trim()) e.work_done = 'Write the work done.'
    if (!String(j.done_by || '').trim()) e.done_by = 'Say who did the work.'
  }
  return e
}

export function JobCardList() {
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const jobs = useRows('job_cards', { order: 'created_at' })
  const [status, setStatus] = useState('open'); const [prio, setPrio] = useState(''); const [mach, setMach] = useState('')
  const [n, setN] = useState(null); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  if (eq.rows === null || jobs.rows === null) return <LoadingRecords />
  const shown = jobs.rows.filter(j => (status === 'open' ? j.status !== 'Closed' : !status || j.status === status) && (!prio || j.priority === prio) && (!mach || j.equipment_id === mach))
  async function add() {
    const e = validateJobCard(n); setErrs(e); setErr('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('job_cards', { equipment_id: n.equipment_id, fault: n.fault.trim(), priority: n.priority, assigned_to: n.assigned_to || null,
        stopped_at: n.stopped_at ? new Date(n.stopped_at).toISOString() : null })
      setN(null); setOk('Job card opened.'); jobs.reload()
    } catch (x) { setErr(x.message) }
  }
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {jobs.err && <LoadError message={jobs.err} onRetry={jobs.reload} />}
      {canWrite && !n && <button onClick={() => setN({ equipment_id: '', fault: '', priority: 'Medium', assigned_to: '', stopped_at: '' })} className="btn-primary gap-1.5"><Plus size={16} /> New job card</button>}
      {n && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">New job card</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Select label="Machine" required placeholder="Pick machine" options={eq.rows.map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={n.equipment_id} onChange={e => setN(p => ({ ...p, equipment_id: e.target.value }))} error={errs.equipment_id} />
            <Select label="Priority" required options={PRIORITIES} value={n.priority} onChange={e => setN(p => ({ ...p, priority: e.target.value }))} />
            <Input label="Assigned to" value={n.assigned_to} onChange={e => setN(p => ({ ...p, assigned_to: e.target.value }))} />
            <Input label="Time stopped" type="datetime-local" value={n.stopped_at} onChange={e => setN(p => ({ ...p, stopped_at: e.target.value }))} />
          </div>
          <Input label="Fault" required value={n.fault} onChange={e => setN(p => ({ ...p, fault: e.target.value }))} error={errs.fault} />
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={add} className="btn-primary flex-1">Open job card</button><button onClick={() => setN(null)} className="btn-cancel">Cancel</button></div>
        </div>
      )}
      <div className="card grid grid-cols-3 gap-3">
        <div><label htmlFor="j-st" className="form-label">Status</label><select id="j-st" className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="open">Not closed</option><option value="">All</option>{JOB_STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="j-p" className="form-label">Priority</label><select id="j-p" className="form-select" value={prio} onChange={e => setPrio(e.target.value)}>
          <option value="">All</option>{PRIORITIES.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="j-m" className="form-label">Machine</label><select id="j-m" className="form-select" value={mach} onChange={e => setMach(e.target.value)}>
          <option value="">All</option>{eq.rows.map(m => <option key={m.id}>{m.id}</option>)}</select></div>
      </div>
      {shown.length === 0 ? <EmptyState title={jobs.rows.length ? 'No job cards match' : 'No job cards yet'} description="Job cards come from breakdowns, failed pre-start checks and machines marked down." /> : (
        <Table head={['No', 'Machine', 'Fault', 'Priority', 'Status', 'Opened', { l: 'Cost', r: 1 }]}>
          {shown.map(j => <tr key={j.id} className="border-t">
            <td className="p-2"><Link to={`/fleet/condition/jobs/${j.id}`} className="underline text-navy font-semibold">#{j.number}</Link></td>
            <td className="p-2">{j.equipment_id}</td><td className="p-2">{j.fault}</td>
            <td className="p-2"><Badge color={j.priority === 'Machine down' ? 'red' : j.priority === 'High' ? 'amber' : 'gray'}>{j.priority}</Badge></td>
            <td className="p-2"><Badge color={statusColor(j.status)}>{j.status}</Badge>{isOverdue(j) && <Badge color="red" className="ml-1">Overdue</Badge>}</td>
            <td className="p-2">{format(parseISO(j.created_at), 'd MMM')}</td><td className="p-2 text-right">{money(j.total_cost)}</td></tr>)}
        </Table>
      )}
    </div>
  )
}

export function JobCardDetail() {
  const { id } = useParams()
  const { canWrite, user } = useFleetRole()
  const row = useRows('job_cards', { match: { id }, order: 'created_at' })
  const contractors = useRows('contractors', { order: 'company', ascending: true })
  const [f, setF] = useState(null); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  if (row.rows === null) return <LoadingRecords />
  const j = row.rows[0]
  if (!j) return <EmptyState title="Job card not found" action={<Link to="/fleet/condition/jobs" className="btn-primary">Back to job cards</Link>} />
  const form = f || { ...j, stopped_at: local(j.stopped_at), back_at: local(j.back_at), parts: j.parts || [], labour_cost: j.labour_cost ?? 0, cause: j.cause || '', cause_comment: j.cause_comment || '', work_done: j.work_done || '', done_by: j.done_by || '', assigned_to: j.assigned_to || '', contractor_id: j.contractor_id || '' }
  const set = (k, v) => setF({ ...form, [k]: v })
  const locked = j.status === 'Closed' || !canWrite
  const partsCost = form.parts.reduce((s, p) => s + Number(p.cost || 0), 0)
  const downtime = form.stopped_at && form.back_at ? (new Date(form.back_at) - new Date(form.stopped_at)) / 3600000 : null

  async function save(nextStatus) {
    const rec = { ...form, status: nextStatus || form.status }
    const e = validateJobCard(rec); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsUpdate('job_cards', { id: j.id }, {
        status: rec.status, priority: rec.priority, assigned_to: rec.assigned_to || null, contractor_id: rec.contractor_id || null,
        stopped_at: rec.stopped_at ? new Date(rec.stopped_at).toISOString() : null, back_at: rec.back_at ? new Date(rec.back_at).toISOString() : null,
        cause: rec.cause || null, cause_comment: rec.cause_comment || null, work_done: rec.work_done || null, done_by: rec.done_by || null,
        parts: rec.parts.map(p => ({ item: p.item, qty: Number(p.qty), cost: Number(p.cost || 0) })), labour_cost: Number(rec.labour_cost || 0) })
      setF(null); setOk(nextStatus === 'Closed' ? 'Job card closed.' : 'Job card saved.'); row.reload()
    } catch (x) { setErr(x.message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link to="/fleet/condition/jobs" className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></Link>
        <h2 className="text-lg font-bold text-navy flex-1">Job card #{j.number} · <Link to={`/fleet/machine/${j.equipment_id}`} className="underline">{j.equipment_id}</Link></h2>
        <Badge color={statusColor(j.status)}>{j.status}</Badge>
      </div>
      <SuccessBanner>{ok}</SuccessBanner>
      <div className="card text-sm space-y-1">
        <p><span className="text-gray-600">Fault:</span> <strong>{j.fault}</strong></p>
        <p><span className="text-gray-600">Opened:</span> {format(parseISO(j.created_at), 'd MMM yyyy HH:mm')} by {j.created_by || '—'} · source {j.source}</p>
        {j.expected_back && <p><span className="text-gray-600">Expected back:</span> {format(parseISO(j.expected_back), 'd MMM HH:mm')}</p>}
        {j.checked_by && <p><span className="text-gray-600">Checked and closed by:</span> {j.checked_by} on {format(parseISO(j.closed_at), 'd MMM yyyy HH:mm')}</p>}
      </div>
      <div className="card space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Select label="Priority" options={PRIORITIES} value={form.priority} onChange={e => set('priority', e.target.value)} disabled={locked} />
          <Select label="Status" options={JOB_STATUSES.filter(s => s !== 'Closed' || j.status === 'Closed')} value={form.status} onChange={e => set('status', e.target.value)} disabled={locked} />
          <Input label="Assigned to" value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} disabled={locked} />
          <Select label="Contractor" placeholder="Own staff" options={(contractors.rows || []).map(c => ({ value: c.id, label: c.company }))} value={form.contractor_id} onChange={e => set('contractor_id', e.target.value)} disabled={locked} />
          <Input label="Time stopped" type="datetime-local" value={form.stopped_at} onChange={e => set('stopped_at', e.target.value)} disabled={locked} />
          <Input label="Time back" type="datetime-local" value={form.back_at} onChange={e => set('back_at', e.target.value)} error={errs.back_at} disabled={locked} />
          <div><p className="form-label">Downtime</p><p className="text-lg font-bold text-navy">{downtime !== null && downtime > 0 ? `${downtime.toFixed(1)} h` : '—'}</p></div>
          <Select label="Cause" placeholder="Pick cause" options={CAUSES} value={form.cause} onChange={e => set('cause', e.target.value)} error={errs.cause} disabled={locked} />
        </div>
        <Input label="Cause comment" value={form.cause_comment} onChange={e => set('cause_comment', e.target.value)} disabled={locked} />
        <Input label="Work done" value={form.work_done} onChange={e => set('work_done', e.target.value)} error={errs.work_done} disabled={locked} />
        <Input label="Done by" value={form.done_by} onChange={e => set('done_by', e.target.value)} error={errs.done_by} disabled={locked} hint="The person who did the work cannot close the job." />
        <div className="space-y-2">
          <p className="form-label">Parts used</p>
          {form.parts.map((p, i) => <div key={i} className="grid grid-cols-[1fr_5rem_7rem_auto] gap-2">
            <input className="form-input" aria-label="Part" value={p.item} disabled={locked} onChange={e => set('parts', form.parts.map((x, k) => k === i ? { ...x, item: e.target.value } : x))} />
            <input className="form-input" aria-label="Quantity" type="number" min="0" value={p.qty} disabled={locked} onChange={e => set('parts', form.parts.map((x, k) => k === i ? { ...x, qty: e.target.value } : x))} />
            <input className="form-input" aria-label="Cost" type="number" min="0" value={p.cost} disabled={locked} onChange={e => set('parts', form.parts.map((x, k) => k === i ? { ...x, cost: e.target.value } : x))} />
            {!locked && <button onClick={() => set('parts', form.parts.filter((_, k) => k !== i))} className="p-2 text-red-700" aria-label="Remove part"><Trash2 size={16} /></button>}
          </div>)}
          {!locked && <button onClick={() => set('parts', [...form.parts, { item: '', qty: 1, cost: '' }])} className="btn-outline text-sm py-1.5">Add part</button>}
          {errs.parts && <p className="text-sm text-red-700">{errs.parts}</p>}
        </div>
        <div className="grid grid-cols-3 gap-3 items-end">
          <NumberInput label="Labour" prefix="$" value={form.labour_cost} onChange={e => set('labour_cost', e.target.value)} error={errs.labour_cost} disabled={locked} />
          <div><p className="form-label">Parts</p><p className="text-lg font-bold">{money(partsCost)}</p></div>
          <div><p className="form-label">Total cost</p><p className="text-lg font-bold text-navy">{money(partsCost + Number(form.labour_cost || 0))}</p></div>
        </div>
        <ErrorBox>{err}</ErrorBox>
        {!locked && <div className="flex flex-wrap gap-2">
          <button onClick={() => save()} className="btn-primary">Save</button>
          {j.status === 'Done' && ['Engineer', 'Manager'].includes(user?.role) && <button onClick={() => save('Closed')} className="btn-outline">Checked: close job</button>}
        </div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
export function Services() {
  const { canWrite } = useFleetRole()
  const due = useRows('service_due', { order: 'equipment_id', ascending: true })
  const recs = useRows('service_records', { order: 'date' })
  const [n, setN] = useState(null); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  if (due.rows === null || recs.rows === null) return <LoadingRecords />
  const order = { Overdue: 0, 'Due soon': 1, OK: 2, 'No rule': 3 }
  async function add() {
    const e = {}
    if (!n.equipment_id) e.equipment_id = 'Pick the machine.'
    if (!n.date) e.date = 'Date is required.'; else if (n.date > today()) e.date = 'Date cannot be in the future.'
    if (n.meter === '' || Number(n.meter) < 0) e.meter = 'Meter reading is required.'
    if (!n.work_done.trim()) e.work_done = 'Write the work done.'
    for (const k of ['parts_cost', 'labour_cost']) if (Number(n[k]) < 0) e[k] = 'Cannot be negative.'
    setErrs(e); setErr('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('service_records', { equipment_id: n.equipment_id, date: n.date, meter: Number(n.meter), work_done: n.work_done.trim(), done_by: n.done_by || null,
        parts_cost: Number(n.parts_cost || 0), labour_cost: Number(n.labour_cost || 0) })
      setN(null); setOk('Service recorded. Next due date and hours are recalculated.'); due.reload(); recs.reload()
    } catch (x) { setErr(x.message) }
  }
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {canWrite && !n && <button onClick={() => setN({ equipment_id: '', date: today(), meter: '', work_done: '', done_by: '', parts_cost: '', labour_cost: '' })} className="btn-primary gap-1.5"><Plus size={16} /> Record service</button>}
      {n && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Service record</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Select label="Machine" required placeholder="Pick machine" options={due.rows.map(m => ({ value: m.equipment_id, label: `${m.equipment_id} · ${m.type}` }))} value={n.equipment_id}
              onChange={e => { const m = due.rows.find(x => x.equipment_id === e.target.value); setN(p => ({ ...p, equipment_id: e.target.value, meter: m?.current_meter ?? '' })) }} error={errs.equipment_id} />
            <Input label="Date" type="date" required max={today()} value={n.date} onChange={e => setN(p => ({ ...p, date: e.target.value }))} error={errs.date} />
            <NumberInput label="Hour-meter" required value={n.meter} onChange={e => setN(p => ({ ...p, meter: e.target.value }))} error={errs.meter} />
            <Input label="Done by" value={n.done_by} onChange={e => setN(p => ({ ...p, done_by: e.target.value }))} />
            <NumberInput label="Parts" prefix="$" value={n.parts_cost} onChange={e => setN(p => ({ ...p, parts_cost: e.target.value }))} error={errs.parts_cost} />
            <NumberInput label="Labour" prefix="$" value={n.labour_cost} onChange={e => setN(p => ({ ...p, labour_cost: e.target.value }))} error={errs.labour_cost} />
          </div>
          <Input label="Work done" required value={n.work_done} onChange={e => setN(p => ({ ...p, work_done: e.target.value }))} error={errs.work_done} />
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={add} className="btn-primary flex-1">Save service</button><button onClick={() => setN(null)} className="btn-cancel">Cancel</button></div>
        </div>
      )}
      <Table head={['Machine', { l: 'Meter now', r: 1 }, 'Last service', 'Next due', 'Status']}>
        {[...due.rows].sort((a, b) => order[a.service_status] - order[b.service_status]).map(s => <tr key={s.equipment_id} className="border-t">
          <td className="p-2"><Link to={`/fleet/machine/${s.equipment_id}`} className="underline text-navy">{s.equipment_id}</Link> · {s.type}</td>
          <td className="p-2 text-right">{fmt(s.current_meter)}</td>
          <td className="p-2">{s.last_service_date ? `${showDate(s.last_service_date)} at ${fmt(s.last_service_meter)} h` : 'none recorded'}</td>
          <td className="p-2">{[s.due_meter != null && `${fmt(s.due_meter)} h`, s.due_date].filter(Boolean).join(' or ') || '—'}</td>
          <td className="p-2"><Badge color={statusColor(s.service_status)}>{s.service_status}</Badge></td></tr>)}
      </Table>
      {recs.rows.length > 0 && <div className="card space-y-1"><h3 className="font-bold text-navy">Service history</h3>
        <ul className="divide-y text-sm">{recs.rows.map(r => <li key={r.id} className="py-1.5 flex gap-2"><span className="w-24"><DateText iso={r.date} /></span><span className="w-16">{r.equipment_id}</span>
          <span className="flex-1">{r.work_done} · {fmt(r.meter)} h</span><span>{money(r.total_cost)}</span></li>)}</ul></div>}
    </div>
  )
}
export { num }
