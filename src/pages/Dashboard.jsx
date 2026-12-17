// Main Dashboard (reworked 12 Dec 2026 at Earl's ask): a slim header, open alerts,
// then one panel per working area - stripping/earthmoving, washing, yellow fleet and
// finance - with today / week / month figures and a 14-day graph. Shift, Operations and
// Compliance widgets were dropped with those menu items; each role still gets its own
// server cards (HR, Goldroom, HSE, Engineer checks) under "Other checks".
// 17 Dec 2026: headline KPI strip with trends and sparklines, one period switch for every
// graph (14 / 30 / 90 days), and People, Gold room and Safety panels for the roles that see them.
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { CheckCircle2, Circle, Mountain, Waves, Truck, BookOpen, GanttChart, Lock, ClipboardList } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { AlertsPanel } from '../components/dashboard/AlertsPanel'
import { RoleCards } from '../components/dashboard/RoleCards'
import { EarthmovingSection, WashingSection, FleetSection, FinanceSection, HrSection, GoldSection, SafetySection } from '../components/dashboard/Sections'
import { HeadlineKpis } from '../components/dashboard/HeadlineKpis'
import { DashDataProvider, RangeTabs, RANGES } from '../components/dashboard/charts'
import { can, seesGold } from '../lib/roles'
import { dbUpsert, dbSelect } from '../lib/supabase'

/** SI 91 daily confirmation, as one slim line. */
function Si91Strip({ user }) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const [row, setRow] = useState(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => { dbSelect('si91_log', { date: today }).then(({ data }) => setRow(data?.[0] || null)).catch(() => setRow(null)) }, [today])
  if (row === undefined) return null
  async function confirm() {
    setBusy(true)
    const r = { id: `si91_${today}`, date: today, confirmed_by: user?.name, confirmed_by_id: user?.id, role: user?.role,
      timestamp: new Date().toISOString(), shift: new Date().getHours() >= 6 && new Date().getHours() < 18 ? 'Day Shift' : 'Night Shift' }
    await dbUpsert('si91_log', r)
    setRow(r); setBusy(false)
  }
  return row ? (
    <div className="flex items-center gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-xl px-3 py-2">
      <CheckCircle2 size={18} className="shrink-0" />
      <span><span>SI 91 confirmed today by</span> {row.confirmed_by}{row.timestamp ? ` · ${format(new Date(row.timestamp), 'HH:mm')}` : ''}</span>
    </div>
  ) : (
    <div className="flex items-center gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
      <Circle size={18} className="shrink-0 text-amber-500" />
      <span className="flex-1">SI 91 daily safety confirmation not done yet</span>
      <button onClick={confirm} disabled={busy} className="btn-gold text-sm px-3 py-1.5 min-h-[44px] sm:min-h-0 shrink-0">{busy ? '…' : 'Confirm'}</button>
    </div>
  )
}

// On phones only the first three show (the bottom bar already reaches every section).
function QuickLink({ to, icon: Icon, label, phone = true }) {
  return (
    <Link to={to} className={`${phone ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-1.5 rounded-full border border-navy/20 bg-white px-3 min-h-[44px] sm:min-h-[36px] text-sm font-semibold text-navy hover:border-navy hover:shadow-sm`}>
      <Icon size={16} className="text-teal-dark" />{label}
    </Link>
  )
}

const RANGE_KEY = 'mm_dash_range'

export default function Dashboard() {
  const { user } = useAuth()
  const hour = new Date().getHours()
  const shift = hour >= 6 && hour < 18 ? 'Day shift' : 'Night shift'
  const earth = can(user, 'earthmoving')
  const fleet = can(user, 'equipment')
  const money = can(user, 'finance')
  const [range, setRangeState] = useState(() => { const v = Number(localStorage.getItem(RANGE_KEY)); return RANGES.includes(v) ? v : 30 })
  const setRange = v => { setRangeState(v); localStorage.setItem(RANGE_KEY, String(v)) }

  return (
    <DashDataProvider>
    <div className="space-y-4">
      <div className="bg-navy rounded-2xl px-4 py-3 text-white flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-lg font-bold font-display leading-tight">{format(new Date(), 'EEEE, d MMMM yyyy')}</p>
          <p className="text-sm"><span className="text-teal font-semibold">{shift}</span> <span className="text-white/70">·</span> <span>{user?.role}</span></p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-white/70">Graphs</span>
          <RangeTabs value={range} onChange={setRange} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          earth && { to: '/earthmoving?new=1', icon: Mountain, label: 'Log earthmoving' },
          earth && { to: '/washing?new=1', icon: Waves, label: 'Log washing' },
          fleet && { to: '/fleet/hours?new=1', icon: Truck, label: 'Log machine hours' },
          money && { to: '/finance/cashbook?new=1', icon: BookOpen, label: 'Add cash book line' },
          can(user, 'goldroom_write') && { to: '/goldroom/cleanups/new', icon: Lock, label: 'New clean-up' },
          can(user, 'hse_write') && { to: '/compliance/hse?t=incidents&new=1', icon: ClipboardList, label: 'Report incident' },
          can(user, 'planning') && { to: '/plan', icon: GanttChart, label: 'Start-up plan' },
          can(user, 'goldroom') && !can(user, 'goldroom_write') && { to: '/goldroom', icon: Lock, label: 'Gold Room' },
        ].filter(Boolean).map((q, i) => <QuickLink key={q.to} {...q} phone={i < 3} />)}
      </div>

      {can(user, 'hse') && <Si91Strip user={user} />}

      <HeadlineKpis user={user} />

      <AlertsPanel />

      <div className="grid gap-4 xl:grid-cols-2">
        {earth && <EarthmovingSection range={range} />}
        {earth && <WashingSection range={range} />}
        {fleet && <FleetSection money={money} range={range} />}
        {money && <FinanceSection />}
        {can(user, 'hr_full') && <HrSection range={range} />}
        {seesGold(user) && <GoldSection />}
        {can(user, 'hse') && <SafetySection />}
      </div>

      {user?.role !== 'Finance' && <RoleCards />}
    </div>
    </DashDataProvider>
  )
}
