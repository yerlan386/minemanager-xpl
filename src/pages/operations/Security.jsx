import { useMemo, useState } from 'react'
import { format, getDaysInMonth, parseISO } from 'date-fns'
import { Plus, Shield } from 'lucide-react'
import { useLocalData } from '../../hooks/useLocalData'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { rules, assertValid, friendlyError } from '../../lib/validate'
import { Modal } from '../../components/ui/Modal'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { showDate } from '../../lib/dates'

// Mirrors the "Security Roster" workbook: daily guard/dog/weapon counts,
// pro-rata cost (quantity x monthly rate / calendar days in month), payments and balance.

const money = n => '$' + (Math.round((n || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const DEFAULT_RATES = { Guard: 500, Dog: 200, Weapon: 100 }
const DAILY_EMPTY = () => ({ date: format(new Date(), 'yyyy-MM-dd'), entry_type: 'Actual', day_guards: 4, night_guards: 4, dogs: 2, weapons: 3, notes: '' })
const PAY_EMPTY = () => ({ date: format(new Date(), 'yyyy-MM-dd'), paid_to: '', amount: '', payment_for: '', method: '' })

function rateOn(rates, item, date) {
  const r = rates.filter(x => x.item === item && x.effective_from <= date)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]
  return r ? Number(r.monthly_rate) : DEFAULT_RATES[item]
}

export function dayCost(row, rates) {
  const days = getDaysInMonth(parseISO(row.date))
  const guards = (Number(row.day_guards) || 0) + (Number(row.night_guards) || 0)
  const g = guards * rateOn(rates, 'Guard', row.date) / days
  const d = (Number(row.dogs) || 0) * rateOn(rates, 'Dog', row.date) / days
  const w = (Number(row.weapons) || 0) * rateOn(rates, 'Weapon', row.date) / days
  return { guards: g, dogs: d, weapons: w, total: g + d + w }
}

export default function Security() {
  const { user } = useAuth()
  const canPay = can(user, 'security_pay')
  const { rows: daily, upsert: upsertDaily } = useLocalData('security_daily')
  const { rows: payments, upsert: upsertPay } = useLocalData('security_payments')
  const { rows: rates } = useLocalData('security_rates')
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [tab, setTab] = useState('daily')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const months = useMemo(() => {
    const s = new Set([format(new Date(), 'yyyy-MM'), ...daily.map(r => r.date?.slice(0, 7))])
    return [...s].filter(Boolean).sort().reverse()
  }, [daily])

  const monthRows = daily.filter(r => r.date?.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date))
  const accrued = monthRows.reduce((acc, r) => {
    const c = dayCost(r, rates)
    acc.guards += c.guards; acc.dogs += c.dogs; acc.weapons += c.weapons; acc.total += c.total
    return acc
  }, { guards: 0, dogs: 0, weapons: 0, total: 0 })
  const allAccrued = daily.reduce((s, r) => s + dayCost(r, rates).total, 0)
  const allPaid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0)

  function open(kind, current) {
    setErr('')
    setForm(current ? { ...current } : kind === 'daily' ? DAILY_EMPTY() : PAY_EMPTY())
    setModal(kind)
  }
  const set = f => e => setForm(p => ({ ...p, [f]: e.target.value }))

  async function save() {
    setSaving(true); setErr('')
    try {
      if (modal === 'daily') {
        assertValid(form, { date: [rules.required('Date'), rules.notFuture('Date')],
          day_guards: [rules.nonNegative('Day guards'), rules.wholeNumber('Day guards')], night_guards: [rules.nonNegative('Night guards'), rules.wholeNumber('Night guards')],
          dogs: [rules.nonNegative('Dogs'), rules.wholeNumber('Dogs')], weapons: [rules.nonNegative('Weapons'), rules.wholeNumber('Weapons')] })
        const existing = daily.find(r => r.date === form.date && r.id !== form.id)
        await upsertDaily({ ...form, id: form.id || existing?.id || crypto.randomUUID(),
          day_guards: +form.day_guards || 0, night_guards: +form.night_guards || 0, dogs: +form.dogs || 0, weapons: +form.weapons || 0 })
      } else {
        assertValid(form, { amount: [rules.required('Amount'), rules.nonNegative('Amount')], date: [rules.notFuture('Date')] })
        await upsertPay({ ...form, id: form.id || crypto.randomUUID(), amount: +form.amount || 0 })
      }
      setModal(null)
    } catch (e) { setErr(friendlyError(e)) }
    setSaving(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-center">
        <select className="form-select flex-1" value={month} onChange={e => setMonth(e.target.value)}>
          {months.map(m => <option key={m} value={m}>{format(parseISO(m + '-01'), 'MMMM yyyy')}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="card"><p className="text-xs text-gray-600">Guards</p><p className="font-bold text-navy">{money(accrued.guards)}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Dogs</p><p className="font-bold text-navy">{money(accrued.dogs)}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Weapons</p><p className="font-bold text-navy">{money(accrued.weapons)}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Month total</p><p className="font-bold text-navy">{money(accrued.total)}</p></div>
      </div>
      {canPay && (
        <div className="card flex justify-between text-sm">
          <span className="text-gray-600">All months: accrued {money(allAccrued)} · paid {money(allPaid)}</span>
          <strong className={allAccrued - allPaid > 0 ? 'text-red-600' : 'text-green-700'}>Balance {money(allAccrued - allPaid)}</strong>
        </div>
      )}

      <div className="flex gap-1">
        {['daily', ...(canPay ? ['payments'] : [])].map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold capitalize ${tab === t ? 'bg-navy text-white' : 'bg-gray-100 text-gray-600'}`}>
            {t === 'daily' ? 'Daily log' : 'Payments'}
          </button>
        ))}
      </div>

      <button onClick={() => open(tab)} className="btn-primary w-full gap-2">
        <Plus size={18} /> {tab === 'daily' ? 'Log a day' : 'Add payment'}
      </button>

      {tab === 'daily' && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate text-gray-600 text-xs">
              <tr><th className="p-2 text-left">Date</th><th className="p-2">Day</th><th className="p-2">Night</th><th className="p-2">Dogs</th><th className="p-2">Weapons</th><th className="p-2 text-right">Cost</th></tr>
            </thead>
            <tbody>
              {monthRows.map(r => (
                <tr key={r.id} onClick={() => open('daily', r)} className="border-t cursor-pointer hover:bg-slate">
                  <td className="p-2">{format(parseISO(r.date), 'EEE d MMM')}{r.entry_type === 'Planned' && <span className="text-xs text-amber-600"> (plan)</span>}</td>
                  <td className="p-2 text-center">{r.day_guards}</td>
                  <td className="p-2 text-center">{r.night_guards}</td>
                  <td className="p-2 text-center">{r.dogs}</td>
                  <td className="p-2 text-center">{r.weapons}</td>
                  <td className="p-2 text-right font-semibold">{money(dayCost(r, rates).total)}</td>
                </tr>
              ))}
              {!monthRows.length && <tr><td colSpan={6} className="p-6 text-center text-gray-500"><Shield className="inline mr-1" size={16} />No days logged this month</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payments' && canPay && (
        <div className="space-y-2">
          {payments.slice().sort((a, b) => b.date.localeCompare(a.date)).map(p => (
            <button key={p.id} onClick={() => open('payments', p)} className="card w-full text-left flex justify-between">
              <div>
                <p className="font-semibold text-sm text-navy">{p.paid_to}</p>
                <p className="text-xs text-gray-600">{showDate(p.date)} · {p.payment_for}{p.method ? ` · ${p.method}` : ''}</p>
              </div>
              <p className="font-bold text-navy">{money(p.amount)}</p>
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-600">
        Daily cost = quantity × monthly rate ÷ days in the month. Rates: guard {money(rateOn(rates, 'Guard', month + '-28'))},
        dog {money(rateOn(rates, 'Dog', month + '-28'))}, weapon {money(rateOn(rates, 'Weapon', month + '-28'))} per month.
      </p>

      <Modal open={!!modal} onClose={() => setModal(null)} title={modal === 'daily' ? 'Security – day' : 'Security payment'}>
        <div className="space-y-4">
          {modal === 'daily' ? <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Date" type="date" value={form.date || ''} onChange={set('date')} />
              <Select label="Type" value={form.entry_type || 'Actual'} onChange={set('entry_type')} options={['Actual', 'Planned']} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <NumberInput label="Day guards" value={form.day_guards ?? ''} onChange={set('day_guards')} />
              <NumberInput label="Night guards" value={form.night_guards ?? ''} onChange={set('night_guards')} />
              <NumberInput label="Dogs" value={form.dogs ?? ''} onChange={set('dogs')} />
              <NumberInput label="Weapons" value={form.weapons ?? ''} onChange={set('weapons')} />
            </div>
            {form.date && <p className="text-sm text-gray-600">Cost for the day: <strong>{money(dayCost(form, rates).total)}</strong></p>}
            <Input label="Notes" value={form.notes || ''} onChange={set('notes')} />
          </> : <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Date paid" type="date" value={form.date || ''} onChange={set('date')} />
              <NumberInput label="Amount" prefix="$" value={form.amount ?? ''} onChange={set('amount')} step="0.01" />
            </div>
            <Input label="Paid to" value={form.paid_to || ''} onChange={set('paid_to')} />
            <Input label="Payment for" value={form.payment_for || ''} onChange={set('payment_for')} placeholder="e.g. November" />
            <Input label="Method / reference" value={form.method || ''} onChange={set('method')} />
          </>}
          {err && <p className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-3 pt-2">
            <button onClick={() => setModal(null)} className="btn-cancel">Cancel</button>
            <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? '…' : 'Save'}</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
