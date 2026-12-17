// Payments, Contractor pivots and Summary - the money sheets of the Njeni Equipment Tracker.
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { DateText } from '../../components/ui/DateText'
import { opsInsert } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { useFleetRole, ErrorBox, fmt, money, num, Table } from './common'
import { Hire } from './HireFuel'
import { PAYMENT_METHODS, contractorPivots, contractorOf, fuelPaidBy, typeGroup, sumBy, inRange } from './tracker'

const blankPay = () => ({ date: today(), contractor: '', invoice_no: '', period_covered: '', description: '', amount_invoiced: '', amount_paid: '', method: 'Bank transfer', notes: '' })

export function validatePayment(p) {
  const e = {}
  if (!p.date) e.date = 'Date is required.'; else if (p.date > today()) e.date = 'Date cannot be in the future.'
  if (!p.contractor.trim()) e.contractor = 'Contractor is required. Type the name exactly as on the machine register.'
  for (const k of ['amount_invoiced', 'amount_paid']) if (p[k] !== '' && Number(p[k]) < 0) e[k] = 'Cannot be negative.'
  if (p.amount_invoiced === '' && p.amount_paid === '') e.amount_invoiced = 'Enter the amount invoiced, the amount paid, or both.'
  return e
}

function RangeFilter({ from, to, setFrom, setTo, note }) {
  return (
    <PeriodFilter id="rf" from={from} to={to} setFrom={setFrom} setTo={setTo} allowAll>
      {note && <p className="text-xs text-gray-600 col-span-2 self-center">{note}</p>}
    </PeriodFilter>
  )
}

export function Payments() {
  const { isManager, isFinance } = useFleetRole()
  const canPay = isManager || isFinance
  const pay = useRows('contractor_payments', { order: 'date' })
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const con = useRows('contractors', { order: 'company', ascending: true })
  const [f, setF] = useState(null); const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [who, setWho] = useState('')
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const names = useMemo(() => [...new Set([...(con.rows || []).map(c => c.company), ...(eq.rows || []).filter(m => m.ownership === 'Hired').map(contractorOf), ...(pay.rows || []).map(p => p.contractor)])].sort(), [con.rows, eq.rows, pay.rows])

  async function save() {
    const e = validatePayment(f); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('contractor_payments', { date: f.date, contractor: f.contractor.trim(), invoice_no: f.invoice_no.trim() || null, period_covered: f.period_covered.trim() || null,
        description: f.description.trim() || null, amount_invoiced: num(f.amount_invoiced) ?? 0, amount_paid: num(f.amount_paid) ?? 0, method: f.method || null, notes: f.notes.trim() || null })
      setOk('Payment line saved.'); setF(null); pay.reload()
    } catch (x) { setErr(x.message) }
  }

  if (pay.rows === null) return <LoadingRecords />
  const shown = pay.rows.filter(p => !who || p.contractor === who)
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SuccessBanner>{ok}</SuccessBanner>
        {pay.err && <LoadError message={pay.err} onRetry={pay.reload} />}
        <div className="flex items-center gap-2"><h3 className="font-bold text-navy flex-1">Payments to contractors</h3>
          {canPay && !f && <button onClick={() => { setF(blankPay()); setErrs({}) }} className="btn-primary gap-1.5 text-sm"><Plus size={16} /> Add invoice or payment</button>}</div>
        <p className="text-sm text-gray-600">One row per invoice or payment. Contractor pivots adds these up per contractor.</p>
        {f && <div className="card space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Input label="Contractor / provider" required list="pay-names" value={f.contractor} onChange={set('contractor')} error={errs.contractor} />
            <datalist id="pay-names">{names.map(x => <option key={x} value={x} />)}</datalist>
            <Input label="Invoice no." value={f.invoice_no} onChange={set('invoice_no')} />
            <Input label="Period covered" value={f.period_covered} onChange={set('period_covered')} placeholder="e.g. 24-30 Nov" />
            <Input label="Used for / what it covers" value={f.description} onChange={set('description')} />
            <NumberInput label="Amount invoiced" prefix="$" value={f.amount_invoiced} onChange={set('amount_invoiced')} error={errs.amount_invoiced} />
            <NumberInput label="Amount paid" prefix="$" value={f.amount_paid} onChange={set('amount_paid')} error={errs.amount_paid} />
            <Select label="How paid" options={PAYMENT_METHODS} value={f.method} onChange={set('method')} />
            <Input label="Notes" value={f.notes} onChange={set('notes')} />
          </div>
          <div className="bg-slate rounded-xl p-3 text-sm" aria-live="polite"><p className="text-gray-600">Balance on invoice</p>
            <p className="text-lg font-bold text-navy">{money(Number(f.amount_invoiced || 0) - Number(f.amount_paid || 0))}</p></div>
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save</button><button onClick={() => setF(null)} className="btn-cancel">Cancel</button></div>
        </div>}
        {!f && <ErrorBox>{err}</ErrorBox>}
        <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3"><div><label htmlFor="pay-who" className="form-label">Contractor</label>
          <select id="pay-who" className="form-select" value={who} onChange={e => setWho(e.target.value)}><option value="">All</option>{names.map(x => <option key={x}>{x}</option>)}</select></div></div>
        {shown.length === 0 ? <EmptyState title="No invoices or payments yet" /> : (
          <Table rows={shown} cardFoot={`Invoiced ${money(sumBy(shown, 'amount_invoiced'))} · paid ${money(sumBy(shown, 'amount_paid'))}`}
            cards={p => ({ title: p.contractor, sub: <><DateText iso={p.date} />{p.invoice_no ? ` · ${p.invoice_no}` : ''}</>, value: money(p.amount_paid),
              lines: [['Invoiced', money(p.amount_invoiced)], ['Balance', money(Number(p.amount_invoiced || 0) - Number(p.amount_paid || 0))], ['Period', p.period_covered], ['Used for', p.description], ['How paid', p.method], ['Notes', p.notes]] })}
            exportName="contractor-payments" head={['Date', 'Contractor / provider', 'Invoice no.', 'Period covered', 'Used for', { l: 'Invoiced', r: 1 }, { l: 'Paid', r: 1 }, { l: 'Balance on invoice', r: 1 }, 'How paid', 'Notes']}
            foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={5}>TOTALS</td>
              <td className="p-2 text-right">{money(sumBy(shown, 'amount_invoiced'))}</td><td className="p-2 text-right">{money(sumBy(shown, 'amount_paid'))}</td>
              <td className="p-2 text-right">{money(sumBy(shown, 'amount_invoiced') - sumBy(shown, 'amount_paid'))}</td><td colSpan={2} /></tr></tfoot>}>
            {shown.map(p => <tr key={p.id} className="border-t">
              <td className="p-2"><DateText iso={p.date} /></td><td className="p-2 font-semibold">{p.contractor}</td><td className="p-2">{p.invoice_no || '—'}</td>
              <td className="p-2">{p.period_covered || '—'}</td><td className="p-2 text-xs">{p.description || '—'}</td>
              <td className="p-2 text-right">{money(p.amount_invoiced)}</td><td className="p-2 text-right">{money(p.amount_paid)}</td>
              <td className="p-2 text-right font-semibold">{money(Number(p.amount_invoiced || 0) - Number(p.amount_paid || 0))}</td><td className="p-2">{p.method || '—'}</td><td className="p-2 text-xs">{p.notes || ''}</td></tr>)}
          </Table>)}
      </section>
      <section className="space-y-3">
        <p className="text-sm text-gray-600 border-t pt-4">Hire invoices below are checked against the hours logged for one machine. Record each invoice once: here as a hire invoice, or above as a payment line.</p>
        <Hire part="invoices" />
      </section>
    </div>
  )
}

