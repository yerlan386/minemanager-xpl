// Finance module: Manager and Finance only (the database enforces the same).
import { TabBar, TabLink } from '../../components/ui/Tabs'
import { PageTitle } from '../../components/ui/PageTitle'
import { Routes, Route, Navigate } from 'react-router-dom'
import { NotFound } from '../system/SystemPages'
// Field cash (FieldCash.jsx) is hidden for now at Earl's ask; its data and code stay.
import CashBook from './CashBook'
import CashFlow from './CashFlow'
import FinanceOverview from './FinanceOverview'
import { BudgetActual, MonthResult, FinanceSettings } from './Budget'

export default function FinancePage() {
  return (
    <div className="space-y-4">
      <PageTitle title="Finance" info="Records and checks money in US dollars. It does not replace the accounting system." />
      <TabBar label="Finance sections">
        <TabLink to="/finance" end>Summary</TabLink>
        <TabLink to="/finance/cashbook">Cash book</TabLink>
        <TabLink to="/finance/cf">Cash flow (CF Zimb)</TabLink>
        <TabLink to="/finance/budget">Budget and actual</TabLink>
        <TabLink to="/finance/month">Monthly result and close</TabLink>
        <TabLink to="/finance/settings">Limits and codes</TabLink>
      </TabBar>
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
