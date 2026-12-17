import { NotFound } from '../system/SystemPages'
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom'
import HSEPage from './HSEPage'
import RegulatoryPage from './RegulatoryPage'
// Reports (ReportsPage.jsx) is hidden for now; /compliance/reports sends people to Compliance.
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const TABS = [
  { to: '/compliance',              label: 'HSE',        exact: true, perm: 'hse', also: '/compliance/hse' },
  { to: '/compliance/regulatory',   label: 'Regulatory',              perm: 'regulatory' }
]

function ComplianceNav() {
  const loc = useLocation()
  const { user } = useAuth()
  return (
    <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
      {TABS.filter(t => can(user, t.perm)).map(t => {
        const active = (t.exact ? loc.pathname === t.to : loc.pathname.startsWith(t.to)) || (t.also && loc.pathname.startsWith(t.also))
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

export default function CompliancePage() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const onHse = can(user, 'hse') && (pathname === '/compliance' || pathname === '/compliance/' || pathname.startsWith('/compliance/hse'))
  if (!['hse', 'regulatory'].some(p => can(user, p))) {
    return <div className="text-center py-16 text-gray-500">Access restricted.</div>
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">{onHse ? 'HSE' : 'Compliance'}</h1>
      <ComplianceNav />
      <Routes>
        <Route index element={can(user, 'hse') ? <HSEPage /> : <Navigate to="regulatory" replace />} />
        <Route path="regulatory/*" element={<RegulatoryPage />} />
        <Route path="reports" element={<Navigate to="/compliance" replace />} />
        <Route path="hse/*" element={<HSEPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
