// Machine register, machines down now, documents and status changes.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { differenceInDays, differenceInHours, format, parseISO } from 'date-fns'
import { ArrowLeft, Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { PhotoField } from '../../components/ui/PhotoField'
import { MACHINE_TYPES, contractorOf } from './tracker'
import { MACHINE_STATUSES, PRIORITIES, DOC_KINDS, useFleetRole, ErrorBox, statusColor, num, fmt, money, Table, Parts } from './common'
import { DateText } from '../../components/ui/DateText'
import { showDate } from '../../lib/dates'

const blankMachine = () => ({ id: '', type: '', description: '', fuel_by: 'Mine', make: '', model: '', year: '', serial_no: '', reg_no: '', ownership: 'Owned', contractor: '',
  paid_per: 'Hour', day_rate: '', night_rate: '', shift_rate: '', contract_start: '', contract_end: '', purchase_cost: '', current_meter: '',
  service_every_hours: '', service_every_days: '', load_size_m3: '', photos: [], notes: '' })

export function validateMachine(m, existingIds = []) {
  const e = {}
  if (!m.id.trim()) e.id = 'Fleet number is required.'
  else if (existingIds.includes(m.id.trim().toUpperCase())) e.id = 'This fleet number is already used.'
  if (!m.type.trim()) e.type = 'Type is required.'
  if (m.year !== '' && (Number(m.year) < 1950 || Number(m.year) > 2100)) e.year = 'Year must be between 1950 and 2100.'
  for (const k of ['purchase_cost', 'current_meter', 'day_rate', 'night_rate', 'shift_rate']) if (m[k] !== '' && Number(m[k]) < 0) e[k] = 'Cannot be negative.'
  for (const k of ['service_every_hours', 'service_every_days', 'load_size_m3']) if (m[k] !== '' && Number(m[k]) <= 0) e[k] = 'Must be more than zero.'
  if (m.ownership === 'Hired') {
    if (!m.contractor.trim()) e.contractor = 'A hired machine needs its supplier.'
    if (!Number(m.day_rate) && !Number(m.shift_rate)) e.day_rate = 'A hired machine needs its hire rate.'
    if (!m.contract_start) e.contract_start = 'Contract start date is required.'
  }
  if (m.contract_end && m.contract_start && m.contract_end < m.contract_start) e.contract_end = 'Contract end must be after the start.'
  return e
}

function MachineForm({ existingIds, onDone }) {
  const [m, setM] = useState(blankMachine())
  const [errs, setErrs] = useState({}); const [err, setErr] = useState('')
  const set = k => e => setM(p => ({ ...p, [k]: e.target.value }))
  async function save() {
    const e = validateMachine(m, existingIds); setErrs(e); setErr('')
    if (Object.keys(e).length) return
    const row = { ...m, id: m.id.trim().toUpperCase(), status: 'Working' }
    for (const k of ['year', 'day_rate', 'night_rate', 'shift_rate', 'purchase_cost', 'current_meter', 'service_every_hours', 'service_every_days', 'load_size_m3']) row[k] = num(m[k])
    for (const k of ['contract_start', 'contract_end']) row[k] = m[k] || null
    if (row.ownership === 'Owned') { row.contractor = null; row.contract_start = null; row.contract_end = null }
    try { await opsInsert('equipment', row); onDone(`Machine ${row.id} added.`) } catch (x) { setErr(x.message) }
  }
  return (
    <div className="card space-y-3">
      <h3 className="font-bold text-navy">Add machine</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Input label="Fleet number" required value={m.id} onChange={set('id')} error={errs.id} placeholder="e.g. EX-02" />
        <Input label="Type" required list="machine-types" value={m.type} onChange={set('type')} error={errs.type} placeholder="Excavator, Front End Loader, Tipper…" />
        <datalist id="machine-types">{MACHINE_TYPES.map(t => <option key={t} value={t} />)}</datalist>
        <Input label="Make / model / description" value={m.description} onChange={set('description')} placeholder="e.g. CAT 330" />
        <Input label="Make" value={m.make} onChange={set('make')} />
        <Input label="Model" value={m.model} onChange={set('model')} />
        <NumberInput label="Year" value={m.year} onChange={set('year')} error={errs.year} step="1" />
        <Input label="Serial number" value={m.serial_no} onChange={set('serial_no')} />
        <Input label="Registration" value={m.reg_no} onChange={set('reg_no')} />
        <NumberInput label="Current hour-meter" value={m.current_meter} onChange={set('current_meter')} error={errs.current_meter} />
        <Select label="Ownership" options={['Owned', 'Hired']} value={m.ownership} onChange={set('ownership')} />
        {m.ownership === 'Owned' && <NumberInput label="Purchase cost" prefix="$" value={m.purchase_cost} onChange={set('purchase_cost')} error={errs.purchase_cost} />}
        {m.ownership === 'Hired' && <>
          <Input label="Supplier" required value={m.contractor} onChange={set('contractor')} error={errs.contractor} />
          <Select label="Rate unit" options={['Hour', 'Shift', 'Day', 'Month']} value={m.paid_per} onChange={set('paid_per')} />
          <NumberInput label={m.paid_per === 'Shift' ? 'Rate per shift' : 'Day rate'} prefix="$" value={m.paid_per === 'Shift' ? m.shift_rate : m.day_rate}
            onChange={set(m.paid_per === 'Shift' ? 'shift_rate' : 'day_rate')} error={errs.day_rate} />
          {m.paid_per === 'Hour' && <NumberInput label="Night rate" prefix="$" value={m.night_rate} onChange={set('night_rate')} error={errs.night_rate} hint="Night hours are paid at this rate" />}
          <Input label="Contract start" type="date" required value={m.contract_start} onChange={set('contract_start')} error={errs.contract_start} />
          <Input label="Contract end" type="date" value={m.contract_end} onChange={set('contract_end')} error={errs.contract_end} />
        </>}
        <Select label="Fuel provided by" options={['Mine', 'Contractor']} value={m.fuel_by} onChange={set('fuel_by')} />
        <NumberInput label="Service every" suffix="hours" value={m.service_every_hours} onChange={set('service_every_hours')} error={errs.service_every_hours} />
        <NumberInput label="Service every" suffix="days" value={m.service_every_days} onChange={set('service_every_days')} error={errs.service_every_days} />
        <NumberInput label="Load size (trucks)" suffix="m³" value={m.load_size_m3} onChange={set('load_size_m3')} error={errs.load_size_m3} />
      </div>
      <PhotoField label="Photos" folder="machines" bucket="ops-photos" paths={m.photos} onChange={p => setM(x => ({ ...x, photos: p }))} />
      <ErrorBox>{err}</ErrorBox>
      <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save machine</button><button onClick={() => onDone('')} className="btn-cancel">Cancel</button></div>
    </div>
  )
}

export function MachineList() {
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const svc = useRows('service_due', { order: 'equipment_id', ascending: true })
  const [status, setStatus] = useState(''); const [own, setOwn] = useState(''); const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false); const [ok, setOk] = useState('')
  if (eq.rows === null) return <LoadingRecords />
  const needle = q.trim().toLowerCase()
  const shown = eq.rows.filter(m => (!status || m.status === status) && (!own || m.ownership === own)
    && (!needle || [m.id, m.type, m.make, m.model, m.contractor].some(v => String(v || '').toLowerCase().includes(needle))))
  const down = eq.rows.filter(m => ['Down', 'In workshop'].includes(m.status))
  const sv = id => (svc.rows || []).find(s => s.equipment_id === id)
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {eq.err && <LoadError message={eq.err} onRetry={eq.reload} />}
      {down.length > 0 && (
        <div className="card border-red-300 bg-red-50 space-y-1">
          <h3 className="font-bold text-red-800">Machines down now</h3>
          {down.map(m => <Link key={m.id} to={`/fleet/machine/${m.id}`} className="flex items-center text-sm gap-2 min-h-[44px] sm:min-h-0">
            <strong>{m.id}</strong><span className="flex-1"><Parts items={[m.type, m.status]} /></span>
            <span>{m.down_since ? `${differenceInHours(new Date(), parseISO(m.down_since))} h` : ''}{m.expected_back ? ` · back ${format(parseISO(m.expected_back), 'd MMM HH:mm')}` : ''}</span></Link>)}
        </div>
      )}
      {canWrite && !adding && <button onClick={() => setAdding(true)} className="btn-primary gap-1.5"><Plus size={16} /> Add machine</button>}
      {adding && <MachineForm existingIds={eq.rows.map(m => m.id.toUpperCase())} onDone={msg => { setAdding(false); if (msg) { setOk(msg); eq.reload() } }} />}
      <div className="card grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div><label htmlFor="m-st" className="form-label">Status</label><select id="m-st" className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All</option>{MACHINE_STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label htmlFor="m-own" className="form-label">Ownership</label><select id="m-own" className="form-select" value={own} onChange={e => setOwn(e.target.value)}>
          <option value="">All</option><option>Owned</option><option>Hired</option></select></div>
        <div className="col-span-2 sm:col-span-1"><label htmlFor="m-q" className="form-label">Search</label><input id="m-q" className="form-input" value={q} onChange={e => setQ(e.target.value)} placeholder="Fleet no, type, supplier…" /></div>
      </div>
      {shown.length === 0 ? <EmptyState title={eq.rows.length ? 'No machines match' : 'No machines yet'} description="Add machines to the register to log hours, fuel and repairs." /> : (
        <Table rows={shown} cards={m => { const s = sv(m.id); return { title: <Link to={`/fleet/machine/${m.id}`} className="underline inline-flex items-center min-h-[44px] -my-3">{m.id}</Link>, sub: <Parts items={[m.type, contractorOf(m)]} />,
            badge: <><Badge color={statusColor(m.status)}>{m.status}</Badge>{s && <Badge color={statusColor(s.service_status)}>{`Service: ${s.service_status}`}</Badge>}</>,
            lines: [['Rate', m.ownership === 'Hired' ? [m.day_rate && `${money(m.day_rate)} day`, m.night_rate && `${money(m.night_rate)} night`, m.shift_rate && `${money(m.shift_rate)} shift`].filter(Boolean).join(' · ') || '—' : 'Owned'],
              ['Hour meter', m.current_meter ? fmt(m.current_meter) : null], ['Make / model', [m.description, m.make, m.model].filter(Boolean).join(' · ')]] } }}
          exportName="fleet" head={['Equipment ID', 'Type', 'Make / model / description', 'Owned or hired', 'Contractor / owner', 'Paid per', { l: 'Day rate', r: 1 }, { l: 'Night rate', r: 1 },
          { l: 'Shift rate', r: 1 }, 'Fuel provided by', { l: 'Hour meter', r: 1 }, 'Status', 'Service']}>
          {shown.map(m => { const s = sv(m.id); return (
            <tr key={m.id} className="border-t">
              <td className="p-2"><Link to={`/fleet/machine/${m.id}`} className="font-semibold text-navy underline">{m.id}</Link></td>
              <td className="p-2">{m.type}</td>
              <td className="p-2">{[m.description, m.make, m.model].filter(Boolean).join(' · ') || '—'}</td>
              <td className="p-2">{m.ownership}</td><td className="p-2">{contractorOf(m)}</td>
              <td className="p-2">{m.ownership === 'Hired' ? m.paid_per : '—'}</td>
              <td className="p-2 text-right">{money(m.day_rate)}</td><td className="p-2 text-right">{money(m.night_rate)}</td><td className="p-2 text-right">{money(m.shift_rate)}</td>
              <td className="p-2">{m.fuel_by || 'Mine'}</td>
              <td className="p-2 text-right">{fmt(m.current_meter)}</td>
              <td className="p-2"><Badge color={statusColor(m.status)}>{m.status}</Badge></td>
              <td className="p-2">{s ? <Badge color={statusColor(s.service_status)}>{s.service_status}</Badge> : '—'}</td>
            </tr>) })}
        </Table>
      )}
    </div>
  )
}

