// Main Dashboard panels: one per area the role can see, each with KPI tiles, graphs for
// the chosen period (14 / 30 / 90 days) and ranked breakdowns, all worked out from the
// same tables the area's own page uses. No new data entry here.
// Reworked 17 Dec 2026 (Earl: "add metrics or graphs to look more professional"):
// period switch, running totals, per-section / per-machine breakdowns, month-by-month
// finance graphs, and new HR, Gold room and Safety panels.
import { Children, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, startOfMonth, subDays, subMonths, parseISO, differenceInCalendarDays } from 'date-fns'
import { Mountain, Waves, Truck, Banknote, ChevronRight, ChevronDown, Users, Lock, ShieldCheck } from 'lucide-react'
import { useLang } from '../../i18n/LanguageContext'
import { useAuth } from '../../context/AuthContext'
import { stripKeys } from './HeadlineKpis'
import { m3 } from '../../lib/ops'
import { earthmovingKpis } from '../../pages/earthmoving/EarthmovingKpis'
import { useClosedMonth } from '../../pages/finance/period'
import { buildTree, cashFlow, monthsBetween, monthLabel } from '../../pages/finance/cashbook'
import { contractorPivots, sumBy } from '../../pages/fleet/tracker'
import { showDate } from '../../lib/dates'
import { monthShort, dayShort, CH, n0, iso, num, usd0, lastDays, daily, useDash, TrendBars, CumulativeArea, MonthBars, RankBars } from './charts'

export { lastDays }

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
  const planned = sumBy(mLogs, 'planned_hours'), worked = sumBy(mLogs, 'hours_worked'), dt = sumBy(mLogs, 'downtime_hours')
  return {
    onSite: onSite.length, working: working.length, down,
    availability: onSite.length ? Math.round(((onSite.length - down.length) / onSite.length) * 100) : null,
    // Time worked out of the time the machines were on the log (worked + downtime) this month.
    utilisation: worked + dt > 0 ? (worked / (worked + dt)) * 100 : null, planned,
    monthHours: worked, weekHours: sumBy(wLogs, 'hours_worked'), monthDowntime: dt,
    monthLitres: sumBy(mFuel, 'litres'), monthFuelCost: sumBy(mFuel, 'cost'),
    litresPerHour: worked > 0 ? sumBy(mFuel, 'litres') / worked : null,
    monthHire: sumBy(mLogs, 'expected_cost'), monthAccrued: sumBy(mPiv, 'accrued'),
    outstanding: sumBy(piv, 'outstanding'), owedOnInvoices: sumBy(piv, 'notPaid'),
  }
}

