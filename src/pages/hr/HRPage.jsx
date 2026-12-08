import { NotFound } from '../system/SystemPages'
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom'
import EmployeeRegister from './EmployeeRegister'
import PayrollRegister from './PayrollRegister'
import DisciplinaryLog from './DisciplinaryLog'
import Roster from './Roster'
import Attendance from './Attendance'
import Leave from './Leave'
import Training from './Training'
import Camp from './Camp'
import PayInputs from './PayInputs'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

// Who sees each tab. The database enforces the same rules again.
const ALL_TABS = [
  { to: '/hr',              label: 'Employees', exact: true, perm: ['hr_full', 'onboard'], el: <EmployeeRegister /> },
  { to: '/hr/roster',       label: 'Roster',      perm: ['hr_full', 'training'], el: <Roster /> },
  { to: '/hr/attendance',   label: 'Attendance',  perm: ['hr_full'], el: <Attendance /> },
  { to: '/hr/leave',        label: 'Leave',       perm: ['hr_full'], el: <Leave /> },
  { to: '/hr/training',     label: 'Training',    perm: ['hr_full', 'training'], el: <Training /> },
  { to: '/hr/camp',         label: 'Camp',        perm: ['hr_full'], el: <Camp /> },
  { to: '/hr/pay-inputs',   label: 'Pay inputs',  perm: ['pay'], el: <PayInputs /> },
  { to: '/hr/payroll',      label: 'Payroll',     perm: ['pay'], el: <PayrollRegister /> },
  { to: '/hr/disciplinary', label: 'HR Notes',    perm: ['hr_full'], el: <DisciplinaryLog /> },
]

const tabsFor = user => ALL_TABS.filter(t => t.perm.some(p => can(user, p)))

function HRNav({ tabs }) {
  const loc = useLocation()
  return (
    <div className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-hide">
      {tabs.map(t => {
        const active = t.exact ? loc.pathname === t.to : loc.pathname.startsWith(t.to)
        return (
          <Link key={t.to} to={t.to}
            className={`shrink-0 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              active ? 'bg-navy text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}>
            {t.label}
          </Link>
        )
      })}
    </div>
  )
}

export default function HRPage() {
  const { user } = useAuth()
  const tabs = tabsFor(user)
  if (!tabs.length) {
    return <div className="text-center py-16 text-gray-500">Access restricted.</div>
  }
  const first = tabs[0].to
  const allowed = to => tabs.some(t => t.to === to)

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">HR</h1>
      <HRNav tabs={tabs} />
      <Routes>
        <Route index element={allowed('/hr') ? <EmployeeRegister /> : <Navigate to={first} replace />} />
        {ALL_TABS.filter(t => t.to !== '/hr').map(t => (
          <Route key={t.to} path={t.to.slice(4)} element={allowed(t.to) ? t.el : <Navigate to={first} replace />} />
        ))}
        <Route path="timesheet" element={<Navigate to="/hr/roster" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