function StatusChange({ m, onDone }) {
  const [st, setSt] = useState(m.status === 'Working' ? 'Down' : 'Working')
  const [fault, setFault] = useState(''); const [back, setBack] = useState(''); const [prio, setPrio] = useState('Machine down'); const [err, setErr] = useState('')
  const goingDown = ['Down', 'In workshop'].includes(st)
  async function save() {
    setErr('')
    if (goingDown && !fault.trim()) { setErr('Describe the fault.'); return }
    if (goingDown && !back) { setErr('Give the expected return time.'); return }
    if (goingDown && new Date(back) <= new Date()) { setErr('Expected return must be in the future.'); return }
    try { await opsRpc('machine_set_status', { p_id: m.id, p_status: st, p_fault: fault || null, p_expected_back: back ? new Date(back).toISOString() : null, p_priority: prio }); onDone(`${m.id} is now ${st}.`) }
    catch (x) { setErr(x.message) }
  }
  return (
    <div className="card space-y-3 border-amber-300">
      <h3 className="font-bold text-navy">Change status of {m.id}</h3>
      <div className="grid grid-cols-2 gap-3">
        <Select label="New status" options={MACHINE_STATUSES.filter(s => s !== m.status)} value={st} onChange={e => setSt(e.target.value)} />
        {goingDown && <Select label="Priority" options={PRIORITIES} value={prio} onChange={e => setPrio(e.target.value)} />}
        {goingDown && <Input label="Fault" required value={fault} onChange={e => setFault(e.target.value)} />}
        {goingDown && <Input label="Expected back" type="datetime-local" required value={back} onChange={e => setBack(e.target.value)} />}
      </div>
      {goingDown && <p className="text-xs text-gray-600">A job card is created for the fault.</p>}
      <ErrorBox>{err}</ErrorBox>
      <div className="flex gap-2"><button onClick={save} className="btn-primary">Save status</button><button onClick={() => onDone('')} className="btn-cancel">Cancel</button></div>
    </div>
  )
}

