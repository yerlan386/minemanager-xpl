// Main Dashboard (reworked 12 Dec 2026 at Earl's ask): a slim header, open alerts,
// then one panel per working area - stripping/earthmoving, washing, yellow fleet and
// finance - with today / week / month figures and a 14-day graph. Shift, Operations and
// Compliance widgets were dropped with those menu items; each role still gets its own
// server cards (HR, Goldroom, HSE, Engineer checks) under "Other checks".
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { CheckCircle2, Circle, Mountain, Waves, Truck, BookOpen, GanttChart, Lock, ClipboardList } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { AlertsPanel } from '../components/dashboard/AlertsPanel'
import { RoleCards } from '../components/dashboard/RoleCards'
import { EarthmovingSection, WashingSection, FleetSection, FinanceSection } from '../components/dashboard/Sections'
import { can } from '../lib/roles'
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
      <button onClick={confirm} disabled={busy} className="btn-gold text-sm px-3 py-1.5 min-h-0 shrink-0">{busy ? '…' : 'Confirm'}</button>
    </div>
  )
}

function QuickLink({ to, icon: Icon, label }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1.5 rounded-full border border-navy/20 bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:border-navy hover:shadow-sm">
      <Icon size={16} className="text-teal-dark" />{label}
    </Link>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const hour = new Date().getHours()
  const shift = hour >= 6 && hour < 18 ? 'Day shift' : 'Night shift'
  const earth = can(user, 'earthmoving')
  const fleet = can(user, 'equipment')
  const money = can(user, 'finance')

  return (
    <div className="space-y-4">
      <div className="bg-navy rounded-2xl px-4 py-3 text-white flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-lg font-bold font-display">{format(new Date(), 'EEEE, d MMMM yyyy')}</p>
        <p className="text-sm"><span className="text-teal font-semibold">{shift}</span> <span className="text-white/70">·</span> <span>{user?.role}</span></p>
      </div>

      <div className="flex flex-wrap gap-2">
        {earth && <QuickLink to="/earthmoving" icon={Mountain} label="Log earthmoving" />}
        {earth && <QuickLink to="/washing" icon={Waves} label="Log washing" />}
        {fleet && <QuickLink to="/fleet/hours" icon={Truck} label="Machine hours" />}
        {money && <QuickLink to="/finance/cashbook" icon={BookOpen} label="Cash book" />}
        {can(user, 'planning') && <QuickLink to="/plan" icon={GanttChart} label="Start-up plan" />}
        {can(user, 'goldroom') && <QuickLink to="/goldroom" icon={Lock} label="Gold Room" />}
        {can(user, 'hse') && <QuickLink to="/compliance/hse" icon={ClipboardList} label="HSE" />}
      </div>

      {can(user, 'hse') && <Si91Strip user={user} />}

      <AlertsPanel />

      <div className="grid gap-4 xl:grid-cols-2">
        {earth && <EarthmovingSection />}
        {earth && <WashingSection />}
        {fleet && <FleetSection money={money} />}
        {money && <FinanceSection />}
      </div>

      {user?.role !== 'Finance' && <RoleCards />}
    </div>
  )
}
