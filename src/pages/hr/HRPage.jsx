import { NotFound } from '../system/SystemPages'
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom'
import EmployeeRegister from './EmployeeRegister'
import PayrollRegister from './PayrollRegister'
import LeaveTracker from './LeaveTracker'
import CrewRoster from './CrewRoster'
import AttendanceLog from './AttendanceLog'
import DisciplinaryLog from './DisciplinaryLog'
import Timesheet from './Timesheet'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const ALL_TABS = [
  { to: '/hr',              label: 'Employees', exact: true,  perm: ['hr_full', 'onboard'] },
  { to: '/hr/payroll',      label: 'Payroll',                 perm: ['hr_full'] },
  { to: '/hr/timesheet',    label: 'Timesheet',               perm: ['timesheet'] },
  { to: '/hr/leave',        label: 'Leave',                   perm: ['hr_full'] },
  { to: '/hr/roster',       label: 'Roster',                  perm: ['hr_full', 'hr_self'] },
  { to: '/hr/attendance',   label: 'Attendance',              perm: ['hr_full', 'hr_self'] },
  { to: '/hr/disciplinary', label: 'HR Notes',                perm: ['hr_full'] }
]

const tabsFor = user => ALL_TABS.filter(t => t.perm.some(p => can(user, p)))

function HRNav({ user }) {
  const loc = useLocation()
  const tabs = tabsFor(user)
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
  const canEmployees = can(user, 'hr_full') || can(user, 'onboard')

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">HR</h1>
      <HRNav user={user} />
      <Routes>
        <Route index element={canEmployees ? <EmployeeRegister /> : <Navigate to="attendance" replace />} />
        <Route path="payroll" element={can(user, 'hr_full') ? <PayrollRegister /> : <Navigate to="/hr" replace />} />
        <Route path="timesheet" element={can(user, 'timesheet') ? <Timesheet /> : <Navigate to="/hr" replace />} />
        <Route path="leave" element={can(user, 'hr_full') ? <LeaveTracker /> : <Navigate to="/hr" replace />} />
        <Route path="roster" element={<CrewRoster />} />
        <Route path="attendance" element={<AttendanceLog />} />
        <Route path="disciplinary" element={can(user, 'hr_full') ? <DisciplinaryLog /> : <Navigate to="/hr" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
