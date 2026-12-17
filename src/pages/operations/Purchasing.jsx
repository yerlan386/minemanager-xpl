// Purchasing: Request -> Approval -> Order -> Delivery checked -> Invoice matched -> Paid.
// Approvals and every later step go through server functions (purchase_decide, purchase_step),
// which check the limits, no self-approval and the three-way match.
import { useMemo, useState } from 'react'
import { differenceInDays, parseISO } from 'date-fns'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, num, fmt } from '../fleet/common'
import { useMoneyRole, useSettings, approverFor, usd, moneyColor, URGENCY, CURRENCIES } from '../finance/common'
import { useAuth } from '../../context/AuthContext'
import { showDate } from '../../lib/dates'

const EMPTY = { item: '', qty: '', unit: 'each', est_price: '', reason: '', urgency: 'Routine', needed_by: '', category: 'other', equipment_id: '', block_id: '', is_setup: false }
const FILTERS = ['Open', 'Waiting approval', 'All']
const OPEN = ['Requested', 'Sent back', 'Approved', 'Ordered', 'Delivered', 'Invoiced']

export default function Purchasing() {
  const { user } = useAuth()
  const { isManager, isFinance, isEngineer } = useMoneyRole()
  const pr = useRows('purchase_requests', { order: 'created_at' })
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  const eq = useRows('equipment', { order: 'id', ascending: true, select: 'id,type' })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true, select: 'id,name' })
  const settings = useSettings()
  const [n, setN] = useState(null); const [filter, setFilter] = useState('Open'); const [open, setOpen] = useState(null)
  const [step, setStep] = useState({}); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { const r = await fn(); setOk(typeof msg === 'function' ? msg(r) : msg); pr.reload() } catch (e) { setErr(e.message) } }
  const total = n ? Math.round((num(n.qty) || 0) * (num(n.est_price) || 0) * 100) / 100 : 0

  const bySupplier = useMemo(() => {
    const m = {}
    for (const p of pr.rows || []) if (['Invoiced', 'Paid'].includes(p.status)) m[p.supplier] = (m[p.supplier] || 0) + Number(p.invoice_amount || 0)
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [pr.rows])

  function saveRequest() {
    const e = {}
    if (!n.item.trim()) e.item = 'Say what is needed.'
    if (!(num(n.qty) > 0)) e.qty = 'Quantity must be more than zero.'
    if (n.est_price === '' || num(n.est_price) < 0) e.est_price = 'Give the estimated price.'
    if (!n.reason.trim()) e.reason = 'Give the reason.'
    if (n.needed_by && n.needed_by < today()) e.needed_by = 'Needed-by date cannot be in the past.'
    setErrs(e); if (Object.keys(e).length) return
    run(async () => {
      const row = { item: n.item.trim(), qty: num(n.qty), unit: n.unit || 'each', est_price: num(n.est_price), reason: n.reason.trim(), urgency: n.urgency,
        needed_by: n.needed_by || null, category: n.category, equipment_id: n.equipment_id || null, block_id: n.block_id || null, is_setup: n.is_setup }
      if (n.id) await opsUpdate('purchase_requests', { id: n.id }, { ...row, status: 'Requested' })
      else await opsInsert('purchase_requests', row)
      setN(null)
    }, `Request sent. It needs approval by ${approverFor(total, settings.map)}.`)
  }

  if (pr.rows === null) return <LoadingRecords />
  const mine = p => p.requester_uid === user?.id
  const rows = pr.rows.filter(p => filter === 'All' || (filter === 'Open' ? OPEN.includes(p.status) : p.status === 'Requested'))
  const s = id => step[id] || {}
  const setS = (id, k, v) => setStep(x => ({ ...x, [id]: { ...x[id], [k]: v } }))
  const decide = (p, action) => run(() => opsRpc('purchase_decide', { p_id: p.id, p_action: action, p_note: s(p.id).note || null }),
    r => action === 'approve' ? (r === 'Approved' ? 'Approved.' : `Your approval is recorded. ${r}.`) : action === 'reject' ? 'Rejected.' : 'Sent back to the requester.')
  const doStep = (p, name, body, msg) => run(() => opsRpc('purchase_step', { p_id: p.id, p_step: name, p: body }), msg)

  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {pr.err && <LoadError message={pr.err} onRetry={pr.reload} />}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(f => <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 text-sm font-semibold rounded-lg ${filter === f ? 'bg-navy text-white' : 'bg-white border text-gray-700'}`}>{f}</button>)}
        <span className="flex-1" />
        {!n && <button className="btn-primary gap-1.5 text-sm" onClick={() => { setN({ ...EMPTY }); setErrs({}) }}><Plus size={16} /> New request</button>}
      </div>

      {n && <div className="card space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Input label="Item or service" required value={n.item} onChange={e => setN(p => ({ ...p, item: e.target.value }))} error={errs.item} />
          <NumberInput label="Quantity" required value={n.qty} onChange={e => setN(p => ({ ...p, qty: e.target.value }))} error={errs.qty} />
          <Input label="Unit" value={n.unit} onChange={e => setN(p => ({ ...p, unit: e.target.value }))} />
          <NumberInput label="Estimated unit price" prefix="$" required value={n.est_price} onChange={e => setN(p => ({ ...p, est_price: e.target.value }))} error={errs.est_price} />
          <Input label="Reason" required value={n.reason} onChange={e => setN(p => ({ ...p, reason: e.target.value }))} error={errs.reason} />
          <Select label="Urgency" options={URGENCY} value={n.urgency} onChange={e => setN(p => ({ ...p, urgency: e.target.value }))} />
          <Input label="Needed by" type="date" min={today()} value={n.needed_by} onChange={e => setN(p => ({ ...p, needed_by: e.target.value }))} error={errs.needed_by} />
          <Select label="Category" options={(cats.rows || []).map(c => ({ value: c.code, label: c.name }))} value={n.category} onChange={e => setN(p => ({ ...p, category: e.target.value }))} />
          <Select label="Machine" placeholder="—" options={(eq.rows || []).map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={n.equipment_id} onChange={e => setN(p => ({ ...p, equipment_id: e.target.value }))} />
          <Select label="Block" placeholder="—" options={(blocks.rows || []).map(b => ({ value: b.id, label: b.name }))} value={n.block_id} onChange={e => setN(p => ({ ...p, block_id: e.target.value }))} />
          <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" checked={n.is_setup} onChange={e => setN(p => ({ ...p, is_setup: e.target.checked }))} /> Set-up cost</label>
        </div>
        <p className="text-sm" aria-live="polite">Total <b>{usd(total)}</b> · needs approval by <b>{approverFor(total, settings.map)}</b> (you cannot approve your own request)</p>
        <div className="flex gap-2"><button className="btn-primary flex-1" onClick={saveRequest}>{n.id ? 'Resubmit request' : 'Send request'}</button><button className="btn-outline" onClick={() => setN(null)}>Cancel</button></div>
      </div>}

      {rows.length === 0 ? <EmptyState title="No purchase requests here" description="Anyone can request; the Manager and Finance approve by amount." /> : (
        <Table head={['No.', 'Item', 'Requester', { l: 'Total', r: 1 }, 'Needs', 'Status', { l: 'Age', r: 1 }]}>
          {rows.map(p => { const age = differenceInDays(new Date(), parseISO(p.created_at)); return [
            <tr key={p.id} className={`border-t cursor-pointer ${open === p.id ? 'bg-blue-50' : ''}`} onClick={() => setOpen(open === p.id ? null : p.id)}>
              <td className="p-2">{p.number}</td>
              <td className="p-2"><p className="font-semibold">{p.item} × {fmt(p.qty)} {p.unit}</p><p className="text-xs text-gray-600">{p.reason}</p>
                {p.urgency !== 'Routine' && <Badge color={p.urgency === 'Critical' ? 'red' : 'amber'}>{p.urgency}</Badge>}{p.auto_created && <Badge color="gray" className="ml-1">From stores</Badge>}</td>
              <td className="p-2">{p.requester}</td>
              <td className="p-2 text-right">{usd(p.total)}</td>
              <td className="p-2 text-xs">{approverFor(Number(p.total), settings.map)}</td>
              <td className="p-2"><Badge color={moneyColor(p.status)}>{p.status}</Badge></td>
              <td className={`p-2 text-right ${p.status === 'Requested' && age > 2 ? 'text-red-700 font-semibold' : ''}`}>{age} d</td>
            </tr>,
            open === p.id && <tr key={p.id + 'x'}><td colSpan={7} className="bg-slate p-3 space-y-2">
              <div className="text-xs text-gray-700 space-y-0.5">
                {p.manager_approved_by && <p>Manager approval: {p.manager_approved_by}</p>}
                {p.finance_approved_by && <p>Finance approval: {p.finance_approved_by}</p>}
                {p.decision_note && <p>Note: {p.decision_note}</p>}
                {p.po_number && <p>Order {p.po_number} to {p.supplier}: {usd(p.order_amount)} by {p.ordered_by}</p>}
                {p.delivery_note && <p>Delivered {fmt(p.delivered_qty)} (note {p.delivery_note}) checked by {p.delivered_by}</p>}
                {p.invoice_no && <p>Invoice {p.invoice_no} {showDate(p.invoice_date)}: {usd(p.invoice_amount)}{p.invoice_currency !== 'USD' ? ` (${p.invoice_currency} ${p.invoice_original} @ ${p.invoice_rate}, rate by ${p.invoice_rate_set_by})` : ''}</p>}
                {p.paid_by && <p>Paid by {p.paid_by}, ref {p.payment_ref}</p>}
              </div>
              {p.status === 'Requested' && (isManager || isFinance) && !mine(p) && <div className="flex flex-wrap gap-2 items-end">
                <Input label="Note (needed to reject or send back)" value={s(p.id).note || ''} onChange={e => setS(p.id, 'note', e.target.value)} />
                <button className="btn-primary text-sm" onClick={() => decide(p, 'approve')}>Approve</button>
                <button className="btn-outline text-sm" onClick={() => decide(p, 'send_back')}>Send back</button>
                <button className="btn-outline text-sm text-red-700" onClick={() => decide(p, 'reject')}>Reject</button></div>}
              {p.status === 'Sent back' && mine(p) && <button className="btn-primary text-sm" onClick={() => setN({ ...EMPTY, ...p, qty: String(p.qty), est_price: String(p.est_price), needed_by: p.needed_by || '', equipment_id: p.equipment_id || '', block_id: p.block_id || '' })}>Change and resubmit</button>}
              {['Requested', 'Sent back'].includes(p.status) && (mine(p) || isManager) && <button className="btn-outline text-sm ml-2" onClick={() => run(() => opsUpdate('purchase_requests', { id: p.id }, { status: 'Cancelled' }), 'Request cancelled.')}>Cancel request</button>}
              {p.status === 'Approved' && (isManager || isFinance) && <div className="flex flex-wrap gap-2 items-end">
                <Input label="Supplier" required value={s(p.id).supplier || ''} onChange={e => setS(p.id, 'supplier', e.target.value)} />
                <Input label="Order number" required value={s(p.id).po_number || ''} onChange={e => setS(p.id, 'po_number', e.target.value)} />
                <NumberInput label="Order amount" prefix="$" required value={s(p.id).order_amount ?? p.total} onChange={e => setS(p.id, 'order_amount', e.target.value)} />
                <button className="btn-primary text-sm mb-1" onClick={() => doStep(p, 'order', { supplier: s(p.id).supplier || '', po_number: s(p.id).po_number || '', order_amount: num(s(p.id).order_amount ?? p.total) }, 'Order placed.')}>Place order</button></div>}
              {p.status === 'Ordered' && (isManager || isEngineer) && <div className="flex flex-wrap gap-2 items-end">
                <NumberInput label="Quantity delivered" required value={s(p.id).delivered_qty ?? ''} onChange={e => setS(p.id, 'delivered_qty', e.target.value)} hint={`Ordered ${fmt(p.qty)}`} />
                <Input label="Delivery note number" required value={s(p.id).delivery_note || ''} onChange={e => setS(p.id, 'delivery_note', e.target.value)} />
                <PhotoField label="Delivery note photo" folder="deliveries" bucket="ops-photos" paths={s(p.id).photo || []} onChange={ph => setS(p.id, 'photo', ph.slice(-1))} />
                <button className="btn-primary text-sm mb-1" onClick={() => doStep(p, 'delivery', { delivered_qty: num(s(p.id).delivered_qty), delivery_note: s(p.id).delivery_note || '', delivery_photo: (s(p.id).photo || [])[0] || null }, p.store_item_id ? 'Delivery checked and added to stores.' : 'Delivery checked.')}>Delivery checked</button></div>}
              {['Delivered', 'Invoiced'].includes(p.status) && (isManager || isFinance) && <div className="flex flex-wrap gap-2 items-end">
                <Input label="Invoice number" required value={s(p.id).invoice_no ?? (p.invoice_no || '')} onChange={e => setS(p.id, 'invoice_no', e.target.value)} />
                <Input label="Invoice date" type="date" max={today()} value={s(p.id).invoice_date ?? (p.invoice_date || today())} onChange={e => setS(p.id, 'invoice_date', e.target.value)} />
                <Select label="Currency" options={CURRENCIES} value={s(p.id).invoice_currency || 'USD'} onChange={e => setS(p.id, 'invoice_currency', e.target.value)} />
                <NumberInput label="Invoice amount" required value={s(p.id).invoice_original ?? ''} onChange={e => setS(p.id, 'invoice_original', e.target.value)} />
                {(s(p.id).invoice_currency || 'USD') !== 'USD' && <NumberInput label="Rate per 1 USD" required value={s(p.id).invoice_rate ?? ''} onChange={e => setS(p.id, 'invoice_rate', e.target.value)} />}
                <button className="btn-outline text-sm mb-1" onClick={() => doStep(p, 'invoice', { invoice_no: s(p.id).invoice_no ?? p.invoice_no ?? '', invoice_date: s(p.id).invoice_date ?? p.invoice_date ?? today(), invoice_currency: s(p.id).invoice_currency || 'USD', invoice_original: num(s(p.id).invoice_original), invoice_rate: num(s(p.id).invoice_rate) }, 'Invoice recorded.')}>{p.status === 'Invoiced' ? 'Correct invoice' : 'Record invoice'}</button></div>}
              {p.status === 'Invoiced' && (isManager || isFinance) && <div className="flex flex-wrap gap-2 items-end">
                <p className={`text-sm font-semibold ${Math.abs(Number(p.invoice_amount) - Number(p.order_amount)) > 0.01 || Number(p.delivered_qty) !== Number(p.qty) ? 'text-red-700' : 'text-green-700'}`}>
                  Order {usd(p.order_amount)} · delivered {fmt(p.delivered_qty)} of {fmt(p.qty)} · invoice {usd(p.invoice_amount)}</p>
                <Input label="Payment reference" value={s(p.id).payment_ref || ''} onChange={e => setS(p.id, 'payment_ref', e.target.value)} />
                <button className="btn-primary text-sm mb-1" onClick={() => doStep(p, 'pay', { payment_ref: s(p.id).payment_ref || null }, 'Paid.')}>Pay</button></div>}
            </td></tr>,
          ] })}
        </Table>
      )}

      {(isManager || isFinance) && bySupplier.length > 0 && <section className="space-y-2"><h3 className="font-bold text-navy">Spending by supplier (invoiced)</h3>
        <Table head={['Supplier', { l: 'Invoiced', r: 1 }]}>{bySupplier.map(([k, v]) => <tr key={k} className="border-t"><td className="p-2">{k}</td><td className="p-2 text-right">{usd(v)}</td></tr>)}</Table></section>}
    </div>
  )
}
