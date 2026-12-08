// Shared bits for Finance, Stores and Purchasing screens.
import { useAuth } from '../../context/AuthContext'
import { useRows } from '../../hooks/useRows'

export const CURRENCIES = ['USD', 'ZiG', 'ZAR']
export const URGENCY = ['Routine', 'Urgent', 'Critical']

export function useMoneyRole() {
  const { user } = useAuth()
  const r = user?.role
  return {
    user, name: user?.name || '',
    isManager: r === 'Manager', isFinance: r === 'Finance', isEngineer: r === 'Engineer',
    money: r === 'Manager' || r === 'Finance',
    storesWrite: r === 'Manager' || r === 'Engineer',
  }
}

/** Site settings as a { key: value } map. */
export function useSettings() {
  const s = useRows('site_settings', { order: 'key', ascending: true })
  const map = Object.fromEntries((s.rows || []).map(r => [r.key, r.value === null ? null : Number(r.value)]))
  return { ...s, map }
}

/** Who must approve a purchase of this total (mirrors purchase_needs on the server). */
export function approverFor(total, map) {
  const m = map.approval_limit_manager ?? 200
  const f = map.approval_limit_finance ?? 5000
  if (total <= m) return 'Manager or Finance'
  if (total <= f) return 'Finance'
  return 'Manager and Finance'
}

export const usd = v => (v === null || v === undefined || v === '' ? '—'
  : `${Number(v) < 0 ? '-' : ''}$${Math.abs(Number(v)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

export const moneyColor = s => ({
  Entered: 'amber', Checked: 'green', Queried: 'red',
  Requested: 'amber', 'Sent back': 'amber', Rejected: 'red', Approved: 'blue', Received: 'green',
  Ordered: 'blue', Delivered: 'blue', Invoiced: 'amber', Paid: 'green', Cancelled: 'gray',
}[s] || 'gray')

export const sameName = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

/** Download rows as a CSV file. */
export function downloadCsv(filename, rows) {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const esc = v => { const t = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}
