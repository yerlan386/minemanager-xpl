import { NotFound } from '../system/SystemPages'
import { Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { TabBar, TabLink } from '../../components/ui/Tabs'
import HSEPage from './HSEPage'
import RegulatoryPage from './RegulatoryPage'
// Reports (ReportsPage.jsx) is hidden for now; /compliance/reports sends people to Compliance.
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const HSE_TABS = [['incidents', 'Incidents'], ['toolbox', 'Toolbox talks'], ['firstaid', 'First aid'], ['ppe', 'PPE']]

// One row of tabs for the whole HSE area: the four record types, then Regulatory (permits).
function ComplianceNav() {
  const loc = useLocation()
  const { user } = useAuth()
  const onReg = loc.pathname.startsWith('/compliance/regulatory')
  const t = new URLSearchParams(loc.search).get('t') || 'incidents'
  return (
    <TabBar label="HSE sections">
      {can(user, 'hse') && HSE_TABS.map(([key, label]) =>
        <TabLink key={key} to={`/compliance/hse?t=${key}`} active={!onReg && t === key}>{label}</TabLink>)}
      {can(user, 'regulatory') && <TabLink to="/compliance/regulatory" active={onReg}>Regulatory</TabLink>}
    </TabBar>
  )
}

export default function CompliancePage() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const onHse = can(user, 'hse') && (pathname === '/compliance' || pathname === '/compliance/' || pathname.startsWith('/compliance/hse'))
  if (!['hse', 'regulatory'].some(p => can(user, p))) {
    return <div className="text-center py-16 text-gray-600">Access restricted.</div>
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
