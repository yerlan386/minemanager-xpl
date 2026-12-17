// Goldroom chain (build guide step 3): clean-up -> container -> safe -> custody -> sale,
// pours, safe checks, monthly reconciliation. Manager, Finance and Goldroom only.
// The server enforces every rule; the screens show the same rules beside each field.
import { Routes, Route } from 'react-router-dom'
import { TabBar, TabLink } from '../../components/ui/Tabs'
import { PageTitle } from '../../components/ui/PageTitle'
import { ShieldAlert } from 'lucide-react'
import { NotFound } from '../system/SystemPages'
import { CleanupList, CleanupForm, CleanupDetail } from './Cleanups'
import { SafeRegister } from './Safe'
import { PourList, PourForm, PourDetail } from './Pours'
import { SaleList, SaleForm, SaleDetail } from './Sales'
import { Reconciliation } from './Reconciliation'
import { ItemTrace } from './ItemTrace'
import { GoldSettings } from './GoldSettings'

const TABS = [
  ['/goldroom', 'Clean-ups', true], ['/goldroom/safe', 'Safe'], ['/goldroom/pours', 'Pours'],
  ['/goldroom/sales', 'Sales'], ['/goldroom/reconciliation', 'Reconciliation'], ['/goldroom/settings', 'Blocks & scales'],
]

function Tabs() {
  return (
    <TabBar label="Goldroom sections">
      {TABS.map(([to, label, end]) => <TabLink key={to} to={to} end={end}>{label}</TabLink>)}
    </TabBar>
  )
}

export default function GoldRoom() {
  return (
    <div className="space-y-4">
      <PageTitle title="Gold Room" info="Manager · Finance · Goldroom only. Nothing here can be deleted."
        icon={<div className="w-10 h-10 rounded-xl bg-teal/20 flex items-center justify-center"><ShieldAlert size={22} className="text-teal-dark" /></div>} />
      <Tabs />
      <Routes>
        <Route index element={<CleanupList />} />
        <Route path="cleanups/new" element={<CleanupForm />} />
        <Route path="cleanups/:id" element={<CleanupDetail />} />
        <Route path="cleanups/:id/edit" element={<CleanupForm />} />
        <Route path="safe" element={<SafeRegister />} />
        <Route path="pours" element={<PourList />} />
        <Route path="pours/new" element={<PourForm />} />
        <Route path="pours/:id" element={<PourDetail />} />
        <Route path="pours/:id/edit" element={<PourForm />} />
        <Route path="sales" element={<SaleList />} />
        <Route path="sales/new" element={<SaleForm />} />
        <Route path="sales/:id" element={<SaleDetail />} />
        <Route path="sales/:id/edit" element={<SaleForm />} />
        <Route path="reconciliation" element={<Reconciliation />} />
        <Route path="item/:id" element={<ItemTrace />} />
        <Route path="settings" element={<GoldSettings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
