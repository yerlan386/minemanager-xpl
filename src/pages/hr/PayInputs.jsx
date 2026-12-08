// Payroll inputs per person per month from APPROVED attendance only, plus allowances
// and deductions (HR enters with a reason, Finance approves). Final pay and tax are
// calculated outside the app; this is the checked export.
import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Download, Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { LoadingRecords, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, num } from '../fleet/common'
import { useMoneyRole, usd, sameName, downloadCsv, CURRENCIES } from '../finance/common'

/** "December 2026" with a space, never "December2026". */
export const monthLabel = m => format(parseISO(`${m}-01`), 'MMMM yyyy')

export default function PayInputs() {
  const { name, isManager, isFinance, user } = useMoneyRole()
  const canEnter = isManager || user?.role === 'HR'
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [rows, setRows] = useState(null); const [n, setN] = useState(null)
  const emps = useRows('employees', { order: 'name', ascending: true, select: 'id,name,status' })
  const adj = useRows('pay_adjustments', { order: 'created_at' })
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const load = () => { setRows(null); opsRpc('payroll_inputs', { p_month: `${month}-01` }).then(r => setRows(r || [])).catch(e => { setErr(e.message); setRows([]) }) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [month])
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); adj.reload(); load() } catch (e) { setErr(e.message) } }
  const monthAdj = (adj.rows || []).filter(a => a.month === `${month}-01`)
  const unapproved = (rows || []).reduce((s, r) => s + Number(r.unapproved_days || 0), 0)

  function exportCsv() {
    downloadCsv(`njeni-pay-inputs-${month}.csv`, rows.map(r => ({ period: monthLabel(month), employee_id: r.employee_id, name: r.name, job_title: r.job_title,
      days_worked: r.days_present, paid_days: r.paid_days, leave_days: r.leave_days, sick_days: r.sick_days, travel_days: r.travel_days, home_days: r.home_days,
      public_holidays: r.holidays, absent_days: r.absent_days, unpaid_days: r.unpaid_days, hours: r.hours, overtime_hours: r.overtime_hours,
      allowances_usd: r.allowances_usd, deductions_usd: r.deductions_usd, currency: r.currency,
      adjustments: monthAdj.filter(a => a.employee_id === r.employee_id && a.status === 'Approved').map(a => `${a.kind} ${a.description} ${a.currency} ${a.amount}${a.exchange_rate ? ` @ ${a.exchange_rate}` : ''}`).join('; ') })))
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Month" type="month" value={month} onChange={e => setMonth(e.target.value)} />
        <button className="btn-outline gap-1.5 text-sm mb-1" disabled={!rows?.length} onClick={exportCsv}><Download size={16} /> Export {monthLabel(month)} (CSV)</button>
        <p className="text-xs text-gray-600 mb-2 flex-1">Only approved attendance counts. Final pay and tax are calculated outside the app.</p>
      </div>
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {unapproved > 0 && <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{unapproved} attendance day(s) in {monthLabel(month)} are not approved yet and are left out. Approve them in Attendance.</div>}
      {rows === null ? <LoadingRecords /> : (
        <Table head={['Person', { l: 'Worked', r: 1 }, { l: 'Paid days', r: 1 }, { l: 'Leave', r: 1 }, { l: 'Sick', r: 1 }, { l: 'Absent', r: 1 }, { l: 'Hours', r: 1 }, { l: 'Overtime', r: 1 }, { l: 'Allowances', r: 1 }, { l: 'Deductions', r: 1 }]}>
          {rows.map(r => <tr key={r.employee_id} className="border-t">
            <td className="p-2"><p className="font-semibold">{r.name}</p><p className="text-xs text-gray-500">{r.job_title}</p></td>
            <td className="p-2 text-right">{r.days_present}</td><td className="p-2 text-right font-semibold">{r.paid_days}</td>
            <td className="p-2 text-right">{r.leave_days}</td><td className="p-2 text-right">{r.sick_days}</td>
            <td className={`p-2 text-right ${r.absent_days ? 'text-red-700' : ''}`}>{r.absent_days + r.unpaid_days}</td>
            <td className="p-2 text-right">{r.hours}</td><td className="p-2 text-right">{r.overtime_hours}</td>
            <td className="p-2 text-right">{usd(r.allowances_usd)}</td><td className="p-2 text-right">{usd(r.deductions_usd)}</td>
          </tr>)}
        </Table>)}

      <section className="space-y-2">
        <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Allowances and deductions · {monthLabel(month)}</h3>
          {canEnter && !n && <button className="btn-outline gap-1.5 text-sm" onClick={() => setN({ employee_id: '', kind: 'Allowance', description: '', currency: 'USD', amount: '', exchange_rate: '', reason: '' })}><Plus size={16} /> Add</button>}</div>
        {n && <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          <Select label="Person" required placeholder="Pick person" options={(emps.rows || []).map(e => ({ value: e.id, label: e.name }))} value={n.employee_id} onChange={e => setN(p => ({ ...p, employee_id: e.target.value }))} />
          <Select label="Kind" options={['Allowance', 'Deduction']} value={n.kind} onChange={e => setN(p => ({ ...p, kind: e.target.value }))} />
          <Input label="Description" required value={n.description} onChange={e => setN(p => ({ ...p, description: e.target.value }))} />
          <Select label="Currency" options={CURRENCIES} value={n.currency} onChange={e => setN(p => ({ ...p, currency: e.target.value }))} />
          <NumberInput label="Amount" required value={n.amount} onChange={e => setN(p => ({ ...p, amount: e.target.value }))} />
          {n.currency !== 'USD' && <NumberInput label={`Rate (${n.currency} per 1 USD)`} required value={n.exchange_rate} onChange={e => setN(p => ({ ...p, exchange_rate: e.target.value }))} />}
          <Input label="Reason (Finance sees this)" required value={n.reason} onChange={e => setN(p => ({ ...p, reason: e.target.value }))} />
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => {
            if (!n.employee_id || !n.description.trim() || !(num(n.amount) > 0) || !n.reason.trim()) { setErr('Person, description, an amount above zero and a reason are required.'); return }
            if (n.currency !== 'USD' && !(num(n.exchange_rate) > 0)) { setErr('Give the exchange rate.'); return }
            run(async () => { await opsInsert('pay_adjustments', { employee_id: n.employee_id, month: `${month}-01`, kind: n.kind, description: n.description.trim(), currency: n.currency, amount: num(n.amount), exchange_rate: n.currency === 'USD' ? null : num(n.exchange_rate), reason: n.reason.trim() }); setN(null) }, 'Saved. Finance approves it before it counts.')
          }}>Save</button><button className="btn-outline" onClick={() => setN(null)}>Cancel</button></div>
        </div>}
        {adj.rows === null ? <LoadingRecords /> : monthAdj.length === 0 ? <p className="text-sm text-gray-600">None this month.</p> : (
          <Table head={['Person', 'Item', { l: 'USD', r: 1 }, 'Reason', 'Status', '']}>
            {monthAdj.map(a => <tr key={a.id} className="border-t">
              <td className="p-2">{((emps.rows || []).find(e => e.id === a.employee_id) || {}).name}</td>
              <td className="p-2">{a.kind}: {a.description}{a.currency !== 'USD' && <span className="text-xs text-gray-500"> ({a.currency} {a.amount} @ {a.exchange_rate})</span>}</td>
              <td className="p-2 text-right">{usd(a.amount_usd)}</td><td className="p-2">{a.reason}<p className="text-xs text-gray-500">by {a.entered_by}</p></td>
              <td className="p-2"><Badge color={{ Approved: 'green', Rejected: 'red' }[a.status] || 'amber'}>{a.status}</Badge></td>
              <td className="p-2">{a.status === 'Requested' && isFinance && !sameName(a.entered_by, name) && <div className="flex gap-1">
                <button className="btn-primary text-xs py-1" onClick={() => run(() => opsUpdate('pay_adjustments', { id: a.id }, { status: 'Approved' }), 'Approved.')}>Approve</button>
                <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('pay_adjustments', { id: a.id }, { status: 'Rejected' }), 'Rejected.')}>Reject</button></div>}</td>
            </tr>)}
          </Table>)}
      </section>
    </div>
  )
}