/** Monthly cash-book series for graphs: received, spent and cash + bank at month end. */
export function financeMonths(tree, totals, ym, now = new Date()) {
  const dataMonths = [...new Set(totals.map(t => String(t.period).slice(0, 7)))].sort()
  if (!dataMonths.length) return { months: [], cf: null }
  const cur = format(now, 'yyyy-MM')
  const last = [dataMonths[dataMonths.length - 1], ym || cur, cur].sort().pop()
  const first = [dataMonths[0], ym || dataMonths[0]].sort()[0]
  const months = monthsBetween(first, last).slice(-12)
  const cf = cashFlow(tree, totals, months)
  const rows = months.map(m => {
    const s = cf.sums(m, 'total')
    return { ym: m, m: monthShort(m), receipts: s.receipts, disposal: s.disposal, closing: s.closing }
  })
  return { months: rows, cf }
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
// Phones: each panel starts folded, showing its title and one key figure (summary); tap to open.
// Wider screens: always open.
const wideScreen = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 640px)').matches
function Section({ icon: Icon, title, to, linkText, children, wide, summary }) {
  const [open, setOpen] = useState(wideScreen)
  return (
    <section className={`card space-y-4 min-w-0 ${wide ? 'xl:col-span-2' : ''} ${open ? '' : 'pb-2'}`} aria-label={title}>
      <div className={`flex items-center justify-between gap-2 -mx-4 px-4 ${open ? 'border-b border-gray-100 pb-2' : ''}`}>
        <h2 className="font-bold text-navy font-display min-w-0 flex-1">
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
            className="flex items-center gap-2 min-w-0 w-full text-left min-h-[44px] sm:min-h-0 sm:cursor-default" tabIndex={wideScreen() ? -1 : 0}>
            <span className="grid place-items-center w-7 h-7 rounded-lg bg-navy text-teal shrink-0"><Icon size={16} /></span>
            <span className="min-w-0">
              <span className="block">{title}</span>
              {!open && summary && <span className="block text-sm font-sans font-semibold text-gray-700">{summary}</span>}
            </span>
            <ChevronDown size={18} aria-hidden="true" className={`sm:hidden ml-auto shrink-0 text-gray-600 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h2>
        {to && <Link to={to} className="text-sm font-semibold text-navy hover:underline flex items-center shrink-0 min-h-[44px] sm:min-h-0">{linkText}<ChevronRight size={16} /></Link>}
      </div>
      {open && children}
    </section>
  )
}

function Tile({ label, value, sub, tone, notLogged }) {
  if (notLogged) {
    return (
      <div className="rounded-xl bg-amber-50 border-l-4 border-l-alert px-3 py-2 min-w-0">
        <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide leading-tight">{label}</p>
        <p className="text-base font-bold text-amber-900 mt-0.5 leading-tight">Not logged yet today</p>
        <p className="text-xs text-gray-700 leading-snug">{notLogged}</p>
      </div>
    )
  }
  const edge = { red: 'border-l-red-500', amber: 'border-l-alert', teal: 'border-l-teal' }[tone] || 'border-l-navy/20'
  return (
    <div className={`rounded-xl bg-slate border-l-4 ${edge} px-3 py-2 min-w-0`}>
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide leading-tight">{label}</p>
      <p className="text-lg 2xl:text-xl font-bold text-navy mt-0.5 break-words leading-tight">{value}</p>
      {sub && <p className="text-xs text-gray-600 leading-snug">{sub}</p>}
    </div>
  )
}

/** A row of short facts, each its own text so the RU switch can translate it. */
function Facts({ items }) {
  const list = items.filter(Boolean)
  if (!list.length) return null
  return <p className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-0.5 border-t border-gray-100 pt-2">{list.map(t => <span key={t}>{t}</span>)}</p>
}

/** A panel whose area has no entries at all: one line and the button to start, instead of zeros and empty graphs. */
function EmptyPanel({ text, to, action }) {
  return (
    <div className="rounded-xl bg-slate px-4 py-6 text-center space-y-3">
      <p className="text-sm text-gray-700">{text}</p>
      {to && <Link to={to} className="btn-primary text-sm">{action}</Link>}
    </div>
  )
}

const lastSeen = last => (last ? `Last entry ${showDate(last.date)}` : 'No entries yet')
const COLS = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }
const Tiles = ({ children }) => <div className={`grid grid-cols-2 ${COLS[Children.toArray(children).filter(Boolean).length] || 'sm:grid-cols-4'} gap-2`}>{children}</div>
const Two = ({ children }) => <div className="grid gap-4 md:grid-cols-2">{children}</div>
const perDay = r => `per day, last ${r} days`

/** Totals by a field over rows, biggest first. */
function rankBy(rows, field, value, top = 6) {
  const by = {}
  for (const r of rows) { const k = r[field] || '—'; by[k] = (by[k] || 0) + n0(typeof value === 'function' ? value(r) : r[value]) }
  return Object.entries(by).map(([name, v]) => ({ name, v })).filter(i => i.v > 0).sort((a, b) => b.v - a.v).slice(0, top)
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------
/** True when the headline strip at the top already shows this figure (then the panel leaves it out). */
function useInStrip() {
  const { user } = useAuth()
  return useMemo(() => { const s = stripKeys(user); return k => s.has(k) }, [user])
}
export function EarthmovingSection({ range = 30 }) {
  const inStrip = useInStrip()
  const list = useDash('earthmoving_entries', { order: 'date', select: 'date,section,stripping_m3,gravel_m3' })
  const k = useMemo(() => earthmovingKpis(list.rows || []), [list.rows])
  const days = useMemo(() => lastDays(range), [range])
  const data = useMemo(() => daily(list.rows, ['stripping_m3', 'gravel_m3'], days).map(r => ({ ...r, total: r.stripping_m3 + r.gravel_m3 })), [list.rows, days])
  const bySection = useMemo(() => rankBy((list.rows || []).filter(r => r.date >= days[0]), 'section', r => n0(r.stripping_m3) + n0(r.gravel_m3)), [list.rows, days])
  if (list.rows === null || list.err) return null
  const split = s => `Topsoil ${m3(s.topsoil)} · Gravel ${m3(s.gravel)}`
  if (!list.rows.length) {
    return <Section icon={Mountain} title="Earthmoving: topsoil and gravel" to="/earthmoving" linkText="Earthmoving" summary="Nothing logged yet">
      <EmptyPanel text="No earthmoving logged yet. Figures and graphs appear here after the first entry." to="/earthmoving?new=1" action="Log earthmoving" /></Section>
  }
  return (
    <Section icon={Mountain} title="Earthmoving: topsoil and gravel" to="/earthmoving" linkText="Earthmoving"
      summary={k.loggedToday ? `Today ${m3(k.today.total)}` : 'Not logged yet today'}>
      <Tiles>
        <Tile label="Today" value={m3(k.today.total)} sub={split(k.today)} tone="teal" notLogged={k.loggedToday ? null : lastSeen(k.last)} />
        {!inStrip('moved') && <Tile label="This week" value={m3(k.week.total)} sub={split(k.week)} />}
        <Tile label="This month" value={m3(k.month.total)} sub={split(k.month)} />
        <Tile label="Since start" value={m3(k.all.total)} sub={k.first ? `from ${showDate(k.first, { weekday: false })}` : 'No entries yet'} />
      </Tiles>
      <TrendBars title={`Moved ${perDay(range)} (m³)`} unit="m³" data={data}
        series={[{ key: 'stripping_m3', name: 'Topsoil', color: CH.blue }, { key: 'gravel_m3', name: 'Gravel', color: CH.amber }]} />
      <Two>
        <CumulativeArea title={`Running total, last ${range} days (m³)`} unit="m³" data={data} k="total" color={CH.teal} />
        <RankBars title={`By section, last ${range} days`} items={bySection.map(i => ({ ...i, raw: true }))} fmt={m3} color={CH.blue} />
      </Two>
      <Facts items={[
        k.last ? `Last entry ${showDate(k.last.date)} · ${k.last.section}` : 'No entries yet',
        k.ratio !== null && `Strip ratio · this month: ${k.ratio.toFixed(2)}`,
        k.month.days > 0 && `Average per working day: ${m3(k.perWorkDay)}`,
      ]} />
    </Section>
  )
}

export function WashingSection({ range = 30 }) {
  const inStrip = useInStrip()
  const list = useDash('washing_entries', { order: 'date', select: 'date,plant_hours,washed_m3' })
  const k = useMemo(() => washingKpis(list.rows || []), [list.rows])
  const data = useMemo(() => daily(list.rows, ['washed_m3', 'plant_hours'], lastDays(range)), [list.rows, range])
  if (list.rows === null || list.err) return null
  const rate = s => (s.rate === null ? '—' : `${num(s.rate)} m³/h`)
  const sub = s => `Plant ${num(s.hours)} h · ${rate(s)}`
  if (!list.rows.length) {
    return <Section icon={Waves} title="Washing" to="/washing" linkText="Washing log" summary="Nothing logged yet">
      <EmptyPanel text="No washing logged yet. Figures and graphs appear here after the first entry." to="/washing?new=1" action="Log washing" /></Section>
  }
  return (
    <Section icon={Waves} title="Washing" to="/washing" linkText="Washing log"
      summary={k.loggedToday ? `Washed today ${m3(k.today.washed)}` : 'Not logged yet today'}>
      <Tiles>
        <Tile label="Washed today" value={m3(k.today.washed)} sub={sub(k.today)} tone="teal" notLogged={k.loggedToday ? null : lastSeen(k.last)} />
        {!inStrip('washed') && <Tile label="Last 7 days" value={m3(k.week.washed)} sub={sub(k.week)} />}
        <Tile label="This month" value={m3(k.month.washed)} sub={sub(k.month)} />
        <Tile label="Washing rate this month" value={rate(k.month)} sub={`${k.month.days} days the plant ran`} />
      </Tiles>
      <Two>
        <TrendBars title={`Gravel washed ${perDay(range)} (m³)`} unit="m³" data={data} height="h-36"
          series={[{ key: 'washed_m3', name: 'Washed', color: CH.teal }]} />
        <TrendBars title={`Plant hours ${perDay(range)}`} unit="h" data={data} height="h-36"
          series={[{ key: 'plant_hours', name: 'Plant hours', color: CH.blue }]} />
      </Two>
      <Facts items={[
        k.last ? `Last entry ${showDate(k.last.date)}` : 'No washing entries yet',
        k.all.washed > 0 && `Since start: ${m3(k.all.washed)} in ${num(k.all.hours)} h`,
      ]} />
    </Section>
  )
}

export function FleetSection({ money, range = 30 }) {
  const inStrip = useInStrip()
  const eq = useDash('equipment', { order: 'id', ascending: true })
  const logs = useDash('equipment_daily_log', { order: 'date' })
  const fuel = useDash('fuel_log', { order: 'date' })
  const pay = useDash('contractor_payments', { order: 'date' })
  const inv = useDash('hire_invoices', { order: 'created_at' })
  const con = useDash('contractors', { order: 'company', ascending: true })
  const all = [eq, logs, fuel, pay, inv, con]
  const loading = all.some(t => t.rows === null)
  const k = useMemo(() => (loading ? null : fleetKpis({ machines: eq.rows, logs: logs.rows, fuel: fuel.rows, payments: pay.rows, invoices: inv.rows, contractors: con.rows })),
    [loading, eq.rows, logs.rows, fuel.rows, pay.rows, inv.rows, con.rows])
  const days = useMemo(() => lastDays(range), [range])
  const data = useMemo(() => daily(logs.rows, ['hours_worked', 'downtime_hours'], days), [logs.rows, days])
  const byMachine = useMemo(() => rankBy((logs.rows || []).filter(l => l.date >= days[0]), 'equipment_id', 'hours_worked'), [logs.rows, days])
  const fuelBy = useMemo(() => rankBy((fuel.rows || []).filter(l => l.date >= days[0]), 'equipment_id', 'litres'), [fuel.rows, days])
  if (loading || eq.err) return null
  if (!eq.rows.length || !logs.rows.length) {
    return <Section icon={Truck} title="Yellow fleet" to="/fleet" linkText="Yellow fleet" summary="Nothing logged yet">
      <EmptyPanel text={eq.rows.length ? 'No machine hours logged yet. Figures and graphs appear here after the first day is logged.' : 'No machines in the register yet.'}
        to={eq.rows.length ? '/fleet/hours?new=1' : '/fleet'} action={eq.rows.length ? 'Log machine hours' : 'Add machines'} /></Section>
  }
  return (
    <Section icon={Truck} title="Yellow fleet" to="/fleet" linkText="Yellow fleet"
      summary={k.down.length ? `Down now: ${k.down.map(m => m.id).join(', ')}` : `Hours this month ${num(k.monthHours)} h`}>
      <Tiles>
          {!inStrip('avail') && <Tile label="Machines available" value={k.availability === null ? '—' : `${k.availability}%`}
            sub={k.down.length ? `Down now: ${k.down.map(m => m.id).join(', ')}` : `${k.working} working of ${k.onSite} on site`}
            tone={k.down.length ? 'red' : 'teal'} />}
          <Tile label="Hours this month" value={`${num(k.monthHours)} h`} sub={`Last 7 days ${num(k.weekHours)} h · downtime ${num(k.monthDowntime)} h`} />
          <Tile label="Fuel this month" value={`${num(k.monthLitres, 0)} L`}
            sub={[k.litresPerHour !== null ? `${num(k.litresPerHour)} L per machine hour` : null, money && k.monthFuelCost ? usd0(k.monthFuelCost) : null].filter(Boolean).join(' · ') || null} />
          {money
            ? <Tile label="Contractor cost this month" value={usd0(k.monthAccrued)} sub={`Owed to contractors ${usd0(k.outstanding)}`} tone={k.outstanding > 0 ? 'amber' : undefined} />
            : <Tile label="Hire cost this month" value={usd0(k.monthHire)} />}
      </Tiles>
      <TrendBars title={`Machine hours ${perDay(range)}`} unit="h" data={data}
        series={[{ key: 'hours_worked', name: 'Hours', color: CH.blue }, { key: 'downtime_hours', name: 'Downtime', color: CH.amber }]} />
      <Two>
        <RankBars title={`Hours by machine, last ${range} days`} items={byMachine.map(i => ({ ...i, raw: true }))} fmt={v => `${num(v)} h`} color={CH.blue} />
        <RankBars title={`Fuel by machine, last ${range} days`} items={fuelBy.map(i => ({ ...i, raw: true }))} fmt={v => `${num(v, 0)} L`} color={CH.teal} />
      </Two>
      <Facts items={[k.utilisation !== null && `Worked ${Math.round(k.utilisation)}% of logged machine time this month`]} />
    </Section>
  )
}

export function FinanceSection() {
  const { lang } = useLang()
  const accounts = useDash('fin_accounts', { order: 'sort', ascending: true })
  const totals = useDash('fin_month_totals', { order: 'period', ascending: true })
  const ym = useClosedMonth()
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  const fm = useMemo(() => (totals.rows && accounts.rows ? financeMonths(tree, totals.rows, ym) : { months: [] }), [tree, totals.rows, accounts.rows, ym])
  if (accounts.rows === null || totals.rows === null || accounts.err || totals.err) return null
  if (!fm.months.length || !ym) {
    return (
      <Section icon={Banknote} title="Finance" to="/finance" linkText="Finance">
        <p className="text-sm text-gray-600">No cash book lines yet.</p>
      </Section>
    )
  }
  const cf = fm.cf
  // Lead with this month so far; the last closed month sits beside it for comparison (Earl, 17 Dec 2026).
  const cur = format(new Date(), 'yyyy-MM')
  const now = cf.sums(cur, 'total'), cash = cf.sums(cur, 'cash'), bank = cf.sums(cur, 'bank')
  const closed = ym !== cur ? cf.sums(ym, 'total') : null
  const top = m => tree.ordered.filter(a => a.kind === 'expense')
    .map(a => ({ key: a.code, name: a.label, v: cf.value(m, 'total', a.code), raw: true })).filter(a => a.v > 0).sort((a, b) => b.v - a.v).slice(0, 6)
  let spendYm = cur, items = top(cur)
  if (!items.length && closed) { spendYm = ym; items = top(ym) }
  return (
    <Section icon={Banknote} title={`Finance · ${monthLabel(cur)} so far`} to="/finance" linkText="Finance" summary={`Spent ${usd0(now.disposal)}`}>
      <Tiles>
        <Tile label="Cash on hand" value={usd0(cash.closing)} sub="Today, from the cash book" tone="teal" />
        <Tile label="Bank balance" value={usd0(bank.closing)} sub="Today, from the cash book" />
        <Tile label="Received" value={usd0(now.receipts)} sub={closed ? `${monthLabel(ym)}: ${usd0(closed.receipts)}` : null} />
        <Tile label="Spent" value={usd0(now.disposal)} sub={closed ? `${monthLabel(ym)}: ${usd0(closed.disposal)}` : null} tone="amber" />
      </Tiles>
      <Two>
        <MonthBars title="Received and spent by month" data={fm.months}
          series={[{ key: 'receipts', name: 'Received', color: CH.teal }, { key: 'disposal', name: 'Spent', color: CH.amber }]} />
        <MonthBars title="Cash + bank at month end" data={fm.months} series={[{ key: 'closing', name: 'Cash + bank', color: CH.blue }]} />
      </Two>
      <RankBars title={`Biggest spending in ${monthLabel(spendYm)}`} items={items} fmt={usd0} color={CH.blue} />
      <Facts items={[
        closed && `${monthLabel(cur)} is not closed yet, so these figures can still change.`,
        closed && `Last closed month, ${monthLabel(ym)}: received ${usd0(closed.receipts)}, spent ${usd0(closed.disposal)}, cash on hand at month end ${usd0(cf.sums(ym, 'cash').closing)}.`,
      ]} />
    </Section>
  )
}

/** Attendance per day: present and absent people, plus the rate. */
export function attendanceDaily(rows, days) {
  const by = Object.fromEntries(days.map(d => [d, { date: d, d: dayShort(d), present: 0, absent: 0 }]))
  for (const r of rows || []) { const b = by[r.date]; if (!b) continue; if (r.status === 'Absent') b.absent += 1; else b.present += 1 }
  return days.map(d => by[d])
}
const rateOf = rows => { const p = rows.filter(r => r.status !== 'Absent').length; return rows.length ? (p / rows.length) * 100 : null }

export function HrSection({ range = 30 }) {
  const inStrip = useInStrip()
  const emps = useDash('employees', { order: 'name', ascending: true, select: 'id,name,status,crew' })
  const att = useDash('attendance', { order: 'date', select: 'date,employee_id,status,hours,overtime_hours' })
  const calc = useMemo(() => {
    const rows = att.rows || []
    const t = iso(new Date())
    const lastDate = rows.reduce((a, r) => (r.date <= t && r.date > a ? r.date : a), '')
    // When nothing was logged in the chosen period, show the latest period that has attendance.
    const end = rows.some(r => r.date >= iso(subDays(new Date(), range - 1)) && r.date <= t) || !lastDate ? new Date() : parseISO(lastDate)
    const days = lastDays(range, end)
    const lastYm = lastDate.slice(0, 7)
    const prevYm = lastDate ? format(subMonths(parseISO(`${lastYm}-01`), 1), 'yyyy-MM') : ''
    const mRows = rows.filter(r => r.date.startsWith(lastYm)), pRows = rows.filter(r => r.date.startsWith(prevYm))
    return {
      days, shifted: iso(end) !== t, lastDate, lastYm,
      today: rows.filter(r => r.date === t), month: mRows, rate: rateOf(mRows), prevRate: rateOf(pRows),
      ot: mRows.reduce((s, r) => s + n0(r.overtime_hours), 0),
      data: attendanceDaily(rows, days),
      absentBy: rankBy(mRows.filter(r => r.status === 'Absent'), 'employee_id', () => 1, 5),
    }
  }, [att.rows, range])
  if (emps.rows === null || att.rows === null || emps.err || att.err) return null
  const active = emps.rows.filter(e => (e.status || 'Active') === 'Active')
  const names = Object.fromEntries(emps.rows.map(e => [e.id, e.name]))
  const presentToday = calc.today.filter(r => r.status !== 'Absent').length
  const monthName = calc.lastYm ? monthLabel(calc.lastYm) : ''
  if (!att.rows.length) {
    return <Section icon={Users} title="People and attendance" to="/hr" linkText="HR" summary={`Active staff ${active.length}`}>
      <EmptyPanel text="No attendance recorded yet. Figures and graphs appear here after the first day is marked." to="/hr/attendance" action="Open attendance" /></Section>
  }
  return (
    <Section icon={Users} title="People and attendance" to="/hr" linkText="HR"
      summary={calc.today.length ? `Present today ${presentToday} / ${calc.today.length}` : `Active staff ${active.length}`}>
      <Tiles>
        <Tile label="Active staff" value={num(active.length, 0)} sub={`${emps.rows.length} on the register`} tone="teal" />
        <Tile label="Present today" value={calc.today.length ? `${presentToday} / ${calc.today.length}` : '—'}
          sub={calc.today.length ? null : (calc.lastDate ? `Last attendance ${showDate(calc.lastDate)}` : 'No attendance yet')} />
        {!inStrip('att') && <Tile label={monthName ? `Attendance rate · ${monthName}` : 'Attendance rate'} value={calc.rate === null ? '—' : `${Math.round(calc.rate)}%`}
          sub={calc.prevRate !== null ? `Month before: ${Math.round(calc.prevRate)}%` : null} tone={calc.rate !== null && calc.rate < 85 ? 'amber' : undefined} />}
        <Tile label={monthName ? `Absent days · ${monthName}` : 'Absent days'} value={num(calc.month.filter(r => r.status === 'Absent').length, 0)}
          sub={calc.ot > 0 ? `Overtime ${num(calc.ot)} h` : null} />
      </Tiles>
      <Two>
        <TrendBars title={`People per day, last ${range} days`} unit="" data={calc.data} height="h-36"
          series={[{ key: 'present', name: 'Present', color: CH.teal }, { key: 'absent', name: 'Absent', color: CH.amber }]} />
        <RankBars title={monthName ? `Most absent days · ${monthName}` : 'Most absent days'} emptyText="No absences."
          items={calc.absentBy.map(i => ({ ...i, name: names[i.name] || i.name, raw: true }))} fmt={v => num(v, 0)} color={CH.amber} />
      </Two>
      <Facts items={[calc.shifted && calc.lastDate && `Graph shows the latest ${range} days with attendance, up to ${showDate(calc.lastDate)}.`]} />
    </Section>
  )
}

export function GoldSection() {
  const inStrip = useInStrip()
  const { lang } = useLang()
  const cleanups = useDash('goldroom_cleanups', { order: 'date', select: 'date,expected_gold_g,cleaned_gold_g,status' })
  const pours = useDash('goldroom_pours', { order: 'date_of_pour', select: 'date_of_pour,bar_weight_g,loss_g,status' })
  const items = useDash('gold_items', { order: 'created_at', select: 'status,weight_g' })
  const sales = useDash('gold_sales', { order: 'sale_date', select: 'sale_date,weight_sold_g,total_amount,status' })
  const loading = [cleanups, pours, items, sales].some(t => t.rows === null)
  const k = useMemo(() => {
    if (loading) return null
    const mo = iso(startOfMonth(new Date()))
    const months = Array.from({ length: 6 }, (_, i) => format(subMonths(new Date(), 5 - i), 'yyyy-MM'))
    const series = months.map(m => ({
      m: monthShort(m),
      recovered: (cleanups.rows || []).filter(c => String(c.date).startsWith(m)).reduce((s, c) => s + n0(c.cleaned_gold_g), 0),
      expected: (cleanups.rows || []).filter(c => String(c.date).startsWith(m)).reduce((s, c) => s + n0(c.expected_gold_g), 0),
    }))
    const inSafe = (items.rows || []).filter(i => i.status === 'In safe')
    const mClean = (cleanups.rows || []).filter(c => c.date >= mo)
    const mPours = (pours.rows || []).filter(p => p.date_of_pour >= mo)
    const mSales = (sales.rows || []).filter(s => s.sale_date >= mo)
    const rec = mClean.reduce((s, c) => s + n0(c.cleaned_gold_g), 0), exp = mClean.reduce((s, c) => s + n0(c.expected_gold_g), 0)
    return { series, inSafe, safeG: inSafe.reduce((s, i) => s + n0(i.weight_g), 0), rec, exp, cleanCount: mClean.length,
      poured: mPours.reduce((s, p) => s + n0(p.bar_weight_g), 0), bars: mPours.length,
      sold: mSales.reduce((s, x) => s + n0(x.total_amount), 0), soldG: mSales.reduce((s, x) => s + n0(x.weight_sold_g), 0) }
  }, [loading, cleanups.rows, pours.rows, items.rows, sales.rows, lang])
  if (loading || cleanups.err) return null
  const g = v => `${num(v, 2)} g`
  return (
    <Section icon={Lock} title="Gold room" to="/goldroom" linkText="Gold Room" summary={`Gold in safe ${g(k.safeG)}`}>
      <Tiles>
        {!inStrip('gold') && <Tile label="Gold in safe" value={g(k.safeG)} sub={`Sealed items in safe: ${k.inSafe.length}`} tone="teal" />}
        {!inStrip('gold') && <Tile label="Recovered this month" value={g(k.rec)} sub={k.exp > 0 ? `Expected ${g(k.exp)} · ${Math.round((k.rec / k.exp) * 100)}%` : `Clean-ups this month: ${k.cleanCount}`} />}
        <Tile label="Poured this month" value={g(k.poured)} sub={`Gold bars poured: ${k.bars}`} />
        <Tile label="Sold this month" value={usd0(k.sold)} sub={k.soldG ? g(k.soldG) : null} />
      </Tiles>
      <MonthBars title="Gold recovered and expected by month (g)" data={k.series} money={false}
        series={[{ key: 'recovered', name: 'Recovered', color: CH.amber }, { key: 'expected', name: 'Expected', color: CH.grey }]} />
    </Section>
  )
}

export function SafetySection() {
  const inStrip = useInStrip()
  const { lang } = useLang()
  const inc = useDash('incidents', { order: 'date', select: 'date,type,severity,status' })
  const si = useDash('si91_log', { order: 'date', select: 'date' })
  const k = useMemo(() => {
    if (inc.rows === null || si.rows === null) return null
    const now = new Date(), t = iso(now), mo = iso(startOfMonth(now))
    const rows = (inc.rows || []).filter(r => r.date <= t)
    const last = rows.reduce((a, r) => (r.date > a ? r.date : a), '')
    const months = Array.from({ length: 6 }, (_, i) => format(subMonths(now, 5 - i), 'yyyy-MM'))
    const types = ['Incident', 'Near-Miss', 'Property Damage', 'Environmental']
    const series = months.map(m => {
      const o = { m: monthShort(m) }
      for (const ty of types) o[ty] = rows.filter(r => String(r.date).startsWith(m) && r.type === ty).length
      return o
    })
    const siDays = new Set((si.rows || []).map(r => String(r.date)).filter(d => d >= mo && d <= t)).size
    return { last, since: last ? differenceInCalendarDays(now, parseISO(last)) : null, month: rows.filter(r => r.date >= mo).length,
      open: rows.filter(r => r.status === 'Open').length, series, siDays, elapsed: differenceInCalendarDays(now, startOfMonth(now)) + 1 }
  }, [inc.rows, si.rows, lang])
  if (!k || inc.err) return null
  return (
    <Section icon={ShieldCheck} title="Safety" to="/compliance/hse" linkText="HSE" summary={k.open ? `Open incidents ${k.open}` : 'No open incidents'}>
      <Tiles>
        {!inStrip('safety') && <Tile label="Days since last incident" value={k.since === null ? '—' : num(k.since, 0)} sub={k.last ? `Last incident ${showDate(k.last)}` : 'No incidents recorded'} tone="teal" />}
        <Tile label="Incidents this month" value={num(k.month, 0)} tone={k.month ? 'amber' : undefined} />
        <Tile label="Open incidents" value={num(k.open, 0)} tone={k.open ? 'red' : undefined} />
        <Tile label="SI 91 confirmed this month" value={`${k.siDays} / ${k.elapsed}`} sub="days confirmed" tone={k.siDays < k.elapsed ? 'amber' : undefined} />
      </Tiles>
      <MonthBars title="Incidents by month and type" data={k.series} money={false} emptyText="No incidents in the last 6 months."
        series={[{ key: 'Incident', name: 'Incident', color: CH.blue }, { key: 'Near-Miss', name: 'Near-Miss', color: CH.teal },
          { key: 'Property Damage', name: 'Property Damage', color: CH.amber }, { key: 'Environmental', name: 'Environmental', color: CH.purple }]} stacked />
    </Section>
  )
}
