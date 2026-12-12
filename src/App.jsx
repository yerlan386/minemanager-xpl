import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AppShell } from './components/layout/AppShell'
import Login from './pages/auth/Login'
import Dashboard from './pages/Dashboard'
import ShiftPage from './pages/shift/ShiftPage'
import HRPage from './pages/hr/HRPage'
import OperationsPage from './pages/operations/OperationsPage'
import CompliancePage from './pages/compliance/CompliancePage'
import GoldRoom from './pages/goldroom/GoldRoom'
import UserManagement from './pages/admin/UserManagement'
import AuditHistory from './pages/admin/AuditHistory'
import FinancePage from './pages/finance/FinancePage'
import Fleet from './pages/fleet/Fleet'
import Earthmoving from './pages/earthmoving/Earthmoving'
import Washing from './pages/washing/Washing'
import PlanningPage from './pages/planning/PlanningPage'
import SetPassword from './pages/account/SetPassword'
import { NotFound, NoAccess } from './pages/system/SystemPages'
import { LockScreen } from './components/layout/LockScreen'
import { LoadingRecords } from './components/ui/States'
import { can } from './lib/roles'

function FullScreenLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-navy">
      <LoadingRecords dark text="Loading…" />
    </div>
  )
}

function RequireAuth({ children }) {
  const { user, loading, locked, recovery } = useAuth()
  if (loading) return <FullScreenLoading />
  if (recovery) return <Navigate to="/reset-password" replace />
  if (!user) return <Navigate to="/login" replace />
  if (user.active === false) return <NoAccess inactive />
  return <>{children}{locked && <LockScreen />}</>
}

// A direct link to a module the role may not use shows "No access" (the server refuses the data too).
function RequireAccess({ perm, children }) {
  const { user } = useAuth()
  const perms = Array.isArray(perm) ? perm : [perm]
  return perms.some(p => can(user, p)) ? children : <NoAccess />
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<SetPassword standalone />} />
      <Route path="/" element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="shift/*" element={<RequireAccess perm="shift"><ShiftPage /></RequireAccess>} />
        <Route path="hr/*" element={<RequireAccess perm={['hr_full', 'onboard', 'training']}><HRPage /></RequireAccess>} />
        <Route path="operations/*" element={<RequireAccess perm={['operations', 'procurement_request']}><OperationsPage /></RequireAccess>} />
        <Route path="compliance/*" element={<RequireAccess perm={['hse', 'regulatory']}><CompliancePage /></RequireAccess>} />
        <Route path="goldroom/*" element={<RequireAccess perm="goldroom"><GoldRoom /></RequireAccess>} />
        <Route path="finance/*" element={<RequireAccess perm="finance"><FinancePage /></RequireAccess>} />
        <Route path="earthmoving/*" element={<RequireAccess perm="earthmoving"><Earthmoving /></RequireAccess>} />
        <Route path="washing" element={<RequireAccess perm="earthmoving"><Washing /></RequireAccess>} />
        <Route path="fleet/*" element={<RequireAccess perm="equipment"><Fleet /></RequireAccess>} />
        <Route path="plan" element={<RequireAccess perm="planning"><PlanningPage /></RequireAccess>} />
        <Route path="admin/users" element={<RequireAccess perm="users"><UserManagement /></RequireAccess>} />
        <Route path="admin/audit" element={<RequireAccess perm="audit"><AuditHistory /></RequireAccess>} />
        <Route path="account/password" element={<SetPassword />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}
