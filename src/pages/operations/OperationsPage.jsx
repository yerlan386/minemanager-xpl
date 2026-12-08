import { NotFound } from '../system/SystemPages'
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom'
import Fleet from '../fleet/Fleet'
import Purchasing from './Purchasing'
import Stores from './Stores'
import Security from './Security'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const TABS = [
  { to: '/operations/fleet',      label: 'Fleet and fuel',          perm: 'equipment' },
  { to: '/operations/stores',     label: 'Stores',                  perm: 'stores' },
  { to: '/operations/purchasing', label: 'Purchasing',              perm: ['procurement', 'procurement_request'] },
  { to: '/operations/security',   label: 'Security',                perm: 'security' }
]
const allowed = (user, t) => [].concat(t.perm).some(p => can(user, p))

function OpsNav() {
  const loc = useLocation()
  const { user } = useAuth()
  return (
    <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
      {TABS.filter(t => allowed(user, t)).map(t => {
        const active = t.exact ? loc.pathname === t.to : loc.pathname.startsWith(t.to)
        return (
          <Link key={t.to} to={t.to}
            className={`flex-1 py-2 text-sm font-semibold rounded-xl text-center transition-colors ${
              active ? 'bg-white text-navy shadow-sm' : 'text-gray-500'
            }`}>{t.label}</Link>
        )
      })}
    </div>
  )
}

export default function OperationsPage() {
  const { user } = useAuth()
  if (!can(user, 'operations') && !can(user, 'procurement_request')) {
    return <div className="text-center py-16 text-gray-500">Access restricted.</div>
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">Operations</h1>
      <OpsNav />
      <Routes>
        <Route index element={<Navigate to={can(user, 'equipment') ? 'fleet' : 'purchasing'} replace />} />
        <Route path="fleet/*" element={can(user, 'equipment') ? <Fleet /> : <Navigate to="/operations/purchasing" replace />} />
        <Route path="stores/*" element={can(user, 'stores') ? <Stores /> : <Navigate to="/operations/purchasing" replace />} />
        <Route path="procurement/*" element={<Navigate to="/operations/purchasing" replace />} />
        <Route path="equipment" element={<Navigate to="/operations/fleet" replace />} />
        <Route path="purchasing/*" element={<Purchasing />} />
        <Route path="security" element={can(user, 'security') ? <Security /> : <Navigate to="/operations" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
