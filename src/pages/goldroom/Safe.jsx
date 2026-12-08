import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Vault, Truck, Scale, ShieldAlert, Download, KeyRound, CheckCircle2 } from 'lucide-react'
import { goldRpc, goldSave, g } from '../../lib/gold'
import { exportCsv } from '../../lib/exportCsv'
import { useStaff } from '../../hooks/useStaff'
import { Input, NumberInput, VoiceTextarea, Select } from '../../components/ui/FormField'
import { SignaturePad } from '../../components/ui/SignaturePad'
import { Modal } from '../../components/ui/Modal'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { useGoldRows, useGoldWriter, StatusPill, ErrorBox, PersonSelect } from './common'

const NEXT = { 'In safe': ['In transit'], 'In transit': ['With buyer', 'In safe'], 'With buyer': ['In safe'] }

// ─── Move a container or bar ─────────────────────────────────────────────────
function MoveDialog({ item, onClose, onDone }) {
  const staff = useStaff()
  const [f, setF] = useState({ to_status: NEXT[item.status]?.[0] || '', seal_no: '', weight: '', from: '', to: '', place: '', note: '',
    vehicle: '', driver: '', escort: '', destination: '', sig: {} })
  const [e, setE] = useState({}); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const set = k => v => setF(p => ({ ...p, [k]: v?.target ? v.target.value : v }))
  const transport = f.to_status === 'In transit'
  async function submit() {
    const x = {}
    if (!f.seal_no.trim()) x.seal_no = 'Read the seal number on the item.'
    else if (f.seal_no.trim() !== item.seal_no) x.seal_no = `Seal does not match the last record (${item.seal_no}). Do not move it: report a seal problem.`
    if (f.weight === '' || Number(f.weight) < 0) x.weight = 'Weight check is required and cannot be negative.'
    if (!f.from) x.from = 'Required.'
    if (!f.to) x.to = 'Required.'
    if (f.from && f.from === f.to) x.to = 'From and to cannot be the same person.'
    if (transport) ['vehicle', 'driver', 'escort', 'destination'].forEach(k => { if (!f[k].trim()) x[k] = 'Required for transport.' })
    if (!f.sig.from) x.sig_from = 'Must sign.'
    if (!f.sig.to) x.sig_to = 'Must sign.'
    setE(x); if (Object.keys(x).length) return
    setBusy(true); setErr('')
    try {
      await goldRpc('gold_move', { p_item: item.id, p_to_status: f.to_status, p_seal_no: f.seal_no.trim(), p_weight_check: Number(f.weight),
        p_from_person: f.from, p_to_person: f.to, p_place: f.place || null,
        p_transport: transport ? { vehicle: f.vehicle, driver: f.driver, escort: f.escort, destination: f.destination } : {},
        p_signatures: f.sig, p_note: f.note || null })
      onDone(`${item.kind} ${item.number} moved to ${f.to_status}.`)
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Move ${item.kind.toLowerCase()} ${item.number}`}>
      <div className="space-y-3">
        <Select label="Move to" value={f.to_status} onChange={set('to_status')} options={NEXT[item.status] || []} required />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Seal number on the item" value={f.seal_no} onChange={set('seal_no')} required error={e.seal_no} />
          <NumberInput label="Weight check" suffix="g" value={f.weight} onChange={set('weight')} min="0" step="0.001" required error={e.weight} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <PersonSelect label="From person" value={f.from} onChange={set('from')} staff={staff} error={e.from} />
          <PersonSelect label="To person" value={f.to} onChange={set('to')} staff={staff} error={e.to} exclude={f.from} />
        </div>
        <Input label="Place" value={f.place} onChange={set('place')} />
        {transport && <div className="grid grid-cols-2 gap-3">
          <Input label="Vehicle" value={f.vehicle} onChange={set('vehicle')} required error={e.vehicle} />
          <Input label="Driver" value={f.driver} onChange={set('driver')} required error={e.driver} />
          <Input label="Escort" value={f.escort} onChange={set('escort')} required error={e.escort} />
          <Input label="Destination" value={f.destination} onChange={set('destination')} required error={e.destination} />
        </div>}
        <VoiceTextarea label="Note" value={f.note} onChange={set('note')} rows={2} />
        <SignaturePad label="From" name={f.from} value={f.sig.from} error={e.sig_from} onChange={v => setF(p => ({ ...p, sig: { ...p.sig, from: v || undefined } }))} />
        <SignaturePad label="To" name={f.to} value={f.sig.to} error={e.sig_to} onChange={v => setF(p => ({ ...p, sig: { ...p.sig, to: v || undefined } }))} />
        <ErrorBox>{err}</ErrorBox>
        <button onClick={submit} disabled={busy} className="btn-primary w-full">{busy ? 'Saving…' : 'Record movement'}</button>
      </div>
    </Modal>
  )
}

function CheckDialog({ item, onClose, onDone }) {
  const [w, setW] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState('')
  const diff = w === '' ? null : Number(w) - Number(item.weight_g)
  async function submit() {
    if (w === '' || Number(w) < 0) { setErr('Counted weight is required and cannot be negative.'); return }
    if (diff !== 0 && !reason.trim()) { setErr(`Counted weight differs by ${diff.toFixed(3)} g: a reason is required.`); return }
    try { await goldRpc('gold_check_item', { p_item: item.id, p_counted: Number(w), p_reason: reason || null })
      onDone(diff === 0 ? 'Check recorded. Weight matches.' : 'Check recorded. The difference waits for Manager approval.') } catch (ex) { setErr(ex.message) }
  }
  return (
    <Modal open onClose={onClose} title={`Check ${item.kind.toLowerCase()} ${item.number}`}>
      <div className="space-y-3">
        <p className="text-sm">Safe list weight: <strong>{g(item.weight_g)}</strong></p>
        <NumberInput label="Counted weight" suffix="g" value={w} onChange={e => setW(e.target.value)} min="0" step="0.001" required />
        {diff !== null && diff !== 0 && <>
          <p className="text-sm font-semibold text-amber-800">Difference {diff > 0 ? '+' : ''}{diff.toFixed(3)} g: an adjustment entry is made and the Manager must approve it.</p>
          <VoiceTextarea label="Reason" required value={reason} onChange={e => setReason(e.target.value)} rows={2} />
        </>}
        <ErrorBox>{err}</ErrorBox>
        <button onClick={submit} className="btn-primary w-full">Record check</button>
      </div>
    </Modal>
  )
}

function SealDialog({ item, manager, onClose, onDone }) {
  const [found, setFound] = useState(''); const [desc, setDesc] = useState(''); const [newSeal, setNewSeal] = useState(''); const [w, setW] = useState(''); const [err, setErr] = useState('')
  async function report() {
    if (!desc.trim()) { setErr('Describe what was found.'); return }
    try { await goldRpc('gold_report_seal_problem', { p_item: item.id, p_found_seal: found, p_description: desc }); onDone('Seal problem reported. An incident was opened and the item is on hold.') }
    catch (ex) { setErr(ex.message) }
  }
  async function clear() {
    if (!newSeal.trim() || !desc.trim()) { setErr('New seal number and a decision note are required.'); return }
    try { await goldRpc('gold_clear_seal_hold', { p_item: item.id, p_new_seal: newSeal, p_weight: w === '' ? null : Number(w), p_note: desc }); onDone('Hold cleared and item re-sealed.') }
    catch (ex) { setErr(ex.message) }
  }
  return (
    <Modal open onClose={onClose} title={item.seal_hold ? `Clear seal hold: ${item.number}` : `Report seal problem: ${item.number}`}>
      <div className="space-y-3">
        <p className="text-sm">Recorded seal: <strong>{item.seal_no}</strong></p>
        {item.seal_hold ? (manager ? <>
          <Input label="New seal number" value={newSeal} onChange={e => setNewSeal(e.target.value)} required />
          <NumberInput label="Weight after re-check" suffix="g" value={w} onChange={e => setW(e.target.value)} min="0" step="0.001" />
          <VoiceTextarea label="Manager decision" required value={desc} onChange={e => setDesc(e.target.value)} rows={2} />
          <ErrorBox>{err}</ErrorBox><button onClick={clear} className="btn-primary w-full">Approve next step</button></>
          : <p className="text-sm text-amber-800">On hold. Only the Manager can approve the next step.</p>) : <>
          <Input label="Seal number found (blank if missing)" value={found} onChange={e => setFound(e.target.value)} />
          <VoiceTextarea label="What was found" required value={desc} onChange={e => setDesc(e.target.value)} rows={2} />
          <ErrorBox>{err}</ErrorBox><button onClick={report} className="btn-danger w-full">Report and put on hold</button></>}
      </div>
    </Modal>
  )
}

function OpeningDialog({ onClose, onDone }) {
  const staff = useStaff()
  const [f, setF] = useState({ person_1: '', person_2: '', reason: '' }); const [err, setErr] = useState('')
  async function submit() {
    if (!f.person_1 || !f.person_2 || !f.reason.trim()) { setErr('Two people and a reason are required.'); return }
    if (f.person_1 === f.person_2) { setErr('Two different people must be present.'); return }
    try { await goldSave('gold_safe_openings', f); onDone('Safe opening logged.') } catch (ex) { setErr(ex.message) }
  }
  return (
    <Modal open onClose={onClose} title="Log safe opening">
      <div className="space-y-3">
        <PersonSelect label="Person 1" value={f.person_1} onChange={v => setF(p => ({ ...p, person_1: v }))} staff={staff} />
        <PersonSelect label="Person 2" value={f.person_2} onChange={v => setF(p => ({ ...p, person_2: v }))} staff={staff} exclude={f.person_1} />
        <VoiceTextarea label="Reason" required value={f.reason} onChange={e => setF(p => ({ ...p, reason: e.target.value }))} rows={2} />
        <ErrorBox>{err}</ErrorBox>
        <button onClick={submit} className="btn-primary w-full">Log opening</button>
      </div>
    </Modal>
  )
}

export function SafeRegister() {
  const { canWrite, isManager } = useGoldWriter()
  const items = useGoldRows('gold_items', { order: 'created_at' })
  const adjustments = useGoldRows('gold_adjustments', { order: 'created_at' })
  const openings = useGoldRows('gold_safe_openings', { order: 'opened_at' })
  const custody = useGoldRows('goldroom_custody', { order: 'moved_at' })
  const [dlg, setDlg] = useState(null); const [ok, setOk] = useState(''); const [err, setErr] = useState('')
  const reloadAll = () => { items.reload(); adjustments.reload(); openings.reload(); custody.reload() }
  const done = msg => { setDlg(null); setOk(msg); reloadAll() }

  const inSafe = (items.rows || []).filter(i => i.status === 'In safe')
  const away = (items.rows || []).filter(i => ['In transit', 'With buyer'].includes(i.status))
  const total = inSafe.reduce((s, i) => s + Number(i.weight_g), 0)
  const pending = (adjustments.rows || []).filter(a => a.status === 'Pending')
  const openTransport = (custody.rows || []).filter(c => c.to_status === 'In transit' && !c.arrival_confirmed_at)
  const itemName = id => { const i = (items.rows || []).find(x => x.id === id); return i ? `${i.kind} ${i.number}` : '—' }

  async function decide(a, approve) {
    setErr('')
    try { await goldRpc('gold_decide_adjustment', { p_id: a.id, p_approve: approve }); done(approve ? 'Adjustment approved.' : 'Adjustment rejected.') } catch (ex) { setErr(ex.message) }
  }
  async function confirmArrival(c) {
    setErr('')
    try { await goldRpc('gold_confirm_arrival', { p_custody: c.id }); done('Arrival confirmed.') } catch (ex) { setErr(ex.message) }
  }
  function doExport() {
    exportCsv('safe-contents', [
      { key: 'kind', label: 'Type' }, { key: 'number', label: 'Number' }, { key: 'seal_no', label: 'Seal' },
      { key: 'weight_g', label: 'Weight (g)' }, { key: 'in_safe_since', label: 'In safe since' },
      { key: 'last_checked_by', label: 'Last checked by' }, { key: 'last_checked_at', label: 'Last checked at' },
    ], inSafe)
  }

  const ItemRow = ({ i }) => (
    <li className="card space-y-2">
      <div className="flex items-center gap-2">
        <Link to={`/goldroom/item/${i.id}`} className="flex-1 font-semibold text-navy underline-offset-2 hover:underline">{i.kind} {i.number}</Link>
        {i.seal_hold && <span className="text-xs font-semibold text-red-700 bg-red-50 px-2 py-0.5 rounded-full">Seal hold</span>}
        <StatusPill status={i.status} />
      </div>
      <p className="text-sm text-gray-600">Seal {i.seal_no} · <strong className="text-navy">{g(i.weight_g)}</strong> · {i.status === 'In safe'
        ? `in safe since ${i.in_safe_since ? new Date(i.in_safe_since).toLocaleDateString() : '—'} · last checked ${i.last_checked_by ? `by ${i.last_checked_by}` : 'never'}`
        : `with ${i.holder || '—'}`}</p>
      {canWrite && <div className="flex flex-wrap gap-2">
        {!i.seal_hold && NEXT[i.status] && <button onClick={() => setDlg({ t: 'move', i })} className="btn-outline py-1.5 px-3 text-sm gap-1"><Truck size={14} /> Move</button>}
        {i.status === 'In safe' && !i.seal_hold && <button onClick={() => setDlg({ t: 'check', i })} className="btn-outline py-1.5 px-3 text-sm gap-1"><Scale size={14} /> Check weight</button>}
        <button onClick={() => setDlg({ t: 'seal', i })} className="btn-outline py-1.5 px-3 text-sm gap-1 text-red-700"><ShieldAlert size={14} /> {i.seal_hold ? 'Seal hold' : 'Seal problem'}</button>
      </div>}
    </li>
  )

  if (items.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      <ErrorBox>{err}</ErrorBox>
      {items.err && <LoadError message={items.err} onRetry={reloadAll} />}
      <div className="card flex items-center gap-3">
        <Vault size={28} className="text-teal" />
        <div className="flex-1"><p className="text-xs text-gray-600">Safe total (calculated)</p><p className="text-2xl font-bold text-navy">{g(total)}</p>
          <p className="text-xs text-gray-600">{inSafe.length} item{inSafe.length === 1 ? '' : 's'} in the safe</p></div>
        <div className="flex flex-col gap-2">
          {canWrite && <button onClick={() => setDlg({ t: 'open' })} className="btn-outline py-2 px-3 text-sm gap-1"><KeyRound size={14} /> Log opening</button>}
          <button onClick={doExport} disabled={!inSafe.length} className="btn-outline py-2 px-3 text-sm gap-1"><Download size={14} /> Export</button>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="card border-amber-200 space-y-2">
          <p className="font-bold text-amber-900">Adjustments waiting for Manager approval</p>
          {pending.map(a => (
            <div key={a.id} className="border-t pt-2 text-sm">
              <p><strong>{itemName(a.item_id)}</strong>: list {g(a.expected_g)}, counted {g(a.counted_g)} ({a.difference_g > 0 ? '+' : ''}{Number(a.difference_g).toFixed(3)} g)</p>
              <p className="text-gray-600">{a.reason} · raised by {a.raised_by}</p>
              {isManager && <div className="flex gap-2 mt-1">
                <button onClick={() => decide(a, true)} className="btn-primary py-1.5 px-3 text-sm">Approve</button>
                <button onClick={() => decide(a, false)} className="btn-outline py-1.5 px-3 text-sm">Reject</button></div>}
            </div>
          ))}
        </div>
      )}

      {openTransport.length > 0 && (
        <div className="card space-y-2">
          <p className="font-bold text-navy">Transport waiting for arrival confirmation</p>
          {openTransport.map(c => (
            <div key={c.id} className="flex items-center gap-2 text-sm border-t pt-2">
              <p className="flex-1">{itemName(c.item_id)} to {c.destination} · {c.vehicle}, driver {c.driver}, escort {c.escort} · left {new Date(c.departure_at).toLocaleString()}</p>
              <button onClick={() => confirmArrival(c)} className="btn-outline py-1.5 px-3 text-sm gap-1"><CheckCircle2 size={14} /> Arrived</button>
            </div>
          ))}
        </div>
      )}

      <h3 className="font-bold text-navy">In the safe now</h3>
      {inSafe.length === 0 ? <EmptyState icon={Vault} title="The safe is empty" description="Closing a clean-up or a pour puts the item here." />
        : <ul className="space-y-2">{inSafe.map(i => <ItemRow key={i.id} i={i} />)}</ul>}

      {away.length > 0 && <>
        <h3 className="font-bold text-navy">Out of the safe</h3>
        <ul className="space-y-2">{away.map(i => <ItemRow key={i.id} i={i} />)}</ul>
      </>}

      <h3 className="font-bold text-navy">Safe openings</h3>
      {(openings.rows || []).length === 0 ? <p className="text-sm text-gray-600">No openings logged yet.</p> : (
        <ul className="card divide-y">{openings.rows.slice(0, 20).map(o => (
          <li key={o.id} className="py-2 text-sm"><strong>{new Date(o.opened_at).toLocaleString()}</strong> · {o.person_1} and {o.person_2} · {o.reason}</li>))}</ul>
      )}

      {dlg?.t === 'move' && <MoveDialog item={dlg.i} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.t === 'check' && <CheckDialog item={dlg.i} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.t === 'seal' && <SealDialog item={dlg.i} manager={isManager} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.t === 'open' && <OpeningDialog onClose={() => setDlg(null)} onDone={done} />}
    </div>
  )
}