function useTrackerData() {
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const fuel = useRows('fuel_log', { order: 'date' })
  const pay = useRows('contractor_payments', { order: 'date' })
  const inv = useRows('hire_invoices', { order: 'created_at' })
  const con = useRows('contractors', { order: 'company', ascending: true })
  const all = [eq, logs, fuel, pay, inv, con]
  return { eq, logs, fuel, pay, inv, con, loading: all.some(t => t.rows === null), err: all.find(t => t.err)?.err }
}

export function ContractorPivots() {
  const t = useTrackerData()
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const rows = useMemo(() => {
    if (t.loading) return []
    const r = inRange(from, to)
    return contractorPivots({ machines: t.eq.rows, logs: t.logs.rows.filter(r), fuel: t.fuel.rows.filter(r), payments: t.pay.rows.filter(r),
      invoices: t.inv.rows.filter(i => (!from || i.period_to >= from) && (!to || i.period_from <= to)), contractors: t.con.rows })
  }, [t.loading, t.eq.rows, t.logs.rows, t.fuel.rows, t.pay.rows, t.inv.rows, t.con.rows, from, to])
  if (t.loading) return <LoadingRecords />
  const tot = k => sumBy(rows, k)
  const td = (v, isMoney = true) => <td className="p-2 text-right">{isMoney ? money(v) : fmt(v)}</td>
  return (
    <div className="space-y-5">
      {t.err && <LoadError message={t.err} />}
      <RangeFilter from={from} to={to} setFrom={setFrom} setTo={setTo} note={!from && !to ? 'Showing all dates in the logs.' : null} />
      <section className="space-y-2">
        <h3 className="font-bold text-navy">Pivot 1 - Hire cost by contractor and machine type (from the hour log)</h3>
        <p className="text-sm text-gray-600">Excavators and front end loaders are paid per hour - one rate for day hours, another for night hours. Tippers are paid per shift.</p>
        <Table exportName="pivot-1-hire" head={['Contractor', { l: 'Excavator cost', r: 1 }, { l: 'Loader cost', r: 1 }, { l: 'Tipper cost', r: 1 }, { l: 'Other cost', r: 1 }, { l: 'Total hire cost', r: 1 },
          { l: 'Day hours', r: 1 }, { l: 'Night hours', r: 1 }, { l: 'Shifts', r: 1 }, { l: 'Downtime hours', r: 1 }]}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2">TOTALS</td>{td(tot('Excavator'))}{td(tot('Loader'))}{td(tot('Tipper'))}{td(tot('Other'))}{td(tot('hire'))}
            {td(tot('day'), false)}{td(tot('night'), false)}{td(tot('shifts'), false)}{td(tot('downtime'), false)}</tr></tfoot>}>
          {rows.map(r => <tr key={r.name} className="border-t"><td className="p-2 font-semibold">{r.name}</td>{td(r.Excavator)}{td(r.Loader)}{td(r.Tipper)}{td(r.Other)}
            <td className="p-2 text-right font-semibold">{money(r.hire)}</td>{td(r.day, false)}{td(r.night, false)}{td(r.shifts, false)}{td(r.downtime, false)}</tr>)}
        </Table>
      </section>
      <section className="space-y-2">
        <h3 className="font-bold text-navy">Pivot 2 - Fuel by contractor (from the fuel log)</h3>
        <p className="text-sm text-gray-600">Fuel the mine paid for is added to that contractor's account in Pivot 3. Fuel the contractor paid for is shown here for the record only.</p>
        <Table exportName="pivot-2-fuel" head={['Contractor', { l: 'Fuel used (L)', r: 1 }, { l: 'Total fuel cost', r: 1 }, { l: 'Litres - paid by mine', r: 1 }, { l: 'Fuel cost - paid by mine', r: 1 },
          { l: 'Litres - paid by contractor', r: 1 }, { l: 'Fuel cost - paid by contractor', r: 1 }, { l: 'Avg price per litre', r: 1 }, { l: 'Fuellings', r: 1 }]}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2">TOTALS</td>{td(tot('litres'), false)}{td(tot('fuelCost'))}{td(tot('mineL'), false)}{td(tot('mineCost'))}
            {td(tot('conL'), false)}{td(tot('conCost'))}<td className="p-2 text-right">{tot('litres') > 0 ? money(tot('fuelCost') / tot('litres')) : '—'}</td>{td(tot('fuellings'), false)}</tr></tfoot>}>
          {rows.map(r => <tr key={r.name} className="border-t"><td className="p-2 font-semibold">{r.name}</td>{td(r.litres, false)}{td(r.fuelCost)}{td(r.mineL, false)}{td(r.mineCost)}
            {td(r.conL, false)}{td(r.conCost)}<td className="p-2 text-right">{r.avgPrice === null ? '—' : money(r.avgPrice)}</td>{td(r.fuellings, false)}</tr>)}
        </Table>
      </section>
      <section className="space-y-2">
        <h3 className="font-bold text-navy">Pivot 3 - Money by contractor: accrued, invoiced and paid</h3>
        <p className="text-sm text-gray-600">Total accrued = total hire cost (Pivot 1) + fuel supplied by the mine (Pivot 2). Balance outstanding = total accrued - paid.</p>
        <Table exportName="pivot-3-money" head={['Contractor', { l: 'Total hire cost', r: 1 }, { l: 'Fuel supplied by mine', r: 1 }, { l: 'Total accrued', r: 1 }, { l: 'Invoiced', r: 1 },
          { l: 'Paid', r: 1 }, { l: 'Accrued, not yet invoiced', r: 1 }, { l: 'Invoiced, not yet paid', r: 1 }, { l: 'Balance outstanding', r: 1 }]}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2">TOTALS</td>{td(tot('hire'))}{td(tot('mineCost'))}{td(tot('accrued'))}{td(tot('invoiced'))}{td(tot('paid'))}
            {td(tot('notInvoiced'))}{td(tot('notPaid'))}{td(tot('outstanding'))}</tr></tfoot>}>
          {rows.map(r => <tr key={r.name} className="border-t"><td className="p-2 font-semibold">{r.name}</td>{td(r.hire)}{td(r.mineCost)}{td(r.accrued)}{td(r.invoiced)}{td(r.paid)}
            {td(r.notInvoiced)}{td(r.notPaid)}<td className={`p-2 text-right font-semibold ${r.outstanding > 0.005 ? 'text-red-700' : ''}`}>{money(r.outstanding)}</td></tr>)}
        </Table>
        <p className="text-xs text-gray-600">Accrued, not yet invoiced = total accrued - invoiced. Invoiced, not yet paid = invoiced - paid. Invoiced and paid count the payment lines and the hire invoices. Contractor names must match exactly across the register and the payments, or one contractor shows as two rows.</p>
      </section>
      <section className="space-y-2 border-t pt-4">
        <Hire part="contractors" />
      </section>
    </div>
  )
}

