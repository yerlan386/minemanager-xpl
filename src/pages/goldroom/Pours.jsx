import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Plus, Download, Flame, ChevronRight, Lock } from 'lucide-react'
import { goldSave, goldSelect, g } from '../../lib/gold'
import { exportCsv } from '../../lib/exportCsv'
import { today } from '../../lib/validate'
import { useStaff } from '../../hooks/useStaff'
import { Input, NumberInput, VoiceTextarea } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { SignaturePad } from '../../components/ui/SignaturePad'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { useGoldRows, useGoldRow, useGoldWriter, useDateFilter, Filters, BackHeader, Row, StatusPill, ErrorBox, PersonSelect } from './common'

export function PourList() {
  const { canWrite } = useGoldWriter()
  const { rows, err, reload } = useGoldRows('goldroom_pours', { order: 'date_of_pour' })
  const df = useDateFilter(365)
  const [status, setStatus] = useState(''); const [owner, setOwner] = useState(''); const [q, setQ] = useState('')
  const owners = useMemo(() => [...new Set((rows || []).map(r => r.created_by).filter(Boolean))].sort(), [rows])
  const n = q.trim().toLowerCase()
  const shown = (rows || []).filter(r => r.date_of_pour >= df.from && r.date_of_pour <= df.to)
    .filter(r => !status || r.status === status).filter(r => !owner || r.created_by === owner)
    .filter(r => !n || [r.bar_number, r.bar_seal_no, r.poured_by, r.witness].some(v => String(v || '').toLowerCase().includes(n)))
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {canWrite && <Link to="/goldroom/pours/new" className="btn-primary flex-1 gap-2"><Plus size={18} /> New pour</Link>}
        <button disabled={!shown.length} className="btn-outline gap-1.5 px-3" onClick={() => exportCsv(`gold-pours-${df.from}-to-${df.to}`, [
          { key: 'date_of_pour', label: 'Date of Pour' }, { key: 'bar_number', label: 'Bar' }, { key: 'input_weight_g', label: 'Input (g)' },
          { key: 'bar_weight_g', label: 'Bar (g)' }, { key: 'loss_g', label: 'Loss (g)' }, { key: 'loss_reason', label: 'Loss reason' },
          { key: 'purity_pct', label: 'Purity %' }, { key: 'poured_by', label: 'Poured by' }, { key: 'witness', label: 'Witness' }, { key: 'status', label: 'Status' }], shown)}>
          <Download size={16} /> Export</button>
      </div>
      <Filters df={df} status={status} setStatus={setStatus} statuses={['Draft', 'Closed']} owner={owner} setOwner={setOwner} owners={owners} q={q} setQ={setQ} placeholder="Bar, seal, person…" />
      {err && <LoadError message={err} onRetry={reload} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={Flame} title={rows.length ? 'No pours match these filters' : 'No pours yet'}
          description={rows.length ? 'Change the dates or clear the filters.' : 'A pour turns sealed containers from the safe into one bar. It never creates gold.'} />
      ) : (
        <ul className="space-y-2">{shown.map(r => (
          <li key={r.id}><Link to={`/goldroom/pours/${r.id}`} className="card flex items-center gap-3 hover:shadow-md">
            <div className="flex-1"><p className="font-semibold text-navy">{r.date_of_pour} · Bar {r.bar_number || '—'}</p>
              <p className="text-sm text-gray-600">Input {g(r.input_weight_g)} · bar {g(r.bar_weight_g)} · loss {g(r.loss_g)}</p></div>
            <StatusPill status={r.status} /><ChevronRight size={18} className="text-gray-400" />
          </Link></li>))}</ul>
      )}
    </div>
  )
}

const EMPTY = { date_of_pour: today(), container_ids: [], bar_weight_g: '', loss_reason: '', bar_number: '', bar_seal_no: '', purity_pct: '',
  poured_by: '', witness: '', photos: { scale: [], bar: [] }, signatures: {} }

