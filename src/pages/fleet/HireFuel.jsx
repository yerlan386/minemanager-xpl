// Hire invoices matched to logged hours, contractor register, and fuel control.
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { DateText } from '../../components/ui/DateText'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { SummaryCards } from '../../components/ui/SummaryCards'
import { showDate, defaultFrom } from '../../lib/dates'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { useFleetRole, ErrorBox, statusColor, num, fmt, money, Table } from './common'
import { contractorOf, fuelPaidBy, sumBy } from './tracker'

export function Hire({ part = 'all' } = {}) {
  const { isManager, isFinance, canWrite } = useFleetRole()
  const canInvoice = isManager || isFinance
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const inv = useRows('hire_invoices', { order: 'created_at' })
  const con = useRows('contractors', { order: 'company', ascending: true })
  const [n, setN] = useState(null); const [c, setC] = useState(null); const [explain, setExplain] = useState({})
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); inv.reload(); con.reload() } catch (x) { setErr(x.message) } }

  const preview = useMemo(() => {
    if (!n?.equipment_id || !n.period_from || !n.period_to) return null
    const l = (logs.rows || []).filter(x => x.equipment_id === n.equipment_id && x.date >= n.period_from && x.date <= n.period_to)
    const expected = l.reduce((s, x) => s + Number(x.expected_cost || 0), 0)
    return { hours: l.reduce((s, x) => s + Number(x.hours_worked || 0), 0), expected, diff: n.invoice_amount === '' ? null : Number(n.invoice_amount) - expected }
  }, [n, logs.rows])

  async function addInvoice() {
    const e = {}
    if (!n.equipment_id) e.equipment_id = 'Pick the machine.'
    if (!n.invoice_no.trim()) e.invoice_no = 'Invoice number is required.'
    if (!n.period_from || !n.period_to) e.period_from = 'Give the invoice period.'
    else if (n.period_to < n.period_from) e.period_from = 'Period end must be after the start.'
    if (n.invoice_amount === '' || Number(n.invoice_amount) < 0) e.invoice_amount = 'Invoice amount is required and cannot be negative.'
    setErrs(e); if (Object.keys(e).length) return
    run(async () => { await opsInsert('hire_invoices', { equipment_id: n.equipment_id, invoice_no: n.invoice_no.trim(), period_from: n.period_from, period_to: n.period_to, invoice_amount: Number(n.invoice_amount), explanation: n.explanation || null }); setN(null) }, 'Invoice recorded and matched to logged hours.')
  }
  async function addContractor() {
    const e = {}
    if (!c.company.trim()) e.company = 'Company is required.'
    if (c.rate !== '' && Number(c.rate) < 0) e.rate = 'Rate cannot be negative.'
    if (c.contract_end && c.contract_start && c.contract_end < c.contract_start) e.contract_end = 'End must be after start.'
    setErrs(e); if (Object.keys(e).length) return
    run(async () => { await opsInsert('contractors', { ...c, company: c.company.trim(), rate: num(c.rate), contract_start: c.contract_start || null, contract_end: c.contract_end || null }); setC(null) }, 'Contractor added.')
  }

  if (eq.rows === null || inv.rows === null || con.rows === null) return <LoadingRecords />
  const hired = eq.rows.filter(m => m.ownership === 'Hired')
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {inv.err && <LoadError message={inv.err} onRetry={inv.reload} />}
      {part !== 'contractors' &&       <section className="space-y-3">
        <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Hire invoices</h3>
          {canInvoice && !n && <button onClick={() => setN({ equipment_id: '', invoice_no: '', period_from: '', period_to: '', invoice_amount: '', explanation: '' })} className="btn-primary gap-1.5 text-sm"><Plus size={16} /> Record invoice</button>}</div>
        {n && (
          <div className="card space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <Select label="Machine" required placeholder="Pick hired machine" options={hired.map(m => ({ value: m.id, label: `${m.id} · ${m.contractor}` }))} value={n.equipment_id} onChange={e => setN(p => ({ ...p, equipment_id: e.target.value }))} error={errs.equipment_id} />
              <Input label="Invoice number" required value={n.invoice_no} onChange={e => setN(p => ({ ...p, invoice_no: e.target.value }))} error={errs.invoice_no} />
              <Input label="Period from" type="date" required value={n.period_from} onChange={e => setN(p => ({ ...p, period_from: e.target.value }))} error={errs.period_from} />
              <Input label="Period to" type="date" required value={n.period_to} onChange={e => setN(p => ({ ...p, period_to: e.target.value }))} />
              <NumberInput label="Invoice amount" prefix="$" required value={n.invoice_amount} onChange={e => setN(p => ({ ...p, invoice_amount: e.target.value }))} error={errs.invoice_amount} />
            </div>
            {preview && <div className="grid grid-cols-3 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
              <div><p className="text-gray-600">Logged hours</p><p className="font-bold text-lg">{fmt(preview.hours)} h</p></div>
              <div><p className="text-gray-600">Expected from logs</p><p className="font-bold text-lg">{money(preview.expected)}</p></div>
              <div><p className="text-gray-600">Difference</p><p className={`font-bold text-lg ${preview.diff && Math.abs(preview.diff) > 0.01 ? 'text-red-700' : 'text-green-700'}`}>{preview.diff === null ? '—' : money(preview.diff)}</p></div>
            </div>}
            {preview?.diff && Math.abs(preview.diff) > 0.01 ? <Input label="Explanation for the difference" value={n.explanation} onChange={e => setN(p => ({ ...p, explanation: e.target.value }))} hint="Payment also needs Manager approval." /> : null}
            <div className="flex gap-2"><button onClick={addInvoice} className="btn-primary flex-1">Save invoice</button><button onClick={() => setN(null)} className="btn-cancel">Cancel</button></div>
          </div>
        )}
        {inv.rows.length === 0 ? <EmptyState title="No hire invoices yet" description="Finance records each supplier invoice; the app matches it to logged hours." /> : (
          <Table head={['Machine / supplier', 'Invoice', 'Period', { l: 'Hours', r: 1 }, { l: 'Expected', r: 1 }, { l: 'Invoice', r: 1 }, { l: 'Difference', r: 1 }, 'Status']}>
            {inv.rows.map(i => { const off = Math.abs(Number(i.difference)) > 0.01; return (
              <tr key={i.id} className="border-t align-top">
                <td className="p-2">{i.equipment_id}<br /><span className="text-xs text-gray-600">{i.supplier}</span></td><td className="p-2">{i.invoice_no}</td>
                <td className="p-2 text-xs">{i.period_from} to {i.period_to}</td><td className="p-2 text-right">{fmt(i.logged_hours)}</td>
                <td className="p-2 text-right">{money(i.expected_cost)}</td><td className="p-2 text-right">{money(i.invoice_amount)}</td>
                <td className={`p-2 text-right font-semibold ${off ? 'text-red-700' : 'text-green-700'}`}>{money(i.difference)}</td>
                <td className="p-2 space-y-1">
                  <Badge color={statusColor(i.status)}>{i.status}</Badge>
                  {off && i.explanation && <p className="text-xs">“{i.explanation}”</p>}
                  {off && i.manager_approved_by && <p className="text-xs text-green-700">Approved by {i.manager_approved_by}</p>}
                  {i.status === 'Received' && off && !i.explanation && canInvoice && <div className="flex gap-1">
                    <input className="form-input py-1 text-xs" placeholder="Why it differs" aria-label="Explanation" value={explain[i.id] || ''} onChange={e => setExplain(x => ({ ...x, [i.id]: e.target.value }))} />
                    <button className="btn-outline py-1 px-2 text-xs" onClick={() => explain[i.id]?.trim() ? run(() => opsUpdate('hire_invoices', { id: i.id }, { explanation: explain[i.id].trim() }), 'Explanation saved.') : setErr('Write the explanation first.')}>Save</button></div>}
                  {i.status === 'Received' && off && i.explanation && !i.manager_approved_by && isManager &&
                    <button className="btn-outline py-1 px-2 text-xs" onClick={() => run(() => opsRpc('hire_invoice_approve', { p_id: i.id }), 'Invoice approved for payment.')}>Approve difference</button>}
                  {i.status === 'Received' && canInvoice && (!off || i.manager_approved_by) &&
                    <button className="btn-primary py-1 px-2 text-xs" onClick={() => run(() => opsUpdate('hire_invoices', { id: i.id }, { status: 'Paid' }), 'Invoice marked paid.')}>Mark paid</button>}
                  {i.status === 'Received' && off && !i.manager_approved_by && !isManager && <p className="text-xs text-amber-800">Waiting for Manager approval</p>}
                </td>
              </tr>) })}
          </Table>
        )}
      </section>}

      {part !== 'invoices' && <section className="space-y-3">
        <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Contractors</h3>
          {canWrite && !c && <button onClick={() => setC({ company: '', contact: '', phone: '', work_type: '', rate: '', rate_unit: 'Hour', contract_start: '', contract_end: '', notes: '' })} className="btn-outline gap-1.5 text-sm"><Plus size={16} /> Add contractor</button>}</div>
        {c && <div className="card space-y-3"><div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Input label="Company" required value={c.company} onChange={e => setC(p => ({ ...p, company: e.target.value }))} error={errs.company} />
          <Input label="Contact" value={c.contact} onChange={e => setC(p => ({ ...p, contact: e.target.value }))} />
          <Input label="Phone" value={c.phone} onChange={e => setC(p => ({ ...p, phone: e.target.value }))} />
          <Input label="Work type" value={c.work_type} onChange={e => setC(p => ({ ...p, work_type: e.target.value }))} />
          <NumberInput label="Rate" prefix="$" value={c.rate} onChange={e => setC(p => ({ ...p, rate: e.target.value }))} error={errs.rate} />
          <Select label="Rate unit" options={['Hour', 'Shift', 'Day', 'Month', 'Job']} value={c.rate_unit} onChange={e => setC(p => ({ ...p, rate_unit: e.target.value }))} />
          <Input label="Contract start" type="date" value={c.contract_start} onChange={e => setC(p => ({ ...p, contract_start: e.target.value }))} />
          <Input label="Contract end" type="date" value={c.contract_end} onChange={e => setC(p => ({ ...p, contract_end: e.target.value }))} error={errs.contract_end} />
        </div><div className="flex gap-2"><button onClick={addContractor} className="btn-primary flex-1">Save contractor</button><button onClick={() => setC(null)} className="btn-cancel">Cancel</button></div></div>}
        {con.rows.length === 0 ? <p className="text-sm text-gray-600">No contractors recorded.</p> : (
          <Table head={['Company', 'Contact', 'Work', 'Rate', 'Contract', 'Machines']}>
            {con.rows.map(k => <tr key={k.id} className="border-t"><td className="p-2 font-semibold">{k.company}</td><td className="p-2">{[k.contact, k.phone].filter(Boolean).join(' · ') || '—'}</td>
              <td className="p-2">{k.work_type || '—'}</td><td className="p-2">{k.rate != null ? `${money(k.rate)}/${(k.rate_unit || '').toLowerCase()}` : '—'}</td>
              <td className="p-2 text-xs">{k.contract_start || '—'} to {k.contract_end || 'open'}</td>
              <td className="p-2 text-xs">{eq.rows.filter(m => m.contractor === k.company).map(m => m.id).join(', ') || '—'}</td></tr>)}
          </Table>
        )}
      </section>}
    </div>
  )
}

