import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Plus, Download, HandCoins, ChevronRight, Lock } from 'lucide-react'
import { goldSave, goldRpc, goldSelect, g, money } from '../../lib/gold'
import { exportCsv } from '../../lib/exportCsv'
import { today } from '../../lib/validate'
import { Input, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { useGoldRows, useGoldRow, useGoldWriter, useDateFilter, Filters, BackHeader, Row, StatusPill, ErrorBox } from './common'
import { showDate } from '../../lib/dates'

export function SaleList() {
  const { canWrite } = useGoldWriter()
  const { rows, err, reload } = useGoldRows('gold_sales', { order: 'sale_date' })
  const df = useDateFilter(365)
  const [status, setStatus] = useState(''); const [owner, setOwner] = useState(''); const [q, setQ] = useState('')
  const owners = useMemo(() => [...new Set((rows || []).map(r => r.created_by).filter(Boolean))].sort(), [rows])
  const n = q.trim().toLowerCase()
  const shown = (rows || []).filter(r => r.sale_date >= df.from && r.sale_date <= df.to)
    .filter(r => !status || r.status === status || (status === 'Unpaid' && r.status === 'Closed' && r.payment_received == null))
    .filter(r => !owner || r.created_by === owner)
    .filter(r => !n || [r.buyer, r.assay_ref, r.finance_ref].some(v => String(v || '').toLowerCase().includes(n)))
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {canWrite && <Link to="/goldroom/sales/new" className="btn-primary flex-1 gap-2"><Plus size={18} /> New sale</Link>}
        <button disabled={!shown.length} className="btn-outline gap-1.5 px-3" onClick={() => exportCsv(`gold-sales-${df.from}-to-${df.to}`, [
          { key: 'sale_date', label: 'Date' }, { key: 'buyer', label: 'Buyer' }, { key: 'weight_sold_g', label: 'Weight sold (g)' },
          { key: 'purity_pct', label: 'Purity %' }, { key: 'price_per_g', label: 'Price per g' }, { key: 'fees', label: 'Fees' },
          { key: 'total_amount', label: 'Total' }, { key: 'payment_received', label: 'Paid' }, { key: 'payment_date', label: 'Payment date' },
          { key: 'finance_ref', label: 'Finance ref' }, { key: 'status', label: 'Status' }], shown)}><Download size={16} /> Export</button>
      </div>
      <Filters df={df} status={status} setStatus={setStatus} statuses={['Draft', 'Closed', 'Unpaid']} owner={owner} setOwner={setOwner} owners={owners} q={q} setQ={setQ} placeholder="Buyer, reference…" />
      {err && <LoadError message={err} onRetry={reload} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={HandCoins} title={rows.length ? 'No sales match these filters' : 'No gold sales yet'}
          description={rows.length ? 'Change the dates or clear the filters.' : 'A sale takes containers or bars out of the safe register. Each item can be sold once.'} />
      ) : (
        <ul className="space-y-2">{shown.map(r => (
          <li key={r.id}><Link to={`/goldroom/sales/${r.id}`} className="card flex items-center gap-3 hover:shadow-md">
            <div className="flex-1"><p className="font-semibold text-navy">{showDate(r.sale_date)} · {r.buyer || 'No buyer yet'}</p>
              <p className="text-sm text-gray-600">{g(r.weight_sold_g)} · total {money(r.total_amount)} · {r.payment_received != null ? `paid ${money(r.payment_received)}` : 'not paid'}</p></div>
            <StatusPill status={r.status} /><ChevronRight size={18} className="text-gray-500" />
          </Link></li>))}</ul>
      )}
    </div>
  )
}

const EMPTY = { sale_date: today(), buyer: '', item_ids: [], purity_pct: '', assay_ref: '', price_per_g: '', fees: '0' }

