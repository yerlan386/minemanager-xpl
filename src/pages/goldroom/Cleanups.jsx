import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { differenceInDays, parseISO } from 'date-fns'
import { Plus, Download, FlaskConical, ChevronRight, AlertTriangle, Lock } from 'lucide-react'
import { goldSave, goldRpc, goldSelect, g, pct, MAT_CONDITIONS, CLEAN_METHODS } from '../../lib/gold'
import { exportCsv } from '../../lib/exportCsv'
import { today } from '../../lib/validate'
import { useStaff } from '../../hooks/useStaff'
import { Input, Select, NumberInput, VoiceTextarea } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { SignaturePad } from '../../components/ui/SignaturePad'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { useGoldRows, useGoldRow, useGoldWriter, useDateFilter, Filters, BackHeader, Row, StatusPill, ErrorBox, PersonSelect } from './common'
import { showDate } from '../../lib/dates'

const VARIANCE_LIMIT = 25

// ─── Clean-up due banner ─────────────────────────────────────────────────────
export function CleanupDue() {
  const [s, setS] = useState(null)
  useEffect(() => { goldRpc('gold_cleanup_status', {}).then(r => setS(r?.[0] || null)).catch(() => setS(null)) }, [])
  if (!s) return null
  return (
    <div className="card grid grid-cols-3 gap-2 text-center">
      <div><p className="text-xs text-gray-600">Last clean-up</p><p className="font-bold text-navy">{s.last_cleanup || 'None yet'}</p></div>
      <div><p className="text-xs text-gray-600">Plant hours since</p><p className="font-bold text-navy">{Number(s.plant_hours).toFixed(1)} h</p></div>
      <div><p className="text-xs text-gray-600">Volume washed since</p><p className="font-bold text-navy">{Number(s.volume_washed_m3).toFixed(1)} m³</p></div>
    </div>
  )
}

