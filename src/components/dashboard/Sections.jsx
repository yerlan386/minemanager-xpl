// Main Dashboard sections (Earl, 12 Dec 2026): one compact panel per area in the menu,
// each with a few KPI tiles and a 14-day graph, worked out from the same tables the
// area's own page uses. Earthmoving, Washing, Yellow fleet and Finance (cash book).
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { format, startOfWeek, startOfMonth, subDays } from 'date-fns'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { Mountain, Waves, Truck, Banknote, ChevronRight } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { useLang } from '../../i18n/LanguageContext'
import { m3 } from '../../lib/ops'
import { earthmovingKpis } from '../../pages/earthmoving/EarthmovingKpis'
import { useClosedMonth } from '../../pages/finance/period'
import { buildTree, cashFlow, monthsBetween, monthLabel, r2 } from '../../pages/finance/cashbook'
import { contractorPivots, sumBy } from '../../pages/fleet/tracker'
import { showDate } from '../../lib/dates'

const n0 = v => Number(v || 0)
const iso = d => format(d, 'yyyy-MM-dd')
const num = (v, d = 1) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: d })
// Whole dollars on the tiles so the numbers fit on one line (cents are on the Finance pages).
const usd0 = v => (v === null || v === undefined ? '—' : `${v < 0 ? '-' : ''}$${Math.round(Math.abs(Number(v))).toLocaleString()}`)
const C = { navy: '#0A2E4F', teal: '#1FB5A0', amber: '#F5A003' }
const RU = { Topsoil: 'Вскрыша', Gravel: 'Пески', Washed: 'Промыто', 'Plant hours': 'Моточасы', Hours: 'Часы', Downtime: 'Простой' }

/** The last n calendar days up to today, oldest first. */
export function lastDays(n, now = new Date()) {
  return Array.from({ length: n }, (_, i) => iso(subDays(now, n - 1 - i)))
}

/** Washing figures for today, the last 7 days and this month. */
export function washingKpis(rows, now = new Date()) {
  const t = iso(now), wk = iso(subDays(now, 6)), mo = iso(startOfMonth(now))
  const sum = list => {
    const hours = list.reduce((s, r) => s + n0(r.plant_hours), 0)
    const washed = list.reduce((s, r) => s + n0(r.washed_m3), 0)
    return { hours, washed, rate: hours > 0 ? washed / hours : null,
      days: new Set(list.filter(r => n0(r.plant_hours) + n0(r.washed_m3) > 0).map(r => r.date)).size }
  }
  const upTo = (rows || []).filter(r => r.date <= t)
  const last = upTo.reduce((a, r) => (!a || r.date > a.date ? r : a), null)
  return { loggedToday: upTo.some(r => r.date === t), today: sum(upTo.filter(r => r.date === t)), week: sum(upTo.filter(r => r.date >= wk)),
    month: sum(upTo.filter(r => r.date >= mo)), all: sum(upTo), last }
}