export function SaleForm() {
  const { id } = useParams(); const nav = useNavigate()
  const { canWrite } = useGoldWriter()
  const { row } = useGoldRow('gold_sales', id)
  const { rows: items } = useGoldRows('gold_items', { order: 'created_at' })
  const [f, setF] = useState(id ? null : EMPTY)
  const [e, setE] = useState({}); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { if (id && row) setF({ ...EMPTY, ...row, purity_pct: row.purity_pct ?? '', price_per_g: row.price_per_g ?? '', fees: row.fees ?? '0' }) }, [id, row])
  if (id && row === undefined) return <LoadingRecords />
  if (id && row === null) return <NotFound />
  if (!f || items === null) return <LoadingRecords />
  if (!canWrite) return <ErrorBox>Only Goldroom records a sale.</ErrorBox>
  if (f.status === 'Closed') return <div className="card flex gap-2 items-center"><Lock size={18} /> This sale is closed and cannot be edited.</div>
  const set = k => v => setF(p => ({ ...p, [k]: v?.target ? v.target.value : v }))
  const available = items.filter(i => ['In safe', 'With buyer'].includes(i.status) && !i.seal_hold)
  const weight = items.filter(i => f.item_ids.includes(i.id)).reduce((s, i) => s + Number(i.weight_g), 0)
  const total = weight * (Number(f.price_per_g) || 0) - (Number(f.fees) || 0)
  const toggle = iid => setF(p => ({ ...p, item_ids: p.item_ids.includes(iid) ? p.item_ids.filter(x => x !== iid) : [...p.item_ids, iid] }))

  async function save(closing) {
    const x = {}
    if (f.sale_date > today()) x.sale_date = 'Date cannot be in the future.'
    if (f.price_per_g !== '' && Number(f.price_per_g) < 0) x.price_per_g = 'Price cannot be negative.'
    if (f.fees !== '' && Number(f.fees) < 0) x.fees = 'Fees cannot be negative.'
    if (f.purity_pct !== '' && (Number(f.purity_pct) < 0 || Number(f.purity_pct) > 100)) x.purity_pct = 'Purity must be between 0 and 100.'
    const gone = items.filter(i => f.item_ids.includes(i.id) && !available.includes(i))
    if (gone.length) x.items = `${gone.map(i => i.number).join(', ')} is no longer available (already sold or moved).`
    if (closing) {
      if (!f.item_ids.length) x.items = 'Pick the containers or bars sold.'
      if (!f.buyer.trim()) x.buyer = 'Buyer is required.'
      if (!(Number(f.price_per_g) > 0)) x.price_per_g = x.price_per_g || 'Price per gram is required.'
    }
    setE(x); setErr(''); if (Object.keys(x).length) return
    setBusy(true)
    try {
      const saved = await goldSave('gold_sales', { ...(id ? { id } : {}), sale_date: f.sale_date, buyer: f.buyer.trim() || null, item_ids: f.item_ids,
        purity_pct: f.purity_pct === '' ? null : Number(f.purity_pct), assay_ref: f.assay_ref || null,
        price_per_g: f.price_per_g === '' ? null : Number(f.price_per_g), fees: Number(f.fees) || 0, status: closing ? 'Closed' : 'Draft' })
      nav(closing ? `/goldroom/sales/${saved.id}` : `/goldroom/sales/${saved.id}/edit`, { replace: true, state: { saved: closing ? 'Sale closed. The items left the safe register.' : 'Draft saved.' } })
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom/sales" title={id ? 'Edit sale (draft)' : 'New gold sale'} />
      <div className="card space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Input label="Sale date" type="date" value={f.sale_date} max={today()} onChange={set('sale_date')} required error={e.sale_date} />
          <Input label="Buyer" value={f.buyer} onChange={set('buyer')} required error={e.buyer} placeholder="e.g. Fidelity Gold Refinery" />
        </div>
        <div>
          <p className="text-sm font-semibold text-gray-800">Containers or bars sold<span className="text-red-600 ml-1">*</span></p>
          {available.length === 0 && !f.item_ids.length ? <p className="text-sm text-gray-600">Nothing in the safe or with a buyer.</p> : (
            <ul className="divide-y border rounded-xl mt-1">{[...available, ...items.filter(i => f.item_ids.includes(i.id) && !available.includes(i))].map(i => (
              <li key={i.id}><label className="flex items-center gap-3 p-3 cursor-pointer">
                <input type="checkbox" checked={f.item_ids.includes(i.id)} onChange={() => toggle(i.id)} className="w-5 h-5" />
                <span className="flex-1">{i.kind} {i.number} · {i.status}</span><strong>{g(i.weight_g)}</strong></label></li>))}</ul>)}
          {e.items && <p role="alert" className="text-sm font-medium text-red-700">{e.items}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label="Purity or assay" suffix="%" value={f.purity_pct} onChange={set('purity_pct')} min="0" max="100" step="0.01" error={e.purity_pct} />
          <Input label="Assay reference" value={f.assay_ref} onChange={set('assay_ref')} />
          <NumberInput label="Price per gram" prefix="$" value={f.price_per_g} onChange={set('price_per_g')} min="0" step="0.01" required error={e.price_per_g} />
          <NumberInput label="Fees" prefix="$" value={f.fees} onChange={set('fees')} min="0" step="0.01" error={e.fees} />
        </div>
        <div className="rounded-xl bg-navy/5 p-3 grid grid-cols-2 gap-2 text-center" aria-live="polite">
          <div><p className="text-xs text-gray-600">Weight sold</p><p className="font-bold text-navy">{g(weight)}</p></div>
          <div><p className="text-xs text-gray-600">Total (calculated)</p><p className="font-bold text-navy">{money(total)}</p></div>
        </div>
      </div>
      <ErrorBox>{err}</ErrorBox>
      {Object.keys(e).length > 0 && <ErrorBox>Fix the fields marked in red.</ErrorBox>}
      <div className="flex gap-2">
        <button onClick={() => save(false)} disabled={busy} className="btn-outline flex-1">Save draft</button>
        <button onClick={() => save(true)} disabled={busy} className="btn-primary flex-1">{busy ? 'Saving…' : 'Close sale'}</button>
      </div>
    </div>
  )
}

export function SaleDetail() {
  const { id } = useParams(); const loc = useLocation()
  const { canWrite, isManager, isFinance } = useGoldWriter()
  const { row: r, reload } = useGoldRow('gold_sales', id)
  const [items, setItems] = useState([])
  const [p, setP] = useState({ amount: '', date: today(), ref: '' }); const [err, setErr] = useState(''); const [ok, setOk] = useState(loc.state?.saved || '')
  useEffect(() => { goldSelect('gold_items').then(setItems).catch(() => {}) }, [])
  if (r === undefined) return <LoadingRecords />
  if (r === null) return <NotFound />
  async function pay() {
    if (p.amount === '' || Number(p.amount) < 0) { setErr('Payment cannot be empty or negative.'); return }
    if (p.date > today()) { setErr('Payment date cannot be in the future.'); return }
    try { await goldRpc('gold_record_payment', { p_sale: r.id, p_amount: Number(p.amount), p_date: p.date, p_finance_ref: p.ref }); setOk('Payment recorded.'); setErr(''); reload() }
    catch (ex) { setErr(ex.message) }
  }
  return (
    <div className="space-y-4">
      <BackHeader to="/goldroom/sales" title={`Sale ${showDate(r.sale_date)}`}>
        <StatusPill status={r.status} />
        {r.status === 'Draft' && canWrite && <Link to={`/goldroom/sales/${r.id}/edit`} className="btn-outline py-2 px-3 text-sm">Edit draft</Link>}
      </BackHeader>
      <SuccessBanner>{ok}</SuccessBanner>
      <div className="card">
        <Row label="Buyer">{r.buyer}</Row>
        <Row label="Items">{items.filter(i => r.item_ids.includes(i.id)).map(i => (
          <Link key={i.id} to={`/goldroom/item/${i.id}`} className="underline mr-2">{i.kind} {i.number}</Link>))}</Row>
        <Row label="Weight sold" strong>{g(r.weight_sold_g)}</Row>
        <Row label="Purity / assay">{r.purity_pct != null ? `${r.purity_pct}%` : '—'} {r.assay_ref && `· ${r.assay_ref}`}</Row>
        <Row label="Price per gram">{money(r.price_per_g)}</Row>
        <Row label="Fees">{money(r.fees)}</Row>
        <Row label="Total (calculated)" strong>{money(r.total_amount)}</Row>
        <Row label="Payment received">{r.payment_received != null ? `${money(r.payment_received)} on ${showDate(r.payment_date)}` : 'Not yet'}</Row>
        <Row label="Finance record">{r.finance_ref}</Row>
        <Row label="Created by">{r.created_by} · {new Date(r.created_at).toLocaleString()}</Row>
        <Row label="Closed by">{r.closed_by ? `${r.closed_by} · ${new Date(r.closed_at).toLocaleString()}` : '—'}</Row>
      </div>
      {r.status === 'Closed' && (isFinance || isManager) && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Record payment (Finance)</h3>
          <div className="grid grid-cols-3 gap-3">
            <NumberInput label="Amount" prefix="$" value={p.amount} onChange={e => setP(x => ({ ...x, amount: e.target.value }))} min="0" step="0.01" required />
            <Input label="Payment date" type="date" max={today()} value={p.date} onChange={e => setP(x => ({ ...x, date: e.target.value }))} required />
            <Input label="Finance income ref" value={p.ref} onChange={e => setP(x => ({ ...x, ref: e.target.value }))} />
          </div>
          <ErrorBox>{err}</ErrorBox>
          <button onClick={pay} className="btn-primary">Save payment</button>
        </div>
      )}
    </div>
  )
}