export function MachineDetail() {
  const { id } = useParams()
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { match: { id }, order: 'id' })
  const docs = useRows('equipment_documents', { match: { equipment_id: id }, order: 'expiry_date', ascending: true })
  const logs = useRows('equipment_daily_log', { match: { equipment_id: id }, order: 'date' })
  const jobs = useRows('job_cards', { match: { equipment_id: id }, order: 'created_at' })
  const svc = useRows('service_due', { match: { equipment_id: id }, order: 'equipment_id' })
  const month = useRows('machine_month', { match: { equipment_id: id }, order: 'month' })
  const [changing, setChanging] = useState(false); const [ok, setOk] = useState(''); const [err, setErr] = useState('')
  const [doc, setDoc] = useState({ kind: 'Insurance', number: '', expiry_date: '' })
  const [edit, setEdit] = useState(null)
  const reload = () => { eq.reload(); docs.reload(); jobs.reload() }

  if (eq.rows === null) return <LoadingRecords />
  const m = eq.rows[0]
  if (!m) return <EmptyState title="Machine not found" action={<Link to="/fleet" className="btn-primary">Back to machines</Link>} />
  const s = (svc.rows || [])[0]

  async function addDoc() {
    setErr('')
    if (!doc.number.trim() && !doc.expiry_date) { setErr('Give the document number or expiry date.'); return }
    try { await opsInsert('equipment_documents', { equipment_id: m.id, kind: doc.kind, number: doc.number || null, expiry_date: doc.expiry_date || null }); setDoc({ kind: 'Insurance', number: '', expiry_date: '' }); setOk('Document added.'); docs.reload() }
    catch (x) { setErr(x.message) }
  }
  async function saveEdit() {
    setErr('')
    for (const k of ['service_every_hours', 'service_every_days', 'load_size_m3']) if (edit[k] !== '' && Number(edit[k]) <= 0) { setErr('Service intervals and load size must be more than zero.'); return }
    for (const k of ['day_rate', 'night_rate', 'shift_rate']) if (edit[k] !== '' && Number(edit[k]) < 0) { setErr('Rates cannot be negative.'); return }
    if (!String(edit.type).trim()) { setErr('Type is required.'); return }
    if (m.ownership === 'Hired' && !String(edit.contractor).trim()) { setErr('A hired machine needs its contractor.'); return }
    try { await opsUpdate('equipment', { id: m.id }, { service_every_hours: num(edit.service_every_hours), service_every_days: num(edit.service_every_days), load_size_m3: num(edit.load_size_m3), notes: edit.notes || null,
      type: edit.type.trim(), description: edit.description.trim() || null, fuel_by: edit.fuel_by, paid_per: edit.paid_per,
      day_rate: num(edit.day_rate) ?? 0, night_rate: num(edit.night_rate) ?? 0, shift_rate: num(edit.shift_rate) ?? 0,
      ...(m.ownership === 'Hired' ? { contractor: edit.contractor.trim() } : {}) }); setEdit(null); setOk('Saved.'); eq.reload() }
    catch (x) { setErr(x.message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link to="/fleet" className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></Link>
        <h2 className="text-lg font-bold text-navy flex-1">{m.id} · {m.type}</h2>
        <Badge color={statusColor(m.status)}>{m.status}</Badge>
        {canWrite && !changing && <button onClick={() => setChanging(true)} className="btn-outline text-sm py-1.5">{m.status === 'Working' ? 'Mark down' : 'Change status'}</button>}
      </div>
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {changing && <StatusChange m={m} onDone={msg => { setChanging(false); if (msg) { setOk(msg); reload() } }} />}
      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div><p className="text-gray-600">Make / model</p><p className="font-semibold">{[m.make, m.model, m.year].filter(Boolean).join(' ') || '—'}</p></div>
        <div><p className="text-gray-600">Serial / reg</p><p className="font-semibold">{[m.serial_no, m.reg_no].filter(Boolean).join(' · ') || '—'}</p></div>
        <div><p className="text-gray-600">Hour-meter</p><p className="font-semibold">{fmt(m.current_meter)} h</p></div>
        <div><p className="text-gray-600">Ownership</p><p className="font-semibold">{m.ownership === 'Hired' ? `Hired from ${m.contractor} · ${money(m.paid_per === 'Shift' ? m.shift_rate : m.day_rate)}/${m.paid_per?.toLowerCase()}` : `Owned${m.purchase_cost ? ` · ${money(m.purchase_cost)}` : ''}`}</p></div>
        {m.ownership === 'Hired' && <div><p className="text-gray-600">Contract</p><p className="font-semibold">{m.contract_start || '—'} to {m.contract_end || 'open'}</p></div>}
        <div><p className="text-gray-600">Next service</p><p className="font-semibold">{s ? <><Badge color={statusColor(s.service_status)}>{s.service_status}</Badge> {s.due_meter ? `${fmt(s.due_meter)} h` : ''}{s.due_date ? ` · ${showDate(s.due_date)}` : ''}</> : '—'}</p></div>
        <div><p className="text-gray-600">Service rule</p><p className="font-semibold">{[m.service_every_hours && `every ${m.service_every_hours} h`, m.service_every_days && `every ${m.service_every_days} days`].filter(Boolean).join(' or ') || 'not set'}</p></div>
        {m.load_size_m3 && <div><p className="text-gray-600">Load size</p><p className="font-semibold">{m.load_size_m3} m³</p></div>}
      </div>
      {canWrite && (edit ? (
        <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          <Input label="Type" list="machine-types" value={edit.type} onChange={e => setEdit(p => ({ ...p, type: e.target.value }))} />
          <datalist id="machine-types">{MACHINE_TYPES.map(t => <option key={t} value={t} />)}</datalist>
          <Input label="Make / model / description" value={edit.description} onChange={e => setEdit(p => ({ ...p, description: e.target.value }))} />
          {m.ownership === 'Hired' && <Input label="Contractor / owner" value={edit.contractor} onChange={e => setEdit(p => ({ ...p, contractor: e.target.value }))} />}
          {m.ownership === 'Hired' && <Select label="Paid per" options={['Hour', 'Shift', 'Day', 'Month']} value={edit.paid_per} onChange={e => setEdit(p => ({ ...p, paid_per: e.target.value }))} />}
          {m.ownership === 'Hired' && <NumberInput label="Day rate" prefix="$" value={edit.day_rate} onChange={e => setEdit(p => ({ ...p, day_rate: e.target.value }))} />}
          {m.ownership === 'Hired' && <NumberInput label="Night rate" prefix="$" value={edit.night_rate} onChange={e => setEdit(p => ({ ...p, night_rate: e.target.value }))} />}
          {m.ownership === 'Hired' && <NumberInput label="Shift rate" prefix="$" value={edit.shift_rate} onChange={e => setEdit(p => ({ ...p, shift_rate: e.target.value }))} />}
          <Select label="Fuel provided by" options={['Mine', 'Contractor']} value={edit.fuel_by} onChange={e => setEdit(p => ({ ...p, fuel_by: e.target.value }))} />
          <NumberInput label="Service every" suffix="hours" value={edit.service_every_hours} onChange={e => setEdit(p => ({ ...p, service_every_hours: e.target.value }))} />
          <NumberInput label="Service every" suffix="days" value={edit.service_every_days} onChange={e => setEdit(p => ({ ...p, service_every_days: e.target.value }))} />
          <NumberInput label="Load size" suffix="m³" value={edit.load_size_m3} onChange={e => setEdit(p => ({ ...p, load_size_m3: e.target.value }))} />
          <div className="flex gap-2"><button onClick={saveEdit} className="btn-primary">Save</button><button onClick={() => setEdit(null)} className="btn-cancel">Cancel</button></div>
        </div>
      ) : <button onClick={() => setEdit({ service_every_hours: m.service_every_hours ?? '', service_every_days: m.service_every_days ?? '', load_size_m3: m.load_size_m3 ?? '', notes: m.notes || '',
        type: m.type || '', description: m.description || '', contractor: m.contractor || '', paid_per: m.paid_per || 'Hour', fuel_by: m.fuel_by || 'Mine',
        day_rate: m.day_rate ?? '', night_rate: m.night_rate ?? '', shift_rate: m.shift_rate ?? '' })} className="btn-outline text-sm">Edit details, rates and service</button>)}

      <div className="card space-y-2">
        <h3 className="font-bold text-navy">Documents</h3>
        {(docs.rows || []).length === 0 && <p className="text-sm text-gray-600">No documents recorded.</p>}
        <ul className="divide-y">{(docs.rows || []).map(d => {
          const left = d.expiry_date ? differenceInDays(parseISO(d.expiry_date), new Date()) : null
          return <li key={d.id} className="py-1.5 flex text-sm gap-2"><span className="flex-1">{d.kind} {d.number || ''}</span>
            {d.expiry_date && <Badge color={left < 0 ? 'red' : left <= 30 ? 'amber' : 'green'}>{left < 0 ? 'Expired' : `expires ${d.expiry_date}`}</Badge>}</li>
        })}</ul>
        {canWrite && <div className="grid grid-cols-4 gap-2 items-end">
          <Select label="Document" options={DOC_KINDS} value={doc.kind} onChange={e => setDoc(p => ({ ...p, kind: e.target.value }))} />
          <Input label="Number" value={doc.number} onChange={e => setDoc(p => ({ ...p, number: e.target.value }))} />
          <Input label="Expiry" type="date" value={doc.expiry_date} onChange={e => setDoc(p => ({ ...p, expiry_date: e.target.value }))} />
          <button onClick={addDoc} className="btn-outline">Add document</button></div>}
      </div>

      <div className="card space-y-2">
        <h3 className="font-bold text-navy">Job cards</h3>
        {(jobs.rows || []).length === 0 ? <p className="text-sm text-gray-600">No job cards.</p> :
          <ul className="divide-y">{jobs.rows.map(j => <li key={j.id} className="py-1.5 text-sm flex gap-2">
            <Link to={`/fleet/condition/jobs/${j.id}`} className="text-navy underline">#{j.number}</Link><span className="flex-1">{j.fault}</span>
            <Badge color={statusColor(j.status)}>{j.status}</Badge></li>)}</ul>}
      </div>

      <div className="card space-y-2">
        <h3 className="font-bold text-navy">By month</h3>
        {(month.rows || []).length === 0 ? <p className="text-sm text-gray-600">No logged hours yet.</p> :
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-gray-600"><tr><th>Month</th><th className="text-right">Hours</th><th className="text-right">Fuel L/h</th><th className="text-right">Availability</th><th className="text-right">Use</th><th className="text-right">Cost/h</th></tr></thead>
            <tbody>{month.rows.map(r => <tr key={r.month} className="border-t"><td className="py-1">{format(parseISO(r.month), 'MMM yyyy')}</td><td className="text-right">{fmt(r.hours_worked)}</td>
              <td className="text-right">{fmt(r.fuel_per_hour, 2)}</td><td className="text-right">{r.availability_pct ?? '—'}%</td><td className="text-right">{r.use_pct ?? '—'}%</td><td className="text-right">{money(r.cost_per_hour)}</td></tr>)}</tbody></table></div>}
      </div>

      <div className="card space-y-2">
        <h3 className="font-bold text-navy">Recent daily logs</h3>
        {(logs.rows || []).length === 0 ? <p className="text-sm text-gray-600">No daily logs.</p> :
          <ul className="divide-y text-sm">{logs.rows.slice(0, 10).map(l => <li key={l.id} className="py-1 flex gap-2"><span className="w-24"><DateText iso={l.date} /></span><span className="w-12">{l.shift}</span>
            <span className="flex-1">{l.operator} · {fmt(l.start_meter)}→{fmt(l.end_meter)} = {fmt(l.hours_worked)} h</span>{l.fuel_jump && <Badge color="amber">Fuel jump</Badge>}</li>)}</ul>}
      </div>
    </div>
  )
}

export const todayStr = today
