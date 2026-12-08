import { useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Plus } from 'lucide-react'
import { useLocalData } from '../../hooks/useLocalData'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { rules, assertValid, friendlyError } from '../../lib/validate'
import { Badge } from '../../components/ui/Badge'
import { Modal } from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

// Mirrors the "Njeni equipment tracker" workbook: Equipment & Rates (register),
// Daily Log (hours / shifts x rates = cost) and Payments to Contractors.

const money = n => '$' + (Math.round((n || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const today = () => format(new Date(), 'yyyy-MM-dd')
const num = v => (v === '' || v == null ? 0 : Number(v))

const REG_EMPTY = { id: '', type: 'Excavator', description: '', reg_no: '', ownership: 'Hired', contractor: '', paid_per: 'Hour',
  day_rate: '', night_rate: '', shift_rate: '', fuel_by: 'Mine', status: 'Active', notes: '' }
const PAY_EMPTY = () => ({ date: today(), contractor: '', invoice_no: '', period_covered: '', description: '',
  amount_invoiced: '', amount_paid: '', method: '', notes: '' })

export const logCost = r => num(r.day_hours) * num(r.day_rate) + num(r.night_hours) * num(r.night_rate) + num(r.shifts) * num(r.shift_rate)

export function useEquipmentList() {
  const { rows } = useLocalData('equipment')
  return rows.slice().sort((a, b) => a.id.localeCompare(b.id))
}

export default function EquipmentTracker({ tab }) {
  const { user } = useAuth()
  const canWriteOps = can(user, 'maintenance')          // Manager, Engineer (+ legacy admins)
  const canWritePay = can(user, 'procurement')          // Manager, Finance
  const { rows: register, upsert: upsertReg } = useLocalData('equipment')
  const { rows: log, upsert: upsertLog } = useLocalData('equipment_daily_log')
  const { rows: pays, upsert: upsertPay } = useLocalData('contractor_payments')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))

  const eqs = register.slice().sort((a, b) => a.id.localeCompare(b.id))
  const eqById = id => eqs.find(e => e.id === id)
  const set = f => e => setForm(p => ({ ...p, [f]: e.target.value }))

  const months = useMemo(() => {
    const s = new Set([format(new Date(), 'yyyy-MM'), ...log.map(r => r.date?.slice(0, 7))])
    return [...s].filter(Boolean).sort().reverse()
  }, [log])
  const monthLog = log.filter(r => r.date?.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date) || a.equipment_id.localeCompare(b.equipment_id))
  const byContractor = useMemo(() => {
    const m = {}
    log.forEach(r => { const c = eqById(r.equipment_id)?.contractor || '—'; (m[c] ||= { hire: 0, invoiced: 0, paid: 0 }).hire += logCost(r) })
    pays.forEach(p => { const c = p.contractor || '—'; (m[c] ||= { hire: 0, invoiced: 0, paid: 0 }); m[c].invoiced += num(p.amount_invoiced); m[c].paid += num(p.amount_paid) })
    return Object.entries(m).sort()
  }, [log, pays, register])

  function open(kind, current) {
    setErr('')
    if (kind === 'register') setForm(current ? { ...current, _existing: true } : { ...REG_EMPTY })
    if (kind === 'log') setForm(current ? { ...current } : { date: today(), equipment_id: '', day_hours: '', night_hours: '', shifts: '', downtime_hours: '', work_done: '', notes: '' })
    if (kind === 'payments') setForm(current ? { ...current } : PAY_EMPTY())
    setModal(kind)
  }

  function pickEquipment(e) {
    const eq = eqById(e.target.value)
    setForm(p => ({ ...p, equipment_id: e.target.value,
      day_rate: p.id ? p.day_rate : eq?.day_rate ?? 0, night_rate: p.id ? p.night_rate : eq?.night_rate ?? 0, shift_rate: p.id ? p.shift_rate : eq?.shift_rate ?? 0 }))
  }

  async function save() {
    setSaving(true); setErr('')
    try {
      if (modal === 'register') {
        if (!form.id?.trim()) throw new Error('Equipment ID is required (e.g. EX-01)')
        assertValid(form, { day_rate: [rules.nonNegative('Day rate')], night_rate: [rules.nonNegative('Night rate')], shift_rate: [rules.nonNegative('Shift rate')] })
        const { _existing, created_at, ...rec } = form
        await upsertReg({ ...rec, id: rec.id.trim(), day_rate: num(rec.day_rate), night_rate: num(rec.night_rate), shift_rate: num(rec.shift_rate) })
      } else if (modal === 'log') {
        if (!form.equipment_id) throw new Error('Pick a machine')
        assertValid(form, {
          date: [rules.required('Date'), rules.notFuture('Date')],
          day_hours: [rules.hoursInDay('Day hours')], night_hours: [rules.hoursInDay('Night hours')],
          shifts: [rules.nonNegative('Shifts')], downtime_hours: [rules.hoursInDay('Downtime hours')],
        })
        const worked = (+form.day_hours || 0) + (+form.night_hours || 0)
        if (worked > 24) throw new Error(`Day hours plus night hours cannot be more than 24 (now ${worked}).`)
        if (worked + (+form.downtime_hours || 0) > 24) throw new Error('Hours worked plus downtime cannot be more than 24 in one day.')
        const { cost, created_at, ...rec } = form
        const dup = log.find(r => r.date === rec.date && r.equipment_id === rec.equipment_id && r.id !== rec.id)
        await upsertLog({ ...rec, id: rec.id || dup?.id || crypto.randomUUID(), day_hours: num(rec.day_hours), night_hours: num(rec.night_hours), shifts: num(rec.shifts),
          downtime_hours: num(rec.downtime_hours), day_rate: num(rec.day_rate), night_rate: num(rec.night_rate), shift_rate: num(rec.shift_rate) })
      } else {
        assertValid(form, { amount_invoiced: [rules.nonNegative('Amount invoiced')], amount_paid: [rules.nonNegative('Amount paid')], date: [rules.notFuture('Date')] })
        const { balance, created_at, ...rec } = form
        await upsertPay({ ...rec, id: rec.id || crypto.randomUUID(), amount_invoiced: num(rec.amount_invoiced), amount_paid: num(rec.amount_paid) })
      }
      setModal(null)
    } catch (e) { setErr(friendlyError(e)) }
    setSaving(false)
  }

  const canAdd = tab === 'payments' ? canWritePay : canWriteOps

  return (
    <div className="space-y-3">
      {tab === 'daily' && (
        <select className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
          {months.map(m => <option key={m} value={m}>{format(parseISO(m + '-01'), 'MMMM yyyy')}</option>)}
        </select>
      )}
      {tab === 'daily' && (
        <div className="card flex justify-between text-sm">
          <span className="text-gray-600">Hire cost this month</span>
          <strong className="text-navy">{money(monthLog.reduce((s, r) => s + logCost(r), 0))}</strong>
        </div>
      )}

      {canAdd && (
        <button onClick={() => open(tab === 'daily' ? 'log' : tab)} className="btn-primary w-full gap-2">
          <Plus size={18} /> {tab === 'register' ? 'Add machine' : tab === 'daily' ? 'Log a machine-day' : 'Add invoice / payment'}
        </button>
      )}

      {tab === 'register' && eqs.map(e => (
        <button key={e.id} onClick={() => canWriteOps && open('register', e)} className="card w-full text-left">
          <div className="flex justify-between items-start">
            <div>
              <p className="font-semibold text-sm text-navy">{e.id} · {e.description || e.type}</p>
              <p className="text-xs text-gray-500">{e.type} · {e.ownership}{e.contractor ? ` · ${e.contractor}` : ''} · fuel by {e.fuel_by}</p>
            </div>
            <div className="text-right text-xs">
              <Badge color={e.status === 'Active' ? 'green' : 'gray'}>{e.status}</Badge>
              <p className="text-gray-600 mt-1">
                {e.paid_per === 'Shift' ? `${money(e.shift_rate)}/shift` : `${money(e.day_rate)} day · ${money(e.night_rate)} night /${(e.paid_per || 'hour').toLowerCase()}`}
              </p>
            </div>
          </div>
        </button>
      ))}

      {tab === 'daily' && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs">
              <tr><th className="p-2 text-left">Date</th><th className="p-2 text-left">Machine</th><th className="p-2">Day h</th><th className="p-2">Night h</th><th className="p-2">Shifts</th><th className="p-2">Down h</th><th className="p-2 text-right">Cost</th></tr>
            </thead>
            <tbody>
              {monthLog.map(r => (
                <tr key={r.id} onClick={() => canWriteOps && open('log', r)} className="border-t cursor-pointer hover:bg-gray-50">
                  <td className="p-2">{format(parseISO(r.date), 'd MMM')}</td>
                  <td className="p-2">{r.equipment_id}<span className="text-xs text-gray-400"> {eqById(r.equipment_id)?.description || ''}</span></td>
                  <td className="p-2 text-center">{num(r.day_hours) || ''}</td>
                  <td className="p-2 text-center">{num(r.night_hours) || ''}</td>
                  <td className="p-2 text-center">{num(r.shifts) || ''}</td>
                  <td className="p-2 text-center">{num(r.downtime_hours) || ''}</td>
                  <td className="p-2 text-right font-semibold">{money(logCost(r))}</td>
                </tr>
              ))}
              {!monthLog.length && <tr><td colSpan={7} className="p-6 text-center text-gray-400">No machine-days logged this month</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payments' && <>
        {byContractor.length > 0 && (
          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs">
                <tr><th className="p-2 text-left">Contractor</th><th className="p-2 text-right">Hire (log)</th><th className="p-2 text-right">Invoiced</th><th className="p-2 text-right">Paid</th><th className="p-2 text-right">Owed</th></tr>
              </thead>
              <tbody>
                {byContractor.map(([c, v]) => (
                  <tr key={c} className="border-t">
                    <td className="p-2">{c}</td><td className="p-2 text-right">{money(v.hire)}</td><td className="p-2 text-right">{money(v.invoiced)}</td>
                    <td className="p-2 text-right">{money(v.paid)}</td><td className="p-2 text-right font-semibold">{money(v.invoiced - v.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pays.slice().sort((a, b) => b.date.localeCompare(a.date)).map(p => (
          <button key={p.id} onClick={() => canWritePay && open('payments', p)} className="card w-full text-left flex justify-between">
            <div>
              <p className="font-semibold text-sm text-navy">{p.contractor}{p.invoice_no ? ` · ${p.invoice_no}` : ''}</p>
              <p className="text-xs text-gray-500">{p.date}{p.period_covered ? ` · ${p.period_covered}` : ''}{p.description ? ` · ${p.description}` : ''}</p>
            </div>
            <div className="text-right text-sm">
              <p className="font-bold text-navy">{money(p.amount_paid)}</p>
              <p className="text-xs text-gray-500">of {money(p.amount_invoiced)}</p>
            </div>
          </button>
        ))}
      </>}

      <Modal open={!!modal} onClose={() => setModal(null)}
        title={modal === 'register' ? 'Machine' : modal === 'log' ? 'Daily log' : 'Contractor invoice / payment'}>
        <div className="space-y-4">
          {modal === 'register' && <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Equipment ID" value={form.id || ''} onChange={set('id')} disabled={form._existing} placeholder="EX-01" required />
              <Select label="Type" value={form.type || ''} onChange={set('type')}
                options={['Excavator', 'Front End Loader', 'Tipper', 'Dozer', 'Grader', 'Water Bowser', 'Generator', 'Pump', 'Plant', 'Vehicle', 'Other']} />
            </div>
            <Input label="Make / model / description" value={form.description || ''} onChange={set('description')} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Reg / serial no." value={form.reg_no || ''} onChange={set('reg_no')} />
              <Select label="Owned or hired" value={form.ownership || 'Hired'} onChange={set('ownership')} options={['Hired', 'Owned']} />
              <Input label="Contractor / owner" value={form.contractor || ''} onChange={set('contractor')} />
              <Select label="Paid per" value={form.paid_per || 'Hour'} onChange={set('paid_per')} options={['Hour', 'Shift', 'Day', 'Month']} />
              <NumberInput label="Day rate" prefix="$" value={form.day_rate ?? ''} onChange={set('day_rate')} step="0.01" />
              <NumberInput label="Night rate" prefix="$" value={form.night_rate ?? ''} onChange={set('night_rate')} step="0.01" />
              <NumberInput label="Shift rate" prefix="$" value={form.shift_rate ?? ''} onChange={set('shift_rate')} step="0.01" />
              <Select label="Fuel provided by" value={form.fuel_by || 'Mine'} onChange={set('fuel_by')} options={['Mine', 'Contractor']} />
              <Select label="Status" value={form.status || 'Active'} onChange={set('status')} options={['Active', 'Standby', 'Off-hired', 'Broken down']} />
            </div>
            <Input label="Notes" value={form.notes || ''} onChange={set('notes')} />
          </>}
          {modal === 'log' && <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Date" type="date" value={form.date || ''} onChange={set('date')} />
              <Select label="Machine" value={form.equipment_id || ''} onChange={pickEquipment} placeholder="Select…"
                options={eqs.map(e => ({ value: e.id, label: `${e.id} ${e.description || e.type}` }))} required />
              <NumberInput label="Day hours" value={form.day_hours ?? ''} onChange={set('day_hours')} step="0.5" min="0" max="24" />
              <NumberInput label="Night hours" value={form.night_hours ?? ''} onChange={set('night_hours')} step="0.5" min="0" max="24" />
              <NumberInput label="Shifts (tippers)" value={form.shifts ?? ''} onChange={set('shifts')} step="0.5" />
              <NumberInput label="Downtime hours" value={form.downtime_hours ?? ''} onChange={set('downtime_hours')} step="0.5" min="0" max="24" />
            </div>
            <Input label="Work done / area" value={form.work_done || ''} onChange={set('work_done')} />
            {form.equipment_id && <p className="text-sm text-gray-600">Rates {money(form.day_rate)} day · {money(form.night_rate)} night · {money(form.shift_rate)} shift → cost <strong>{money(logCost(form))}</strong></p>}
            <Input label="Notes" value={form.notes || ''} onChange={set('notes')} />
          </>}
          {modal === 'payments' && <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Date" type="date" value={form.date || ''} onChange={set('date')} />
              <Input label="Contractor" value={form.contractor || ''} onChange={set('contractor')} list="contractors" required />
              <Input label="Invoice no." value={form.invoice_no || ''} onChange={set('invoice_no')} />
              <Input label="Period covered" value={form.period_covered || ''} onChange={set('period_covered')} />
              <NumberInput label="Amount invoiced" prefix="$" value={form.amount_invoiced ?? ''} onChange={set('amount_invoiced')} step="0.01" />
              <NumberInput label="Amount paid" prefix="$" value={form.amount_paid ?? ''} onChange={set('amount_paid')} step="0.01" />
            </div>
            <datalist id="contractors">{[...new Set(eqs.map(e => e.contractor).filter(Boolean))].map(c => <option key={c} value={c} />)}</datalist>
            <Input label="What it covers" value={form.description || ''} onChange={set('description')} />
            <Input label="How paid" value={form.method || ''} onChange={set('method')} />
          </>}
          {err && <p className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-3 pt-2">
            <button onClick={() => setModal(null)} className="btn-outline flex-1">Cancel</button>
            <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? '…' : 'Save'}</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
