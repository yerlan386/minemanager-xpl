import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { CheckCircle2, Circle, AlertTriangle, AlertOctagon, Plus, ClipboardList, ShoppingCart, Lock, GanttChart } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import FinanceCards from './finance/FinanceCards'
import { can } from '../lib/roles'
import { dbUpsert, dbSelect, supabase } from '../lib/supabase'
import { Badge } from '../components/ui/Badge'

function KPICard({ label, value, unit, color = 'navy' }) {
  const colors = { navy: 'border-navy/20', gold: 'border-teal/40', green: 'border-green-200' }
  return (
    <div className={`card border-l-4 ${colors[color]}`}>
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{label}</p>
      <div className="flex items-baseline gap-1 mt-1">
        <span className="text-2xl font-bold text-navy">{value ?? '—'}</span>
        {unit && <span className="text-sm text-gray-600 font-medium">{unit}</span>}
      </div>
    </div>
  )
}

function AlertItem({ severity, message }) {
  const cfg = severity === 'critical'
    ? { bg: 'bg-red-50 border-red-200', icon: AlertOctagon, text: 'text-red-700', iconColor: 'text-red-500' }
    : { bg: 'bg-amber-50 border-amber-200', icon: AlertTriangle, text: 'text-amber-700', iconColor: 'text-amber-500' }
  const Icon = cfg.icon
  return (
    <div className={`flex items-start gap-2 px-3 py-2 rounded-xl border ${cfg.bg}`}>
      <Icon size={16} className={`${cfg.iconColor} mt-0.5 shrink-0`} />
      <span className={`text-sm font-medium ${cfg.text}`}>{message}</span>
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const today = format(new Date(), 'yyyy-MM-dd')
  const [si91Confirmed, setSi91Confirmed] = useState(false)
  const [si91Row, setSi91Row] = useState(null)
  const [lastCleanup, setLastCleanup] = useState(undefined)
  const [confirming, setConfirming] = useState(false)
  const [kpis, setKpis] = useState({ tonnes: null, runtime: null })
  const [alerts, setAlerts] = useState([])

  const goldAccess = can(user, 'goldroom')
  const canManageUsers = can(user, 'users')
  const currentHour = new Date().getHours()
  const activeShift = currentHour >= 6 && currentHour < 18 ? 'Day Shift' : 'Night Shift'

  useEffect(() => {
    async function load() {
      // Load SI 91 confirmation for today
      const { data: si91 } = await dbSelect('si91_log', { date: today })
      if (si91?.length > 0) { setSi91Confirmed(true); setSi91Row(si91[0]) }

      // Production figures come from the Production Log only, so they match that list.
      if (can(user, 'shift')) {
        const { data: prod } = await dbSelect('production_logs', { date: today })
        const totTonnes  = (prod || []).reduce((s, r) => s + (parseFloat(r.ore_processed) || 0), 0)
        const totRuntime = (prod || []).reduce((s, r) => s + (parseFloat(r.plant_runtime_hrs) || 0), 0)
        if (prod?.length) setKpis({ tonnes: totTonnes.toFixed(1), runtime: totRuntime.toFixed(1) })
      }
      // Gold card: only Manager, Finance and Goldroom (the server returns nothing to anyone else).
      if (goldAccess) {
        const { data: cl } = await dbSelect('goldroom_cleanups')
        setLastCleanup((cl || []).map(c => c.date).sort().pop() || null)
      }

      // Build alerts
      const newAlerts = []
      if (!si91Confirmed) newAlerts.push({ id: 'si91', severity: 'critical', message: 'SI 91 not confirmed for today' })

      // Check handover overdue
      const shiftEnd = currentHour >= 18 ? `${today}T18:00:00` : `${today}T06:00:00`
      const { data: handovers } = await dbSelect('shift_handovers', { date: today })
      if (!handovers || handovers.length === 0) {
        const endTime = new Date(shiftEnd)
        if (new Date() > new Date(endTime.getTime() + 60 * 60 * 1000)) {
          newAlerts.push({ id: 'handover', severity: 'critical', message: 'Shift handover overdue — no handover submitted' })
        }
      }

      // Shift logs from before today that are not closed: amber alert next morning
      if (can(user, 'shift')) {
        const { data: allLogs } = await dbSelect('production_logs')
        const open = (allLogs || []).filter(l => l.date < today && (l.status || (l.submitted ? 'Submitted' : 'Draft')) !== 'Closed')
        if (open.length) newAlerts.push({ id: 'unclosed', severity: 'caution', message: `${open.length} shift log${open.length > 1 ? 's' : ''} from before today not closed (Shift → Reports)` })
      }

      // Fleet and fuel: fuel gap over the Finance limit (Manager and Finance), machines down, services overdue
      if (can(user, 'equipment')) {
        const { data: dips } = await dbSelect('fuel_dips')
        const gaps = (dips || []).filter(d => d.over_limit && !d.explanation)
        if (gaps.length && ['Manager', 'Finance'].includes(user?.role)) newAlerts.push({ id: 'fuelgap', severity: 'critical', message: `Fuel gap over the limit on ${gaps.map(d => d.date).join(', ')} (Fleet → Fuel)` })
        const { data: eq } = await dbSelect('equipment')
        const down = (eq || []).filter(m => ['Down', 'In workshop'].includes(m.status))
        if (down.length) newAlerts.push({ id: 'down', severity: 'caution', message: `Machines down: ${down.map(m => m.id).join(', ')}` })
        const { data: svc } = await dbSelect('service_due')
        const od = (svc || []).filter(x => x.service_status === 'Overdue')
        if (od.length) newAlerts.push({ id: 'svc', severity: 'critical', message: `Service overdue: ${od.map(x => x.equipment_id).join(', ')}` })
      }

      // Money: field cash nearly spent, purchase approvals waiting over 48 hours
      if (['Manager', 'Finance'].includes(user?.role)) {
        const { data: fl } = await supabase.from('cash_float_position').select('*')
        const lowF = (fl || []).filter(f => f.active && Number(f.balance) <= Number(f.limit_amount) * 0.1)
        if (lowF.length) newAlerts.push({ id: 'cash', severity: 'caution', message: `Field cash nearly spent: ${lowF.map(f => f.holder).join(', ')} (Finance → Field cash)` })
        const { data: waiting } = await supabase.from('purchase_requests').select('number,created_at').eq('status', 'Requested')
        const old = (waiting || []).filter(w => Date.now() - new Date(w.created_at).getTime() > 48 * 3600 * 1000)
        if (old.length) newAlerts.push({ id: 'prwait', severity: 'caution', message: `${old.length} purchase request${old.length > 1 ? 's' : ''} waiting for approval over 48 hours (Operations → Purchasing)` })
      }

      // Check permits
      const { data: permits } = await dbSelect('permits')
      permits?.forEach(p => {
        if (p.status !== 'Active') return
        const daysLeft = Math.floor((new Date(p.expiry_date) - new Date()) / 86400000)
        if (daysLeft < 30 && daysLeft >= 0) {
          newAlerts.push({ id: `permit_${p.id}`, severity: 'caution', message: `Permit "${p.name}" expires in ${daysLeft} days` })
        }
      })

      setAlerts(newAlerts)
    }
    load()
  }, [today, si91Confirmed])

  async function confirmSI91() {
    setConfirming(true)
    await dbUpsert('si91_log', {
      id: `si91_${today}`,
      date: today,
      confirmed_by: user?.name,
      confirmed_by_id: user?.id,
      role: user?.role,
      timestamp: new Date().toISOString(),
      shift: activeShift
    })
    setSi91Confirmed(true)
    setSi91Row({ confirmed_by: user?.name, timestamp: new Date().toISOString() })
    setConfirming(false)
  }

  return (
    <div className="space-y-5">
      {/* Date + shift banner */}
      <div className="bg-navy rounded-2xl px-5 py-4 text-white">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-white/60 text-sm">Today</p>
            <p className="text-xl font-bold">{format(new Date(), 'EEEE, d MMMM yyyy')}</p>
            <p className="text-teal font-semibold mt-0.5">{activeShift}</p>
          </div>
          <div className="text-right">
            <p className="text-white/70 text-xs">Your role</p>
            <p className="font-semibold text-sm">{user?.role}</p>
          </div>
        </div>
      </div>

      {/* SI 91 Confirmation */}
      <div className={`card border-2 ${si91Confirmed ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {si91Confirmed
              ? <CheckCircle2 size={24} className="text-green-600 shrink-0 mt-0.5" />
              : <Circle size={24} className="text-amber-500 shrink-0 mt-0.5" />
            }
            <div>
              <p className="font-bold text-sm text-gray-800">
                SI 91 of 2026 — Daily Confirmation
              </p>
              <p className="text-xs text-gray-600 mt-0.5">
                {format(new Date(), 'd MMMM yyyy')} · Statutory Instrument 91: Mining (Health, Safety &amp; Environment) Regulations
              </p>
              {si91Confirmed && (
                <p className="text-xs text-green-700 font-medium mt-1">
                  ✓ Confirmed by {si91Row?.confirmed_by || user?.name}{si91Row?.timestamp ? ` · ${format(new Date(si91Row.timestamp), 'd MMM yyyy, HH:mm')}` : ''}
                </p>
              )}
            </div>
          </div>
          {!si91Confirmed && (
            <button
              onClick={confirmSI91}
              disabled={confirming}
              className="btn-gold shrink-0 text-sm px-4 py-2.5"
            >
              {confirming ? '…' : 'Confirm'}
            </button>
          )}
        </div>
      </div>

      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide">Active Alerts</h2>
          {alerts.map(a => <AlertItem key={a.id} severity={a.severity} message={a.message} />)}
        </div>
      )}

      {/* KPI Cards */}
      {(can(user, 'shift') || goldAccess) && (
      <div>
        <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide mb-3">Today</h2>
        <div className={`grid gap-3 ${can(user, 'shift') && goldAccess ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {can(user, 'shift') && <KPICard label="Ore processed" value={kpis.tonnes} unit="t" color="navy" />}
          {can(user, 'shift') && <KPICard label="Plant run time" value={kpis.runtime} unit="h" color="green" />}
          {goldAccess && <KPICard label="Last clean-up" value={lastCleanup === undefined ? '…' : lastCleanup ? format(new Date(lastCleanup), 'd MMM') : 'None yet'} color="gold" />}
        </div>
        {can(user, 'shift') && kpis.tonnes === null && (
          <p className="text-xs text-gray-600 text-center mt-2">No production log for today yet. <Link to="/shift/production" className="underline font-semibold">Open Production Log</Link></p>
        )}
      </div>
      )}

      {can(user, 'finance') && <FinanceCards />}

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 gap-3">
          {can(user, 'shift_write') && <Link to="/shift/handover/new" className="card flex items-center gap-3 hover:border-navy hover:shadow-md transition-all border-2 border-transparent">
            <div className="w-10 h-10 rounded-xl bg-navy/10 flex items-center justify-center">
              <Plus size={20} className="text-navy" />
            </div>
            <div>
              <p className="font-semibold text-sm text-navy">New Handover</p>
              <p className="text-xs text-gray-600">Log shift changeover</p>
            </div>
          </Link>}

          {can(user, 'hse') && <Link to="/compliance" className="card flex items-center gap-3 hover:border-red-300 hover:shadow-md transition-all border-2 border-transparent">
            <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center">
              <AlertTriangle size={20} className="text-red-600" />
            </div>
            <div>
              <p className="font-semibold text-sm text-navy">Log Incident</p>
              <p className="text-xs text-gray-600">HSE report</p>
            </div>
          </Link>}

          {(can(user, 'procurement') || can(user, 'procurement_request')) && <Link to="/operations/purchasing" className="card flex items-center gap-3 hover:border-navy hover:shadow-md transition-all border-2 border-transparent">
            <div className="w-10 h-10 rounded-xl bg-teal/20 flex items-center justify-center">
              <ShoppingCart size={20} className="text-teal-dark" />
            </div>
            <div>
              <p className="font-semibold text-sm text-navy">Purchasing</p>
              <p className="text-xs text-gray-600">Purchase request</p>
            </div>
          </Link>}

          {can(user, 'planning') && <Link to="/plan" className="card flex items-center gap-3 hover:border-navy hover:shadow-md transition-all border-2 border-transparent">
            <div className="w-10 h-10 rounded-xl bg-navy/10 flex items-center justify-center">
              <GanttChart size={20} className="text-navy" />
            </div>
            <div>
              <p className="font-semibold text-sm text-navy">Start-up plan</p>
              <p className="text-xs text-gray-600">Gantt · tasks & deadlines</p>
            </div>
          </Link>}

          {goldAccess && (
            <Link to="/goldroom" className="card flex items-center gap-3 hover:border-teal hover:shadow-md transition-all border-2 border-transparent">
              <div className="w-10 h-10 rounded-xl bg-teal/20 flex items-center justify-center">
                <Lock size={20} className="text-teal-dark" />
              </div>
              <div>
                <p className="font-semibold text-sm text-navy">Gold Room</p>
                <p className="text-xs text-gray-600">Restricted access</p>
              </div>
            </Link>
          )}

          {can(user, 'reports') && <Link to="/compliance/reports" className="card flex items-center gap-3 hover:border-navy hover:shadow-md transition-all border-2 border-transparent">
            <div className="w-10 h-10 rounded-xl bg-navy/10 flex items-center justify-center">
              <ClipboardList size={20} className="text-navy" />
            </div>
            <div>
              <p className="font-semibold text-sm text-navy">Reports</p>
              <p className="text-xs text-gray-600">Generate PDFs</p>
            </div>
          </Link>}
        </div>
      </div>
    </div>
  )
}