export function Summary() {
  const t = useTrackerData()
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  if (t.loading) return <LoadingRecords />
  const r = inRange(from, to)
  const logs = t.logs.rows.filter(r); const fuel = t.fuel.rows.filter(r); const pay = t.pay.rows.filter(r)
  const inv = t.inv.rows.filter(i => (!from || i.period_to >= from) && (!to || i.period_from <= to))
  const piv = contractorPivots({ machines: t.eq.rows, logs, fuel, payments: pay, invoices: inv, contractors: t.con.rows })
  const byId = Object.fromEntries(t.eq.rows.map(m => [m.id, m]))
  const fuelCost = sumBy(fuel, 'cost')
  const mineFuel = fuel.filter(f => fuelPaidBy(f) === 'Mine').reduce((s, f) => s + Number(f.cost || 0), 0)
  const invoiced = sumBy(piv, 'invoiced'); const paid = sumBy(piv, 'paid')
  const big = [
    ['Total equipment hire cost (hour log)', money(sumBy(logs, 'expected_cost'))],
    ['Total fuel used (litres)', `${fmt(sumBy(fuel, 'litres'))} L`],
    ['Total fuel cost - all fuel (fuel log)', money(fuelCost)],
    ['   of which: fuel paid for by the mine', money(mineFuel)],
    ['   of which: fuel paid for by contractors', money(fuelCost - mineFuel)],
    ['Total accrued (hire + fuel supplied by mine)', money(sumBy(piv, 'accrued'))],
    ['Total invoiced by contractors', money(invoiced)],
    ['Total actually paid to contractors', money(paid)],
    ['Balance still owing on invoices (invoiced - paid)', money(invoiced - paid)],
    ['Accrued, not yet invoiced', money(sumBy(piv, 'notInvoiced'))],
    ['Balance outstanding - accrued minus paid', money(sumBy(piv, 'outstanding'))],
  ]
  const groups = ['Excavator', 'Loader', 'Tipper', 'Other'].map(g => {
    const l = logs.filter(x => typeGroup(byId[x.equipment_id]?.type) === g)
    return { g, day: sumBy(l.filter(x => x.shift !== 'Night'), 'hours_worked'), night: sumBy(l.filter(x => x.shift === 'Night'), 'hours_worked'), shifts: sumBy(l, 'shifts'), cost: sumBy(l, 'expected_cost') }
  })
  const label = { Excavator: 'Excavator', Loader: 'Front End Loader', Tipper: 'Tipper', Other: 'Other machines' }
  return (
    <div className="space-y-5">
      {t.err && <LoadError message={t.err} />}
      <RangeFilter from={from} to={to} setFrom={setFrom} setTo={setTo} note={!from && !to ? 'The big picture - all dates in the logs.' : null} />
      <div className="card p-0 overflow-hidden"><table className="w-full text-sm"><tbody>
        {big.map(([k, v], i) => <tr key={k} className={`border-t first:border-t-0 ${i === 5 || i === 10 ? 'font-semibold bg-slate' : ''}`}><td className="p-2 whitespace-pre">{k}</td><td className="p-2 text-right font-semibold">{v}</td></tr>)}
      </tbody></table></div>
      <section className="space-y-2">
        <h3 className="font-bold text-navy">Hire cost by machine type (hour log)</h3>
        <Table exportName="hire-by-type" head={['Machine type', { l: 'Day hours', r: 1 }, { l: 'Night hours', r: 1 }, { l: 'Shifts', r: 1 }, { l: 'Hire cost', r: 1 }]}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2">Total</td><td className="p-2 text-right">{fmt(sumBy(groups, 'day'))}</td><td className="p-2 text-right">{fmt(sumBy(groups, 'night'))}</td>
            <td className="p-2 text-right">{fmt(sumBy(groups, 'shifts'))}</td><td className="p-2 text-right">{money(sumBy(groups, 'cost'))}</td></tr></tfoot>}>
          {groups.map(x => <tr key={x.g} className="border-t"><td className="p-2">{label[x.g]}</td><td className="p-2 text-right">{fmt(x.day)}</td><td className="p-2 text-right">{fmt(x.night)}</td>
            <td className="p-2 text-right">{fmt(x.shifts)}</td><td className="p-2 text-right font-semibold">{money(x.cost)}</td></tr>)}
        </Table>
      </section>
      <p className="text-xs text-gray-600">Per-contractor detail is on the Contractors tab: hire by machine type, fuel, and money (accrued, invoiced, paid and balances).</p>
    </div>
  )
}