// ---------------------------------------------------------------------------
export function Fuel() {
  const { canWrite, isFinance, isManager } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const del = useRows('fuel_deliveries', { order: 'date' })
  const iss = useRows('fuel_log', { order: 'date' })
  const dips = useRows('fuel_dips', { order: 'date' })
  const settings = useRows('site_settings', { order: 'key', ascending: true })
  const wash = useRows('washing_entries', { order: 'date' })
  const mlog = useRows('equipment_daily_log', { order: 'date' })
  const [mode, setMode] = useState(null)
  const [from, setFrom] = useState(defaultFrom()); const [to, setTo] = useState(today())
  const [d, setD] = useState({}); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); setMode(null); del.reload(); iss.reload(); dips.reload(); settings.reload() } catch (x) { setErr(x.message) } }
  const setting = k => (settings.rows || []).find(s => s.key === k)?.value ?? null

  if ([eq, del, iss, dips, settings].some(t => t.rows === null)) return <LoadingRecords />
  const opening = Number(setting('fuel_opening_l') || 0)
  const inL = del.rows.reduce((s, x) => s + Number(x.litres), 0)
  const outL = iss.rows.filter(x => (x.paid_by || 'Mine') !== 'Contractor').reduce((s, x) => s + Number(x.litres), 0)
  const balance = opening + inL - outL
  const limit = setting('fuel_gap_limit_l')
  const lastPrice = del.rows[0]?.price_per_litre
  const monthStart = today().slice(0, 8) + '01'
  const fuelShown = iss.rows.filter(x => x.date >= from && x.date <= to)
  const issuedMonth = iss.rows.filter(x => x.date >= monthStart).reduce((s, x) => s + Number(x.litres), 0)
  const washedMonth = (wash.rows || []).filter(x => x.date >= monthStart).reduce((s, x) => s + Number(x.washed_m3 || 0), 0)
  const hoursMonth = (mlog.rows || []).filter(x => x.date >= monthStart).reduce((s, x) => s + Number(x.hours_worked || 0), 0)

  function saveDelivery() {
    const e = {}
    if (!d.date) e.date = 'Date is required.'; else if (d.date > today()) e.date = 'Date cannot be in the future.'
    if (!String(d.supplier || '').trim()) e.supplier = 'Supplier is required.'
    if (!(Number(d.litres) > 0)) e.litres = 'Litres must be more than zero.'
    if (!(Number(d.price_per_litre) > 0)) e.price_per_litre = 'Price per litre must be more than zero.'
    for (const k of ['dip_before_l', 'dip_after_l']) if (d[k] !== '' && d[k] != null && Number(d[k]) < 0) e[k] = 'Cannot be negative.'
    setErrs(e); if (Object.keys(e).length) return
    run(() => opsInsert('fuel_deliveries', { date: d.date, supplier: d.supplier.trim(), litres: Number(d.litres), price_per_litre: Number(d.price_per_litre),
      dip_before_l: num(d.dip_before_l), dip_after_l: num(d.dip_after_l), note_no: d.note_no || null, note_photo: (d.photo || [])[0] || null }), 'Delivery recorded.')
  }
  function saveIssue() {
    const e = {}
    if (!d.equipment_id) e.equipment_id = 'Pick the machine, generator or pump.'
    if (!d.date) e.date = 'Date is required.'; else if (d.date > today()) e.date = 'Date cannot be in the future.'
    if (!(Number(d.litres) > 0)) e.litres = 'Litres must be above zero.'
    else if (d.paid_by !== 'Contractor' && Number(d.litres) > balance) e.litres = `Only ${fmt(balance)} L in the tank. Fuel the contractor paid for does not come from the tank: set Fuel paid by to Contractor.`
    if (d.price !== '' && d.price != null && !(Number(d.price) > 0)) e.price = 'Price per litre must be more than zero.'
    if (d.meter_reading !== '' && d.meter_reading != null && Number(d.meter_reading) < 0) e.meter_reading = 'Cannot be negative.'
    setErrs(e); if (Object.keys(e).length) return
    run(() => opsInsert('fuel_log', { equipment_id: d.equipment_id, date: d.date, litres: Number(d.litres), meter_reading: num(d.meter_reading), fuelled_by: d.fuelled_by || null,
      issued_at: d.time ? new Date(`${d.date}T${d.time}`).toISOString() : null, paid_by: d.paid_by || 'Mine',
      price_per_litre: d.price === '' || d.price == null ? null : Number(d.price), notes: (d.notes || '').trim() || null }), 'Fuel issue recorded.')
  }
  function saveDip() {
    const e = {}
    if (!d.date) e.date = 'Date is required.'; else if (d.date > today()) e.date = 'Date cannot be in the future.'
    if (d.measured_l === '' || d.measured_l == null || Number(d.measured_l) < 0) e.measured_l = 'Measured dip is required.'
    setErrs(e); if (Object.keys(e).length) return
    run(() => opsInsert('fuel_dips', { date: d.date, measured_l: Number(d.measured_l), explanation: d.explanation || null }), 'Dip recorded and reconciled.')
  }
  const usePrice = d.price !== '' && d.price != null ? Number(d.price) : lastPrice
  const issueQty = Number(d.litres) > 0 && usePrice ? Number(d.litres) * usePrice : null
  const byId = Object.fromEntries(eq.rows.map(m => [m.id, m]))

  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <div><p className="text-gray-600">Tank balance</p><p className={`text-2xl font-bold ${balance < 500 ? 'text-amber-800' : 'text-navy'}`}>{fmt(balance)} L</p></div>
        <div><p className="text-gray-600">Opening stock</p><p className="font-semibold">{fmt(opening)} L</p></div>
        <div><p className="text-gray-600">Delivered / issued</p><p className="font-semibold">{fmt(inL)} L / {fmt(outL)} L</p></div>
        <div><p className="text-gray-600">Gap limit (Finance)</p>
          {isFinance || isManager ? <form className="flex gap-1" onSubmit={e => { e.preventDefault(); const v = e.target.v.value; if (v === '' || Number(v) < 0) { setErr('Limit must be zero or more.'); return } run(() => opsUpdate('site_settings', { key: 'fuel_gap_limit_l' }, { value: Number(v) }), 'Fuel gap limit saved.') }}>
            <input name="v" type="number" min="0" defaultValue={limit ?? ''} className="form-input py-1 w-20" aria-label="Fuel gap limit in litres" /><button className="btn-outline py-1 px-2 text-xs">Save</button></form>
            : <p className="font-semibold">{limit ?? '—'} L</p>}</div>
      </div>
      <div className="card grid grid-cols-3 gap-3 text-sm">
        <div><p className="text-gray-600">Issued this month</p><p className="font-semibold">{fmt(issuedMonth)} L · {money(iss.rows.filter(x => x.date >= monthStart).reduce((s, x) => s + Number(x.cost || 0), 0))}</p></div>
        <div><p className="text-gray-600">Litres per machine hour</p><p className="font-semibold">{hoursMonth > 0 ? `${fmt(issuedMonth / hoursMonth, 2)} L/h` : '—'}</p></div>
        <div><p className="text-gray-600">Litres per m³ washed</p><p className="font-semibold">{washedMonth > 0 ? `${fmt(issuedMonth / washedMonth, 2)} L/m³` : '—'}</p></div>
      </div>
      {dips.rows.some(x => x.over_limit && !x.explanation) && <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
        Fuel gap over the limit on {dips.rows.filter(x => x.over_limit && !x.explanation).map(x => `${showDate(x.date)} (${fmt(x.gap_l)} L)`).join(', ')}. Manager and Finance must explain it.</div>}
      <div className="flex flex-wrap gap-2">
        {canWrite && <button onClick={() => { setMode('issue'); setD({ date: today(), equipment_id: '', litres: '', meter_reading: '', fuelled_by: '', time: '', paid_by: 'Mine', price: '', notes: '' }); setErrs({}) }} className="btn-primary gap-1.5"><Plus size={16} /> Fuelling</button>}
        {(canWrite || isFinance) && <button onClick={() => { setMode('delivery'); setD({ date: today(), supplier: '', litres: '', price_per_litre: '', dip_before_l: '', dip_after_l: '', note_no: '', photo: [] }); setErrs({}) }} className="btn-outline gap-1.5"><Plus size={16} /> Delivery</button>}
        {canWrite && <button onClick={() => { setMode('dip'); setD({ date: today(), measured_l: '', explanation: '' }); setErrs({}) }} className="btn-outline gap-1.5"><Plus size={16} /> Daily dip</button>}
      </div>
      {mode === 'issue' && <div className="card space-y-3"><h3 className="font-bold text-navy">Fuelling</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Select label="Machine, generator or pump" required placeholder="Pick" options={eq.rows.map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={d.equipment_id} onChange={e => setD(p => ({ ...p, equipment_id: e.target.value, paid_by: byId[e.target.value]?.fuel_by === 'Contractor' ? 'Contractor' : 'Mine' }))} error={errs.equipment_id} />
          <Input label="Date" type="date" required max={today()} value={d.date} onChange={e => setD(p => ({ ...p, date: e.target.value }))} error={errs.date} />
          <Input label="Time" type="time" value={d.time} onChange={e => setD(p => ({ ...p, time: e.target.value }))} />
          <NumberInput label="Litres" suffix="L" required value={d.litres} onChange={e => setD(p => ({ ...p, litres: e.target.value }))} error={errs.litres} hint={issueQty ? `Fuel cost ${money(issueQty)} at ${money(usePrice)}/L` : undefined} />
          <Select label="Fuel paid by" options={['Mine', 'Contractor']} value={d.paid_by} onChange={e => setD(p => ({ ...p, paid_by: e.target.value }))}
            hint={d.paid_by === 'Contractor' ? 'Not taken from the mine tank; shown for the record.' : "Counts towards the contractor's account."} />
          <NumberInput label="Price per litre" prefix="$" step="0.001" value={d.price} onChange={e => setD(p => ({ ...p, price: e.target.value }))} error={errs.price}
            hint={lastPrice ? `Leave blank to use the last delivery price ${money(lastPrice)}` : 'No delivery price yet: type the price'} />
          <NumberInput label="Hour-meter" value={d.meter_reading} onChange={e => setD(p => ({ ...p, meter_reading: e.target.value }))} error={errs.meter_reading} />
          <Input label="Fuelled by (name)" value={d.fuelled_by} onChange={e => setD(p => ({ ...p, fuelled_by: e.target.value }))} />
          <Input label="Notes" value={d.notes} onChange={e => setD(p => ({ ...p, notes: e.target.value }))} />
        </div><div className="flex gap-2"><button onClick={saveIssue} className="btn-primary flex-1">Save issue</button><button onClick={() => setMode(null)} className="btn-cancel">Cancel</button></div></div>}
      {mode === 'delivery' && <div className="card space-y-3"><h3 className="font-bold text-navy">Fuel delivery</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Input label="Date" type="date" required max={today()} value={d.date} onChange={e => setD(p => ({ ...p, date: e.target.value }))} error={errs.date} />
          <Input label="Supplier" required value={d.supplier} onChange={e => setD(p => ({ ...p, supplier: e.target.value }))} error={errs.supplier} />
          <NumberInput label="Litres" suffix="L" required value={d.litres} onChange={e => setD(p => ({ ...p, litres: e.target.value }))} error={errs.litres} />
          <NumberInput label="Price per litre" prefix="$" required step="0.001" value={d.price_per_litre} onChange={e => setD(p => ({ ...p, price_per_litre: e.target.value }))} error={errs.price_per_litre}
            hint={Number(d.litres) > 0 && Number(d.price_per_litre) > 0 ? `Total ${money(Number(d.litres) * Number(d.price_per_litre))}` : undefined} />
          <NumberInput label="Tank dip before" suffix="L" value={d.dip_before_l} onChange={e => setD(p => ({ ...p, dip_before_l: e.target.value }))} error={errs.dip_before_l} />
          <NumberInput label="Tank dip after" suffix="L" value={d.dip_after_l} onChange={e => setD(p => ({ ...p, dip_after_l: e.target.value }))} error={errs.dip_after_l} />
          <Input label="Delivery note no" value={d.note_no} onChange={e => setD(p => ({ ...p, note_no: e.target.value }))} />
        </div>
        <PhotoField label="Delivery note photo" folder="fuel" bucket="ops-photos" paths={d.photo || []} onChange={p => setD(x => ({ ...x, photo: p.slice(-1) }))} />
        <div className="flex gap-2"><button onClick={saveDelivery} className="btn-primary flex-1">Save delivery</button><button onClick={() => setMode(null)} className="btn-cancel">Cancel</button></div></div>}
      {mode === 'dip' && <div className="card space-y-3"><h3 className="font-bold text-navy">Daily tank dip</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Input label="Date" type="date" required max={today()} value={d.date} onChange={e => setD(p => ({ ...p, date: e.target.value }))} error={errs.date} />
          <NumberInput label="Measured" suffix="L" required value={d.measured_l} onChange={e => setD(p => ({ ...p, measured_l: e.target.value }))} error={errs.measured_l} hint={`Calculated now: ${fmt(balance)} L`} />
          <Input label="Explanation (if a gap)" value={d.explanation} onChange={e => setD(p => ({ ...p, explanation: e.target.value }))} />
        </div><div className="flex gap-2"><button onClick={saveDip} className="btn-primary flex-1">Save dip</button><button onClick={() => setMode(null)} className="btn-cancel">Cancel</button></div></div>}

      <h3 className="font-bold text-navy">Daily reconciliation</h3>
      {dips.rows.length === 0 ? <p className="text-sm text-gray-600">No dips recorded yet.</p> :
        <Table head={['Date', { l: 'Calculated', r: 1 }, { l: 'Measured', r: 1 }, { l: 'Gap', r: 1 }, 'Explanation']}>
          {dips.rows.map(x => <tr key={x.id} className="border-t"><td className="p-2"><DateText iso={x.date} /></td><td className="p-2 text-right">{fmt(x.calculated_l)} L</td><td className="p-2 text-right">{fmt(x.measured_l)} L</td>
            <td className={`p-2 text-right font-semibold ${x.over_limit ? 'text-red-700' : ''}`}>{fmt(x.gap_l)} L{x.over_limit && <Badge color="red" className="ml-1">Over limit</Badge>}</td>
            <td className="p-2">{x.explanation || (x.over_limit && (isFinance || canWrite) ? <form className="flex gap-1" onSubmit={e => { e.preventDefault(); const v = e.target.v.value.trim(); if (!v) return; run(() => opsUpdate('fuel_dips', { id: x.id }, { explanation: v }), 'Explanation saved.') }}>
              <input name="v" className="form-input py-1 text-xs" aria-label="Explain the gap" placeholder="Explain the gap" /><button className="btn-outline py-1 px-2 text-xs">Save</button></form> : '—')}</td></tr>)}
        </Table>}
      <h3 className="font-bold text-navy">Deliveries</h3>
      {del.rows.length === 0 ? <p className="text-sm text-gray-600">No deliveries recorded.</p> :
        <Table head={['Date', 'Supplier', { l: 'Litres', r: 1 }, { l: 'Price/L', r: 1 }, { l: 'Total', r: 1 }, 'Dip before → after']}>
          {del.rows.map(x => <tr key={x.id} className="border-t"><td className="p-2"><DateText iso={x.date} /></td><td className="p-2">{x.supplier}</td><td className="p-2 text-right">{fmt(x.litres)}</td>
            <td className="p-2 text-right">{money(x.price_per_litre)}</td><td className="p-2 text-right font-semibold">{money(x.total)}</td><td className="p-2">{fmt(x.dip_before_l)} → {fmt(x.dip_after_l)}</td></tr>)}
        </Table>}
      <h3 className="font-bold text-navy">Fuel log</h3>
      <PeriodFilter id="fl" from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <SummaryCards items={[
        { label: 'Litres issued', value: `${fmt(sumBy(fuelShown, 'litres'), 0)} L`, sub: `${fuelShown.length} fuellings` },
        { label: 'Fuel cost', value: money(sumBy(fuelShown, 'cost')) },
        { label: 'Paid by the mine', value: `${fmt(sumBy(fuelShown.filter(x => fuelPaidBy(x) === 'Mine'), 'litres'), 0)} L` },
        { label: 'Paid by contractors', value: `${fmt(sumBy(fuelShown.filter(x => fuelPaidBy(x) === 'Contractor'), 'litres'), 0)} L` },
      ]} />
      {fuelShown.length === 0 ? <EmptyState title={iss.rows.length ? 'No fuellings in these dates' : 'No fuellings yet'} description="Record every fuelling: litres, price per litre, and who paid for the fuel." /> :
        <Table rows={fuelShown} cardFoot={`Total: ${fmt(sumBy(fuelShown, 'litres'))} L · ${money(sumBy(fuelShown, 'cost'))}`}
          cards={x => ({ title: <><DateText iso={x.date} /> · {x.equipment_id}</>, sub: [byId[x.equipment_id]?.type, contractorOf(byId[x.equipment_id])].filter(Boolean).join(' · '), value: `${fmt(x.litres)} L`,
            lines: [['Fuel cost', x.cost ? money(x.cost) : null], ['Paid by', fuelPaidBy(x)], ['Meter', x.meter_reading ? fmt(x.meter_reading) : null], ['Fuelled by', x.fuelled_by], ['Notes', x.source_log_id ? 'From hour log' : x.notes]] })}
          exportName="fuel-log" head={['Date', 'Equipment ID', 'Type', 'Contractor / owner', { l: 'Litres issued', r: 1 }, { l: 'Price per litre', r: 1 }, { l: 'Fuel cost', r: 1 }, 'Fuel paid by',
          { l: 'Hour meter / odometer', r: 1 }, 'Fuelled by', 'Notes']}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={4}>TOTALS</td><td className="p-2 text-right">{fmt(sumBy(fuelShown, 'litres'))}</td><td />
            <td className="p-2 text-right">{money(sumBy(fuelShown, 'cost'))}</td><td colSpan={4} /></tr></tfoot>}>
          {fuelShown.map(x => { const m = byId[x.equipment_id]; return <tr key={x.id} className="border-t"><td className="p-2"><DateText iso={x.date} /></td><td className="p-2">{x.equipment_id}</td>
            <td className="p-2">{m?.type || '—'}</td><td className="p-2">{contractorOf(m)}</td>
            <td className="p-2 text-right">{fmt(x.litres)}</td><td className="p-2 text-right">{x.price_per_litre != null ? money(x.price_per_litre) : '—'}</td><td className="p-2 text-right font-semibold">{money(x.cost)}</td>
            <td className="p-2">{fuelPaidBy(x)}</td><td className="p-2 text-right">{fmt(x.meter_reading)}</td><td className="p-2">{x.fuelled_by || '—'}</td>
            <td className="p-2 text-xs">{x.source_log_id ? 'From hour log' : x.notes || ''}</td></tr> })}
        </Table>}
    </div>
  )
}