export function PourForm() {
  const { id } = useParams(); const nav = useNavigate()
  const { canWrite } = useGoldWriter()
  const staff = useStaff()
  const { row } = useGoldRow('goldroom_pours', id)
  const { rows: items } = useGoldRows('gold_items', { order: 'created_at' })
  const { rows: seals } = useGoldRows('gold_seals', { order: 'used_at' })
  const [f, setF] = useState(id ? null : EMPTY)
  const [e, setE] = useState({}); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { if (id && row) setF({ ...EMPTY, ...row, bar_weight_g: row.bar_weight_g ?? '', purity_pct: row.purity_pct ?? '',
    photos: { ...EMPTY.photos, ...(row.photos || {}) }, signatures: row.signatures || {} }) }, [id, row])
  if (id && row === undefined) return <LoadingRecords />
  if (id && row === null) return <NotFound />
  if (!f || items === null) return <LoadingRecords />
  if (!canWrite) return <ErrorBox>Only Goldroom records a pour.</ErrorBox>
  if (f.status === 'Closed') return <div className="card flex gap-2 items-center"><Lock size={18} /> This pour is closed and cannot be edited.</div>

  const set = k => v => setF(p => ({ ...p, [k]: v?.target ? v.target.value : v }))
  const containers = items.filter(i => i.kind === 'Container' && i.status === 'In safe' && !i.seal_hold)
  const input = items.filter(i => f.container_ids.includes(i.id)).reduce((s, i) => s + Number(i.weight_g), 0)
  const bar = f.bar_weight_g === '' ? null : Number(f.bar_weight_g)
  const loss = bar === null ? null : input - bar
  const toggle = cid => setF(p => ({ ...p, container_ids: p.container_ids.includes(cid) ? p.container_ids.filter(x => x !== cid) : [...p.container_ids, cid] }))

  async function save(closing) {
    const x = {}
    if (f.date_of_pour > today()) x.date_of_pour = 'Date of Pour cannot be in the future.'
    if (bar !== null && bar < 0) x.bar_weight_g = 'Weight cannot be negative.'
    if (bar !== null && bar > input) x.bar_weight_g = `Bar weight cannot be more than the input weight (${input.toFixed(3)} g). Pouring never creates gold.`
    if (f.purity_pct !== '' && (Number(f.purity_pct) < 0 || Number(f.purity_pct) > 100)) x.purity_pct = 'Purity must be between 0 and 100.'
    if (f.bar_seal_no && (seals || []).some(s => s.seal_no.toLowerCase() === f.bar_seal_no.trim().toLowerCase())) x.bar_seal_no = 'This seal number has been used before.'
    if (f.poured_by && f.poured_by === f.witness) x.witness = 'The witness must be a different person.'
    if (closing) {
      if (!f.container_ids.length) x.containers = 'Pick at least one container.'
      if (bar === null) x.bar_weight_g = x.bar_weight_g || 'Required to close.'
      if (loss > 0 && !f.loss_reason.trim()) x.loss_reason = `Explain the loss of ${loss.toFixed(3)} g.`
      if (!f.bar_number.trim()) x.bar_number = 'Required.'
      if (!f.bar_seal_no.trim()) x.bar_seal_no = x.bar_seal_no || 'Required.'
      if (!f.poured_by) x.poured_by = 'Required.'
      if (!f.witness) x.witness = x.witness || 'Required.'
      if (!f.photos.scale.length) x.scale = 'Photo of the scale is required to close.'
      if (!f.photos.bar.length) x.bar = 'Photo of the bar is required to close.'
      if (!f.signatures.person) x.sig_person = 'Must sign.'
      if (!f.signatures.witness) x.sig_witness = 'Must sign.'
    }
    setE(x); setErr(''); if (Object.keys(x).length) return
    setBusy(true)
    try {
      const saved = await goldSave('goldroom_pours', { ...(id ? { id } : {}), date_of_pour: f.date_of_pour, container_ids: f.container_ids,
        bar_weight_g: bar, loss_reason: f.loss_reason || null, bar_number: f.bar_number.trim() || null, bar_seal_no: f.bar_seal_no.trim() || null,
        purity_pct: f.purity_pct === '' ? null : Number(f.purity_pct), poured_by: f.poured_by || null, witness: f.witness || null,
        photos: f.photos, signatures: f.signatures, status: closing ? 'Closed' : 'Draft' })
      nav(closing ? `/goldroom/pours/${saved.id}` : `/goldroom/pours/${saved.id}/edit`, { replace: true, state: { saved: closing ? 'Pour closed. The bar is in the safe register.' : 'Draft saved.' } })
      if (!closing && id) setErr('')
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom/pours" title={id ? 'Edit pour (draft)' : 'New pour'} />
      <div className="card space-y-3">
        <Input label="Date of Pour" type="date" value={f.date_of_pour} max={today()} onChange={set('date_of_pour')} required error={e.date_of_pour} />
        <div>
          <p className="text-sm font-semibold text-gray-800">Containers to pour<span className="text-red-600 ml-1">*</span></p>
          {containers.length === 0 && !f.container_ids.length ? <p className="text-sm text-gray-600">No sealed containers in the safe.</p> : (
            <ul className="divide-y border rounded-xl mt-1">{[...containers, ...items.filter(i => f.container_ids.includes(i.id) && !containers.includes(i))].map(c => (
              <li key={c.id}><label className="flex items-center gap-3 p-3 cursor-pointer">
                <input type="checkbox" checked={f.container_ids.includes(c.id)} onChange={() => toggle(c.id)} className="w-5 h-5" />
                <span className="flex-1">{c.number} · seal {c.seal_no}</span><strong>{g(c.weight_g)}</strong></label></li>))}</ul>)}
          {e.containers && <p role="alert" className="text-sm font-medium text-red-700">{e.containers}</p>}
        </div>
        <div className="rounded-xl bg-navy/5 p-3 grid grid-cols-3 gap-2 text-center" aria-live="polite">
          <div><p className="text-xs text-gray-600">Input weight</p><p className="font-bold text-navy">{g(input)}</p></div>
          <div><p className="text-xs text-gray-600">Bar weight</p><p className="font-bold text-navy">{g(bar)}</p></div>
          <div><p className="text-xs text-gray-600">Loss</p><p className={`font-bold ${loss < 0 ? 'text-red-700' : 'text-navy'}`}>{g(loss)}</p></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label="Poured bar weight" suffix="g" value={f.bar_weight_g} onChange={set('bar_weight_g')} min="0" step="0.001" required error={e.bar_weight_g} />
          <NumberInput label="Purity (if known)" suffix="%" value={f.purity_pct} onChange={set('purity_pct')} min="0" max="100" step="0.01" error={e.purity_pct} />
          <Input label="Bar number" value={f.bar_number} onChange={set('bar_number')} required error={e.bar_number} />
          <Input label="Bar seal number" value={f.bar_seal_no} onChange={set('bar_seal_no')} required error={e.bar_seal_no} />
        </div>
        {loss > 0 && <VoiceTextarea label="Loss explanation" required value={f.loss_reason} onChange={set('loss_reason')} error={e.loss_reason} rows={2} />}
        <div className="grid grid-cols-2 gap-3">
          <PersonSelect label="Poured by" value={f.poured_by} onChange={set('poured_by')} staff={staff} error={e.poured_by} />
          <PersonSelect label="Witness" value={f.witness} onChange={set('witness')} staff={staff} error={e.witness} exclude={f.poured_by} />
        </div>
        <PhotoField label="Photo: scale" folder="pours" required paths={f.photos.scale} error={e.scale} onChange={p => setF(x => ({ ...x, photos: { ...x.photos, scale: p } }))} />
        <PhotoField label="Photo: bar" folder="pours" required paths={f.photos.bar} error={e.bar} onChange={p => setF(x => ({ ...x, photos: { ...x.photos, bar: p } }))} />
        <SignaturePad label="Poured by" name={f.poured_by} value={f.signatures.person} error={e.sig_person} onChange={v => setF(x => ({ ...x, signatures: { ...x.signatures, person: v || undefined } }))} />
        <SignaturePad label="Witness" name={f.witness} value={f.signatures.witness} error={e.sig_witness} onChange={v => setF(x => ({ ...x, signatures: { ...x.signatures, witness: v || undefined } }))} />
      </div>
      <ErrorBox>{err}</ErrorBox>
      {Object.keys(e).length > 0 && <ErrorBox>Fix the fields marked in red.</ErrorBox>}
      <div className="flex gap-2">
        <button onClick={() => save(false)} disabled={busy} className="btn-outline flex-1">Save draft</button>
        <button onClick={() => save(true)} disabled={busy} className="btn-primary flex-1">{busy ? 'Saving…' : 'Close pour'}</button>
      </div>
    </div>
  )
}

