// Goldroom chain (build guide step 3): clean-up -> container -> safe -> custody -> sale,
// pours, safe checks, monthly reconciliation. Manager, Finance and Goldroom only.
// The server enforces every rule; the screens show the same rules beside each field.
import { NavLink, Routes, Route } from 'react-router-dom'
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
  const cls = ({ isActive }) => `whitespace-nowrap px-3 py-2 text-sm font-semibold rounded-xl transition-colors ${
    isActive ? 'bg-white text-navy shadow-sm' : 'text-gray-600'}`
  return (
    <nav aria-label="Goldroom sections" className="flex gap-1 bg-gray-100 rounded-xl p-1 overflow-x-auto">
      {TABS.map(([to, label, end]) => <NavLink key={to} to={to} end={end} className={cls}>{label}</NavLink>)}
    </nav>
  )
}

export default function GoldRoom() {
  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-teal/20 flex items-center justify-center"><ShieldAlert size={22} className="text-teal" /></div>
        <div>
          <h1 className="text-xl font-bold text-navy">Gold Room</h1>
          <p className="text-xs text-gray-600">Manager · Finance · Goldroom only. Nothing here can be deleted.</p>
        </div>
      </div>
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