// ─── List ────────────────────────────────────────────────────────────────────
export function CleanupList() {
  const { canWrite } = useGoldWriter()
  const { rows, err, reload } = useGoldRows('goldroom_cleanups', { order: 'date' })
  const { rows: blocks } = useGoldRows('mine_blocks', { order: 'name', ascending: true })
  const df = useDateFilter()
  const [status, setStatus] = useState(''); const [owner, setOwner] = useState(''); const [q, setQ] = useState('')
  const blockName = id => (blocks || []).find(b => b.id === id)?.name || '—'
  const owners = useMemo(() => [...new Set((rows || []).map(r => r.created_by).filter(Boolean))].sort(), [rows])
  const n = q.trim().toLowerCase()
  const shown = (rows || [])
    .filter(r => r.date >= df.from && r.date <= df.to)
    .filter(r => !status || r.status === status || (status === 'Needs review' && r.review_needed && !r.reviewed_at))
    .filter(r => !owner || r.created_by === owner)
    .filter(r => !n || [r.container_no, r.seal_no, r.goldroom_person, r.witness, blockName(r.block_id)].some(v => String(v || '').toLowerCase().includes(n)))

  function doExport() {
    exportCsv(`gold-cleanups-${df.from}-to-${df.to}`, [
      { key: 'date', label: 'Date' }, { key: 'block', label: 'Block', value: r => blockName(r.block_id) },
      { key: 'volume_washed_m3', label: 'Volume washed (m3)' }, { key: 'cleaned_gold_g', label: 'Cleaned gold (g)' },
      { key: 'recovered_grade_g_m3', label: 'Recovered grade (g/m3)' }, { key: 'expected_grade_g_m3', label: 'Expected grade (g/m3)' },
      { key: 'variance_pct', label: 'Variance %' }, { key: 'container_no', label: 'Container' }, { key: 'seal_no', label: 'Seal' },
      { key: 'goldroom_person', label: 'Goldroom person' }, { key: 'witness', label: 'Witness' }, { key: 'status', label: 'Status' },
    ], shown)
  }

  return (
    <div className="space-y-4">
      <CleanupDue />
      <div className="flex gap-2">
        {canWrite && <Link to="/goldroom/cleanups/new" className="btn-primary flex-1 gap-2"><Plus size={18} /> New clean-up</Link>}
        <button onClick={doExport} disabled={!shown.length} className="btn-outline gap-1.5 px-3"><Download size={16} /> Export</button>
      </div>
      <Filters df={df} status={status} setStatus={setStatus} statuses={['Draft', 'Closed', 'Needs review']}
        owner={owner} setOwner={setOwner} owners={owners} q={q} setQ={setQ} placeholder="Container, seal, person…" />
      {err && <LoadError message={err} onRetry={reload} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={FlaskConical} title={rows.length ? 'No clean-ups match these filters' : 'No clean-ups yet'}
          description={rows.length ? 'Change the dates or clear the filters.' : 'Each clean-up records the weights, seal and photos, then puts the container in the safe.'} />
      ) : (
        <ul className="space-y-2">
          {shown.map(r => (
            <li key={r.id}><Link to={`/goldroom/cleanups/${r.id}`} className="card flex items-center gap-3 hover:shadow-md">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-navy">{showDate(r.date)} · {blockName(r.block_id)} {r.container_no && `· ${r.container_no}`}</p>
                <p className="text-sm text-gray-600">{g(r.cleaned_gold_g)} · grade {r.recovered_grade_g_m3 ?? '—'} g/m³ · variance {pct(r.variance_pct)}</p>
              </div>
              {r.review_needed && !r.reviewed_at && <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Needs review</span>}
              <StatusPill status={r.status} /><ChevronRight size={18} className="text-gray-500" />
            </Link></li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ─── Form ────────────────────────────────────────────────────────────────────
const EMPTY = {
  date: today(), block_id: '', goldroom_person: '', witness: '', mat_condition: '', method: '', comment: '',
  wet_concentrate_g: '', dried_concentrate_g: '', cleaned_gold_g: '', scale_id: '', container_no: '', seal_no: '',
  photos: { mats: [], concentrate: [], scale: [] }, signatures: {}, variance_comment: '',
}
const num = v => (v === '' || v === null || v === undefined ? null : Number(v))

export function validateCleanup(f, { closing, variance, usedSeals = [], usedContainers = [] }) {
  const e = {}
  const nonNeg = k => { if (f[k] !== '' && f[k] !== null && Number(f[k]) < 0) e[k] = 'Weight cannot be negative.' }
  ;['wet_concentrate_g', 'dried_concentrate_g', 'cleaned_gold_g'].forEach(nonNeg)
  if (f.date > today()) e.date = 'Date cannot be in the future.'
  if (f.goldroom_person && f.witness && f.goldroom_person === f.witness) e.witness = 'The witness must be a different person.'
  if (f.seal_no && usedSeals.includes(f.seal_no.trim().toLowerCase())) e.seal_no = 'This seal number has been used before. Use a new seal.'
  if (f.container_no && usedContainers.includes(f.container_no.trim().toLowerCase())) e.container_no = 'This container number is already used.'
  if (closing) {
    if (!f.block_id) e.block_id = 'Block is required.'
    if (!f.goldroom_person) e.goldroom_person = 'Goldroom person is required.'
    if (!f.witness) e.witness = e.witness || 'Witness is required.'
    ;['wet_concentrate_g', 'dried_concentrate_g', 'cleaned_gold_g'].forEach(k => { if (f[k] === '' || f[k] === null) e[k] = e[k] || 'Required to close.' })
    if (!f.scale_id) e.scale_id = 'Scale is required.'
    if (!f.container_no?.trim()) e.container_no = 'Container number is required.'
    if (!f.seal_no?.trim()) e.seal_no = e.seal_no || 'Seal number is required.'
    if (!f.photos.mats?.length) e.mats = 'Photo of the mats is required to close.'
    if (!f.photos.concentrate?.length) e.concentrate = 'Photo of the concentrate is required to close.'
    if (!f.photos.scale?.length) e.scale = 'Photo of the scale reading is required to close.'
    if (!f.signatures.person) e.sig_person = 'Goldroom person must sign.'
    if (!f.signatures.witness) e.sig_witness = 'Witness must sign.'
    if (variance !== null && Math.abs(variance) > VARIANCE_LIMIT && !f.variance_comment?.trim())
      e.variance_comment = `Variance is more than ${VARIANCE_LIMIT}%: explain it.`
  }
  return e
}

export function CleanupForm() {
  const { id } = useParams()
  const nav = useNavigate()
  const { canWrite } = useGoldWriter()
  const staff = useStaff()
  const { row, reload } = useGoldRow('goldroom_cleanups', id)
  const { rows: blocks } = useGoldRows('mine_blocks', { order: 'name', ascending: true })
  const { rows: grades } = useGoldRows('mine_block_grades', { order: 'updated_at' })
  const { rows: scales } = useGoldRows('gold_scales', { order: 'name', ascending: true })
  const { rows: all } = useGoldRows('goldroom_cleanups')
  const { rows: seals } = useGoldRows('gold_seals', { order: 'used_at' })
  const [f, setF] = useState(id ? null : EMPTY)
  const [errors, setErrors] = useState({})
  const [saveErr, setSaveErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [volume, setVolume] = useState(null)

  useEffect(() => {
    if (id && row) setF({ ...EMPTY, ...row, photos: { ...EMPTY.photos, ...(row.photos || {}) }, signatures: row.signatures || {},
      ...Object.fromEntries(['wet_concentrate_g', 'dried_concentrate_g', 'cleaned_gold_g'].map(k => [k, row[k] ?? ''])) })
  }, [id, row])

  // live volume since the last closed clean-up of this block
  const lastForBlock = useMemo(() => (all || []).filter(c => c.status === 'Closed' && c.block_id === f?.block_id && c.id !== id)
    .map(c => c.period_to || c.date).sort().pop() || null, [all, f?.block_id, id])
  useEffect(() => {
    if (!f?.block_id) { setVolume(null); return }
    goldRpc('gold_volume_washed', { p_block: f.block_id, p_from: lastForBlock, p_to: f.date }).then(v => setVolume(Number(v))).catch(() => setVolume(null))
  }, [f?.block_id, f?.date, lastForBlock])

  if (id && row === undefined) return <LoadingRecords />
  if (id && row === null) return <NotFound />
  if (!f) return <LoadingRecords />
  if (!canWrite) return <ErrorBox>Only Goldroom creates or edits a clean-up.</ErrorBox>
  if (f.status === 'Closed') return <div className="card flex gap-2 items-center"><Lock size={18} /> This clean-up is closed and cannot be edited.</div>

  const set = k => e => setF(p => ({ ...p, [k]: e?.target ? e.target.value : e }))
  const grade = (grades || []).find(x => x.block_id === f.block_id)?.expected_grade_g_m3 ?? null
  const cleaned = num(f.cleaned_gold_g)
  const recGrade = volume > 0 && cleaned !== null ? cleaned / volume : null
  const variance = grade > 0 && recGrade !== null ? ((recGrade - grade) / grade) * 100 : null
  const scale = (scales || []).find(s => s.id === f.scale_id)
  const calOverdue = scale && (!scale.last_calibrated || differenceInDays(new Date(), parseISO(scale.last_calibrated)) > 31)
  const usedSeals = (seals || []).map(s => s.seal_no.toLowerCase())
  const usedContainers = (all || []).filter(c => c.id !== id && c.container_no).map(c => c.container_no.toLowerCase())

  async function save(closing) {
    const e = validateCleanup(f, { closing, variance, usedSeals, usedContainers })
    setErrors(e); setSaveErr('')
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const rec = {
        ...(id ? { id } : {}), date: f.date, block_id: f.block_id || null, goldroom_person: f.goldroom_person || null, witness: f.witness || null,
        mat_condition: f.mat_condition || null, method: f.method || null, comment: f.comment || null,
        wet_concentrate_g: num(f.wet_concentrate_g), dried_concentrate_g: num(f.dried_concentrate_g), cleaned_gold_g: cleaned,
        scale_id: f.scale_id || null, container_no: f.container_no?.trim() || null, seal_no: f.seal_no?.trim() || null,
        photos: f.photos, signatures: f.signatures, variance_comment: f.variance_comment || null,
        status: closing ? 'Closed' : 'Draft',
      }
      const saved = await goldSave('goldroom_cleanups', rec)
      if (!closing && !id) { nav(`/goldroom/cleanups/${saved.id}/edit`, { replace: true }); return }
      if (closing) nav(`/goldroom/cleanups/${saved.id}`, { replace: true, state: { saved: 'Clean-up closed. The container is now in the safe register.' } })
      else { reload(); setSaveErr(''); setErrors({}); setF(p => ({ ...p, _saved: Date.now() })) }
    } catch (err) { setSaveErr(err.message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom" title={id ? 'Edit clean-up (draft)' : 'New clean-up'} />
      {f._saved && <SuccessBanner>Draft saved.</SuccessBanner>}
      <div className="card space-y-3">
        <h3 className="font-bold text-navy">1. Before starting</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Date" type="date" value={f.date} max={today()} onChange={set('date')} required error={errors.date} />
          <Select label="Block" value={f.block_id} onChange={set('block_id')} required error={errors.block_id} placeholder="Pick a block…"
            options={(blocks || []).filter(b => b.active).map(b => ({ value: b.id, label: b.name }))} />
        </div>
        {!(blocks || []).length && <p className="text-sm text-amber-800">No blocks yet. The Manager or Engineer adds them in Earthmoving → Blocks.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PersonSelect label="Goldroom person" value={f.goldroom_person} onChange={set('goldroom_person')} staff={staff} error={errors.goldroom_person} />
          <PersonSelect label="Witness" value={f.witness} onChange={set('witness')} staff={staff} error={errors.witness} exclude={f.goldroom_person} />
        </div>
      </div>

      <div className="card space-y-3">
        <h3 className="font-bold text-navy">2. Mats and concentrate</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select label="Mat condition" value={f.mat_condition} onChange={set('mat_condition')} options={MAT_CONDITIONS} placeholder="Pick…" />
          <Select label="Drying and cleaning method" value={f.method} onChange={set('method')} options={CLEAN_METHODS} placeholder="Pick…" />
        </div>
        <PhotoField label="Photo: mats before removal" folder="cleanups" required paths={f.photos.mats} error={errors.mats}
          onChange={p => setF(x => ({ ...x, photos: { ...x.photos, mats: p } }))} />
        <PhotoField label="Photo: concentrate" folder="cleanups" required paths={f.photos.concentrate} error={errors.concentrate}
          onChange={p => setF(x => ({ ...x, photos: { ...x.photos, concentrate: p } }))} />
      </div>

      <div className="card space-y-3">
        <h3 className="font-bold text-navy">3. Weigh</h3>
        <Select label="Scale" value={f.scale_id} onChange={set('scale_id')} required error={errors.scale_id} placeholder="Pick the scale…"
          options={(scales || []).filter(s => s.active).map(s => ({ value: s.id, label: s.name }))} />
        {calOverdue && <p className="text-sm font-semibold text-amber-800 flex gap-1 items-center"><AlertTriangle size={16} /> Monthly calibration check is overdue for this scale{scale.last_calibrated ? ` (last ${scale.last_calibrated})` : ''}.</p>}
        <div className="grid grid-cols-3 gap-3">
          <NumberInput label="Wet concentrate" suffix="g" value={f.wet_concentrate_g} onChange={set('wet_concentrate_g')} min="0" step="0.01" inputMode="decimal" error={errors.wet_concentrate_g} />
          <NumberInput label="Dried concentrate" suffix="g" value={f.dried_concentrate_g} onChange={set('dried_concentrate_g')} min="0" step="0.01" inputMode="decimal" error={errors.dried_concentrate_g} />
          <NumberInput label="Cleaned gold" suffix="g" value={f.cleaned_gold_g} onChange={set('cleaned_gold_g')} min="0" step="0.001" inputMode="decimal" error={errors.cleaned_gold_g} />
        </div>
        <PhotoField label="Photo: scale reading with container" folder="cleanups" required paths={f.photos.scale} error={errors.scale}
          onChange={p => setF(x => ({ ...x, photos: { ...x.photos, scale: p } }))} />
        <div className="rounded-xl bg-navy/5 p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center" aria-live="polite">
          <div><p className="text-xs text-gray-600">Washed since last</p><p className="font-bold text-navy">{volume === null ? '—' : `${volume.toFixed(1)} m³`}</p></div>
          <div><p className="text-xs text-gray-600">Expected grade</p><p className="font-bold text-navy">{grade === null ? 'Not set' : `${grade} g/m³`}</p></div>
          <div><p className="text-xs text-gray-600">Recovered grade</p><p className="font-bold text-navy">{recGrade === null ? '—' : `${recGrade.toFixed(4)} g/m³`}</p></div>
          <div><p className="text-xs text-gray-600">Variance</p>
            <p className={`font-bold ${variance !== null && Math.abs(variance) > VARIANCE_LIMIT ? 'text-red-700' : 'text-navy'}`}>{variance === null ? '—' : pct(variance)}</p></div>
        </div>
        {variance !== null && Math.abs(variance) > VARIANCE_LIMIT && (
          <>
            <p className="text-sm font-semibold text-red-800 flex gap-1 items-center"><AlertTriangle size={16} /> Red alert: variance beyond {VARIANCE_LIMIT}%. A comment is required and the Manager will review it.</p>
            <VoiceTextarea label="Variance comment" required value={f.variance_comment} onChange={set('variance_comment')} error={errors.variance_comment} />
          </>
        )}
      </div>

      <div className="card space-y-3">
        <h3 className="font-bold text-navy">4. Seal, sign and place in safe</h3>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Container number" value={f.container_no} onChange={set('container_no')} required error={errors.container_no} />
          <Input label="Seal number" value={f.seal_no} onChange={set('seal_no')} required error={errors.seal_no} />
        </div>
        <VoiceTextarea label="Comment" value={f.comment} onChange={set('comment')} />
        <SignaturePad label="Goldroom person" name={f.goldroom_person} value={f.signatures.person} error={errors.sig_person}
          onChange={v => setF(x => ({ ...x, signatures: { ...x.signatures, person: v || undefined } }))} />
        <SignaturePad label="Witness" name={f.witness} value={f.signatures.witness} error={errors.sig_witness}
          onChange={v => setF(x => ({ ...x, signatures: { ...x.signatures, witness: v || undefined } }))} />
      </div>

      <ErrorBox>{saveErr}</ErrorBox>
      {Object.keys(errors).length > 0 && <ErrorBox>Fix the fields marked in red.</ErrorBox>}
      <div className="flex gap-2 sticky bottom-20 sm:bottom-4">
        <button onClick={() => save(false)} disabled={busy} className="btn-outline flex-1">Save draft</button>
        <button onClick={() => save(true)} disabled={busy} className="btn-primary flex-1">{busy ? 'Saving…' : 'Close and place in safe'}</button>
      </div>
    </div>
  )
}

// ─── Detail ──────────────────────────────────────────────────────────────────
export function CleanupDetail() {
  const { id } = useParams()
  const { canWrite, isManager } = useGoldWriter()
  const { row: r, reload } = useGoldRow('goldroom_cleanups', id)
  const { rows: blocks } = useGoldRows('mine_blocks', { order: 'name', ascending: true })
  const { rows: scales } = useGoldRows('gold_scales', { order: 'name', ascending: true })
  const [item, setItem] = useState(null)
  const loc = useLocation()
  const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [ok, setOk] = useState(loc.state?.saved || '')
  useEffect(() => { if (r?.status === 'Closed') goldSelect('gold_items', { match: { cleanup_id: r.id } }).then(x => setItem(x[0] || null)) }, [r])
  if (r === undefined) return <LoadingRecords />
  if (r === null) return <NotFound />

  async function review() {
    setErr('')
    try { await goldRpc('gold_review_cleanup', { p_id: r.id, p_note: note }); setOk('Review saved.'); reload() } catch (e) { setErr(e.message) }
  }

  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom" title={`Clean-up ${showDate(r.date)}`}>
        <StatusPill status={r.status} />
        {r.status === 'Draft' && canWrite && <Link to={`/goldroom/cleanups/${r.id}/edit`} className="btn-outline py-2 px-3 text-sm">Edit draft</Link>}
      </BackHeader>
      <SuccessBanner>{ok}</SuccessBanner>
      <div className="card">
        <Row label="Block">{(blocks || []).find(b => b.id === r.block_id)?.name}</Row>
        <Row label="Washing period">{r.period_from ? `${r.period_from} to ${r.period_to}` : '—'}</Row>
        <Row label="Volume washed">{r.volume_washed_m3 != null ? `${r.volume_washed_m3} m³` : '—'}</Row>
        <Row label="Goldroom person / witness">{r.goldroom_person} / {r.witness}</Row>
        <Row label="Mat condition / method">{r.mat_condition || '—'} / {r.method || '—'}</Row>
        <Row label="Wet / dried concentrate">{g(r.wet_concentrate_g)} / {g(r.dried_concentrate_g)}</Row>
        <Row label="Cleaned gold" strong>{g(r.cleaned_gold_g)}</Row>
        <Row label="Scale">{(scales || []).find(s => s.id === r.scale_id)?.name}</Row>
        <Row label="Expected / recovered grade">{r.expected_grade_g_m3 ?? '—'} / {r.recovered_grade_g_m3 ?? '—'} g/m³</Row>
        <Row label="Expected gold">{g(r.expected_gold_g)}</Row>
        <Row label="Variance" strong>{pct(r.variance_pct)}</Row>
        <Row label="Container / seal">{r.container_no} / {r.seal_no}</Row>
        <Row label="Created by">{r.created_by} · {new Date(r.created_at).toLocaleString()}</Row>
        <Row label="Closed by">{r.closed_by ? `${r.closed_by} · ${new Date(r.closed_at).toLocaleString()}` : '—'}</Row>
      </div>
      {r.comment && <div className="card"><p className="text-xs font-bold text-gray-600 mb-1">Comment</p><p className="text-sm">{r.comment}</p></div>}
      {r.review_needed && (
        <div className="card border-red-200 space-y-2">
          <p className="font-semibold text-red-800 flex gap-1 items-center"><AlertTriangle size={16} /> Variance beyond {VARIANCE_LIMIT}%</p>
          <p className="text-sm"><strong>Goldroom comment:</strong> {r.variance_comment}</p>
          {r.reviewed_at ? <p className="text-sm"><strong>Manager review:</strong> {r.review_note} ({r.reviewed_by}, {new Date(r.reviewed_at).toLocaleString()})</p>
            : isManager && r.status === 'Closed' ? (
              <div className="space-y-2">
                <VoiceTextarea label="Manager review note" required value={note} onChange={e => setNote(e.target.value)} />
                <ErrorBox>{err}</ErrorBox>
                <button onClick={review} className="btn-primary">Save review</button>
              </div>) : <p className="text-sm text-amber-800">Waiting for Manager review.</p>}
        </div>
      )}
      <div className="card space-y-3">
        <PhotoField label="Mats" paths={r.photos?.mats || []} disabled />
        <PhotoField label="Concentrate" paths={r.photos?.concentrate || []} disabled />
        <PhotoField label="Scale reading" paths={r.photos?.scale || []} disabled />
        {['person', 'witness'].map(k => r.signatures?.[k] && (
          <div key={k}><p className="text-xs text-gray-600">Signed by {r.signatures[k].name} at {new Date(r.signatures[k].at).toLocaleString()}</p>
            <img src={r.signatures[k].image} alt={`Signature of ${r.signatures[k].name}`} className="h-16 border rounded-lg bg-white" /></div>
        ))}
      </div>
      {item && <Link to={`/goldroom/item/${item.id}`} className="card flex items-center justify-between hover:shadow-md">
        <span className="font-semibold text-navy">Trace container {item.number}: <StatusPill status={item.status} /></span><ChevronRight size={18} /></Link>}
      {isManager && <Link to={`/admin/audit?q=${r.id}`} className="text-sm text-navy underline">Full change history</Link>}
    </div>
  )
}