export function PourDetail() {
  const { id } = useParams(); const loc = useLocation()
  const { canWrite } = useGoldWriter()
  const { row: r } = useGoldRow('goldroom_pours', id)
  const [items, setItems] = useState([])
  useEffect(() => { goldSelect('gold_items').then(setItems).catch(() => {}) }, [])
  if (r === undefined) return <LoadingRecords />
  if (r === null) return <NotFound />
  const bar = items.find(i => i.kind === 'Bar' && i.pour_id === r.id)
  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom/pours" title={`Pour ${r.date_of_pour}`}>
        <StatusPill status={r.status} />
        {r.status === 'Draft' && canWrite && <Link to={`/goldroom/pours/${r.id}/edit`} className="btn-outline py-2 px-3 text-sm">Edit draft</Link>}
      </BackHeader>
      <SuccessBanner>{loc.state?.saved}</SuccessBanner>
      <div className="card">
        <Row label="Containers">{items.filter(i => r.container_ids.includes(i.id)).map(i => i.number).join(', ')}</Row>
        <Row label="Input weight">{g(r.input_weight_g)}</Row>
        <Row label="Bar weight" strong>{g(r.bar_weight_g)}</Row>
        <Row label="Loss">{g(r.loss_g)}</Row>
        <Row label="Loss reason">{r.loss_reason}</Row>
        <Row label="Bar / seal">{r.bar_number} / {r.bar_seal_no}</Row>
        <Row label="Purity">{r.purity_pct != null ? `${r.purity_pct}%` : '—'}</Row>
        <Row label="Poured by / witness">{r.poured_by} / {r.witness}</Row>
        <Row label="Created by">{r.created_by} · {new Date(r.created_at).toLocaleString()}</Row>
        <Row label="Closed by">{r.closed_by ? `${r.closed_by} · ${new Date(r.closed_at).toLocaleString()}` : '—'}</Row>
      </div>
      <div className="card space-y-3">
        <PhotoField label="Scale" paths={r.photos?.scale || []} disabled />
        <PhotoField label="Bar" paths={r.photos?.bar || []} disabled />
      </div>
      {bar && <Link to={`/goldroom/item/${bar.id}`} className="card flex items-center justify-between hover:shadow-md">
        <span className="font-semibold text-navy">Trace bar {bar.number}: <StatusPill status={bar.status} /></span><ChevronRight size={18} /></Link>}
    </div>
  )
}