/** Yellow fleet figures: availability now, hours and fuel this month and last 7 days, money. */
export function fleetKpis({ machines = [], logs = [], fuel = [], payments = [], invoices = [], contractors = [] }, now = new Date()) {
  const t = iso(now), wk = iso(subDays(now, 6)), mo = iso(startOfMonth(now))
  const onSite = machines.filter(m => m.status !== 'Off site')
  const down = onSite.filter(m => m.status === 'Down' || m.status === 'In workshop')
  const working = onSite.filter(m => m.status === 'Working')
  const mLogs = logs.filter(l => l.date >= mo && l.date <= t), wLogs = logs.filter(l => l.date >= wk && l.date <= t)
  const mFuel = fuel.filter(f => f.date >= mo && f.date <= t)
  const piv = contractorPivots({ machines, logs, fuel, payments, invoices, contractors })
  const mPiv = contractorPivots({ machines, logs: mLogs, fuel: mFuel, payments: [], invoices: [], contractors })
  return {
    onSite: onSite.length, working: working.length, down,
    availability: onSite.length ? Math.round(((onSite.length - down.length) / onSite.length) * 100) : null,
    monthHours: sumBy(mLogs, 'hours_worked'), weekHours: sumBy(wLogs, 'hours_worked'), monthDowntime: sumBy(mLogs, 'downtime_hours'),
    monthLitres: sumBy(mFuel, 'litres'), monthFuelCost: sumBy(mFuel, 'cost'),
    monthHire: sumBy(mLogs, 'expected_cost'), monthAccrued: sumBy(mPiv, 'accrued'),
    outstanding: sumBy(piv, 'outstanding'), owedOnInvoices: sumBy(piv, 'notPaid'),
  }
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
function Section({ icon: Icon, title, to, linkText, children }) {
  return (
    <section className="card space-y-3" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-navy font-display flex items-center gap-2"><Icon size={18} className="text-teal-dark" /> {title}</h2>
        <Link to={to} className="text-sm font-semibold text-navy hover:underline flex items-center shrink-0">{linkText}<ChevronRight size={16} /></Link>
      </div>
      {children}
    </section>
  )
}

function Tile({ label, value, sub, tone, notLogged }) {
  if (notLogged) {
    return (
      <div className="rounded-xl bg-amber-50 border-l-4 border-l-alert px-3 py-2 min-w-0">
        <p className="text-[11px] font-semibold text-gray-600 uppercase tracking-wide leading-tight">{label}</p>
        <p className="text-base font-bold text-amber-900 mt-0.5 leading-tight">Not logged yet today</p>
        <p className="text-xs text-gray-700 leading-snug">{notLogged}</p>
      </div>
    )
  }
  const edge = { red: 'border-l-red-500', amber: 'border-l-alert', teal: 'border-l-teal' }[tone] || 'border-l-navy/20'
  return (
    <div className={`rounded-xl bg-slate border-l-4 ${edge} px-3 py-2 min-w-0`}>
      <p className="text-[11px] font-semibold text-gray-600 uppercase tracking-wide leading-tight">{label}</p>
      <p className="text-lg 2xl:text-xl font-bold text-navy mt-0.5 break-words leading-tight">{value}</p>
      {sub && <p className="text-xs text-gray-600 leading-snug">{sub}</p>}
    </div>
  )
}

/** A row of short facts, each its own text so the RU switch can translate it. */
function Facts({ items }) {
  const list = items.filter(Boolean)
  return <p className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-0.5">{list.map(t => <span key={t}>{t}</span>)}</p>
}

const lastSeen = last => (last ? `Last entry ${showDate(last.date)}` : 'No entries yet')

const Tiles = ({ children }) => <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{children}</div>

/** Small 14-day bar graph. series: [{ key, name, color }]; data rows carry d (label) and the keys. */
function MiniBars({ data, series, unit, title }) {
  const { lang } = useLang()
  const tr = s => (lang === 'ru' && RU[s]) || s
  const empty = !data.some(r => series.some(s => n0(r[s.key]) > 0))
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="text-xs font-semibold text-gray-600">{title}</p>
        {series.length > 1 && (
          <p className="text-xs text-gray-600 flex gap-3">{series.map(s => (
            <span key={s.key}><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: s.color }} />{s.name}</span>))}</p>)}
      </div>
      {empty ? <p className="text-xs text-gray-500 py-6 text-center bg-slate rounded-lg">No entries in the last 14 days.</p> : (
        <div className="h-28" data-no-translate>
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="d" tick={{ fontSize: 10 }} interval="preserveStartEnd" tickLine={false} />
              <YAxis tick={{ fontSize: 10 }} width={40} tickLine={false} axisLine={false} />
              <Tooltip formatter={v => `${num(v)} ${unit}`} contentStyle={{ fontSize: 12 }} />
              {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={tr(s.name)} stackId="a" fill={s.color}
                radius={i === series.length - 1 ? [3, 3, 0, 0] : 0} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>)}
    </div>
  )
}

