// Finance module: Manager and Finance only (the database enforces the same).
import { NavLink, Routes, Route, Navigate } from 'react-router-dom'
import { NotFound } from '../system/SystemPages'
// Field cash (FieldCash.jsx) is hidden for now at Earl's ask; its data and code stay.
import CashBook from './CashBook'
import CashFlow from './CashFlow'
import FinanceOverview from './FinanceOverview'
import { BudgetActual, MonthResult, FinanceSettings } from './Budget'

export default function FinancePage() {
  const cls = ({ isActive }) => `px-3 py-1.5 text-sm font-semibold rounded-lg ${isActive ? 'bg-navy text-white' : 'bg-white text-gray-700 border'}`
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">Finance</h1>
      <p className="text-sm text-gray-600">Records and checks money in US dollars. It does not replace the accounting system.</p>
      <div className="flex flex-wrap gap-2">
        <NavLink to="/finance" end className={cls}>Summary</NavLink>
        <NavLink to="/finance/cashbook" className={cls}>Cash book</NavLink>
        <NavLink to="/finance/cf" className={cls}>Cash flow (CF Zimb)</NavLink>
        <NavLink to="/finance/budget" className={cls}>Budget and actual</NavLink>
        <NavLink to="/finance/month" className={cls}>Monthly result and close</NavLink>
        <NavLink to="/finance/settings" className={cls}>Limits and codes</NavLink>
      </div>
      <Routes>
        <Route index element={<FinanceOverview />} />
        <Route path="field" element={<Navigate to="/finance" replace />} />
        <Route path="cashbook" element={<CashBook />} />
        <Route path="cf" element={<CashFlow />} />
        <Route path="budget" element={<BudgetActual />} />
        <Route path="month" element={<MonthResult />} />
        <Route path="settings" element={<FinanceSettings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