function daily(rows, keys, days) {
  const by = Object.fromEntries(days.map(d => [d, { d: `${d.slice(8)}.${d.slice(5, 7)}`, ...Object.fromEntries(keys.map(k => [k, 0])) }]))
  for (const r of rows || []) if (by[r.date]) for (const k of keys) by[r.date][k] += n0(r[k])
  return days.map(d => by[d])
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------
export function EarthmovingSection() {
  const list = useRows('earthmoving_entries', { order: 'date', select: 'date,section,stripping_m3,gravel_m3' })
  const k = useMemo(() => earthmovingKpis(list.rows || []), [list.rows])
  const data = useMemo(() => daily(list.rows, ['stripping_m3', 'gravel_m3'], lastDays(14)), [list.rows])
  if (list.rows === null || list.err) return null
  const split = s => `Topsoil ${m3(s.topsoil)} · Gravel ${m3(s.gravel)}`
  return (
    <Section icon={Mountain} title="Stripping and earthmoving" to="/earthmoving" linkText="Earthmoving">
      <Tiles>
        <Tile label="Today" value={m3(k.today.total)} sub={split(k.today)} tone="teal" notLogged={k.loggedToday ? null : lastSeen(k.last)} />
        <Tile label="This week" value={m3(k.week.total)} sub={split(k.week)} />
        <Tile label="This month" value={m3(k.month.total)} sub={split(k.month)} />
        <Tile label="Since start" value={m3(k.all.total)} sub={k.first ? `from ${showDate(k.first, { weekday: false })}` : 'No entries yet'} />
      </Tiles>
      <MiniBars title="Moved per day, last 14 days (m³)" unit="m³" data={data}
        series={[{ key: 'stripping_m3', name: 'Topsoil', color: C.navy }, { key: 'gravel_m3', name: 'Gravel', color: C.amber }]} />
      <Facts items={[
        k.last ? `Last entry ${showDate(k.last.date)} · ${k.last.section}` : 'No entries yet',
        k.ratio !== null && `Strip ratio this month: ${k.ratio.toFixed(2)}`,
        k.month.days > 0 && `Average per working day: ${m3(k.perWorkDay)}`,
      ]} />
    </Section>
  )
}

export function WashingSection() {
  const list = useRows('washing_entries', { order: 'date', select: 'date,plant_hours,washed_m3' })
  const k = useMemo(() => washingKpis(list.rows || []), [list.rows])
  const data = useMemo(() => daily(list.rows, ['washed_m3'], lastDays(14)), [list.rows])
  if (list.rows === null || list.err) return null
  const rate = s => (s.rate === null ? '—' : `${num(s.rate)} m³/h`)
  const sub = s => `Plant ${num(s.hours)} h · ${rate(s)}`
  return (
    <Section icon={Waves} title="Washing" to="/washing" linkText="Washing log">
      <Tiles>
        <Tile label="Washed today" value={m3(k.today.washed)} sub={sub(k.today)} tone="teal" notLogged={k.loggedToday ? null : lastSeen(k.last)} />
        <Tile label="Last 7 days" value={m3(k.week.washed)} sub={sub(k.week)} />
        <Tile label="This month" value={m3(k.month.washed)} sub={sub(k.month)} />
        <Tile label="Washing rate this month" value={rate(k.month)} sub={`${k.month.days} days the plant ran`} />
      </Tiles>
      <MiniBars title="Gravel washed per day, last 14 days (m³)" unit="m³" data={data}
        series={[{ key: 'washed_m3', name: 'Washed', color: C.teal }]} />
      <Facts items={[
        k.last ? `Last entry ${showDate(k.last.date)}` : 'No washing entries yet',
        k.all.washed > 0 && `Since start: ${m3(k.all.washed)} in ${num(k.all.hours)} h`,
      ]} />
    </Section>
  )
}

export function FleetSection({ money }) {
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const fuel = useRows('fuel_log', { order: 'date' })
  const pay = useRows('contractor_payments', { order: 'date' })
  const inv = useRows('hire_invoices', { order: 'created_at' })
  const con = useRows('contractors', { order: 'company', ascending: true })
  const all = [eq, logs, fuel, pay, inv, con]
  const loading = all.some(t => t.rows === null)
  const k = useMemo(() => (loading ? null : fleetKpis({ machines: eq.rows, logs: logs.rows, fuel: fuel.rows, payments: pay.rows, invoices: inv.rows, contractors: con.rows })),
    [loading, eq.rows, logs.rows, fuel.rows, pay.rows, inv.rows, con.rows])
  const data = useMemo(() => daily(logs.rows, ['hours_worked', 'downtime_hours'], lastDays(14)), [logs.rows])
  if (loading || eq.err) return null
  return (
    <Section icon={Truck} title="Yellow fleet" to="/fleet" linkText="Yellow fleet">
      <Tiles>
        <Tile label="Machines available" value={k.availability === null ? '—' : `${k.availability}%`}
          sub={k.down.length ? `${k.down.length} down: ${k.down.map(m => m.id).join(', ')}` : `${k.working} working of ${k.onSite} on site`}
          tone={k.down.length ? 'red' : 'teal'} />
        <Tile label="Hours this month" value={`${num(k.monthHours)} h`} sub={`Last 7 days ${num(k.weekHours)} h · downtime ${num(k.monthDowntime)} h`} />
        <Tile label="Fuel this month" value={`${num(k.monthLitres, 0)} L`} sub={money ? usd0(k.monthFuelCost) : null} />
        {money
          ? <Tile label="Contractor cost this month" value={usd0(k.monthAccrued)} sub={`Owed to contractors ${usd0(k.outstanding)}`} tone={k.outstanding > 0 ? 'amber' : undefined} />
          : <Tile label="Hire cost this month" value={usd0(k.monthHire)} />}
      </Tiles>
      <MiniBars title="Machine hours per day, last 14 days" unit="h" data={data}
        series={[{ key: 'hours_worked', name: 'Hours', color: C.navy }, { key: 'downtime_hours', name: 'Downtime', color: C.amber }]} />
    </Section>
  )
}

export function FinanceSection() {
  const { lang } = useLang()
  const accounts = useRows('fin_accounts', { order: 'sort', ascending: true })
  const totals = useRows('fin_month_totals', { order: 'period', ascending: true })
  const ym = useClosedMonth()
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  if (accounts.rows === null || totals.rows === null || accounts.err || totals.err) return null
  const dataMonths = [...new Set(totals.rows.map(t => String(t.period).slice(0, 7)))].sort()
  if (!dataMonths.length || !ym) {
    return (
      <Section icon={Banknote} title="Finance" to="/finance" linkText="Finance">
        <p className="text-sm text-gray-600">No cash book lines yet.</p>
      </Section>
    )
  }
  // Lead with this month so far; the last closed month sits beside it for comparison (Earl, 17 Dec 2026).
  const cur = format(new Date(), 'yyyy-MM')
  const newest = dataMonths[dataMonths.length - 1]
  const last = [newest, ym, cur].sort().pop()
  const months = monthsBetween(dataMonths[0] < ym ? dataMonths[0] : ym, last)
  const cf = cashFlow(tree, totals.rows, months)
  const now = cf.sums(cur, 'total'), cash = cf.sums(cur, 'cash'), bank = cf.sums(cur, 'bank')
  const closed = ym !== cur ? cf.sums(ym, 'total') : null
  const vs = (a, b) => `${monthLabel(ym)}: ${usd0(b)}`
  const top = m => tree.ordered.filter(a => a.kind === 'expense')
    .map(a => ({ code: a.code, name: a.label, v: cf.value(m, 'total', a.code) })).filter(a => a.v > 0).sort((a, b) => b.v - a.v).slice(0, 5)
  let spendYm = cur, items = top(cur)
  if (!items.length && closed) { spendYm = ym; items = top(ym) }
  const max = Math.max(1, ...items.map(i => i.v))
  return (
    <Section icon={Banknote} title={`Finance · ${monthLabel(cur)} so far`} to="/finance" linkText="Finance">
      <Tiles>
        <Tile label="Cash on hand" value={usd0(cash.closing)} sub="Today, from the cash book" tone="teal" />
        <Tile label="Bank balance" value={usd0(bank.closing)} sub="Today, from the cash book" />
        <Tile label="Received" value={usd0(now.receipts)} sub={closed ? vs(now.receipts, closed.receipts) : null} />
        <Tile label="Spent" value={usd0(now.disposal)} sub={closed ? vs(now.disposal, closed.disposal) : null} tone="amber" />
      </Tiles>
      {items.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1">{`Biggest spending in ${monthLabel(spendYm)}`}</p>
          <ul className="space-y-1.5">
            {items.map(i => (
              <li key={i.code} className="text-sm">
                <div className="flex justify-between gap-2"><span className="truncate" data-no-translate>{i.name}</span><strong className="shrink-0">{usd0(i.v)}</strong></div>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true"><div className="h-full bg-navy" style={{ width: `${(i.v / max) * 100}%` }} /></div>
              </li>))}
          </ul>
        </div>)}
      {closed && <p className="text-xs text-gray-600">{`${monthLabel(cur)} is not closed yet, so these figures can still change.`}</p>}
      {closed && (
        <p className="text-xs text-gray-600">{`Last closed month, ${monthLabel(ym)}: received ${usd0(closed.receipts)}, spent ${usd0(closed.disposal)}, cash on hand at month end ${usd0(cf.sums(ym, 'cash').closing)}.`}</p>)}
    </Section>
  )
}
