// Dashboard cards for the Manager and Finance: field cash, budget against actual this month,
// unpaid invoices, open purchase orders and cost per gram.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { useRows } from '../../hooks/useRows'
import { opsSelect, opsRpc } from '../../lib/ops'
import { usd } from './common'

export default function FinanceCards() {
  const month = format(new Date(), 'yyyy-MM')
  const floats = useRows('cash_float_position', { order: 'holder', ascending: true })
  const pr = useRows('purchase_requests', { order: 'created_at' })
  const [sum, setSum] = useState(null); const [budget, setBudget] = useState(null)
  useEffect(() => {
    opsRpc('finance_month_summary', { p_month: `${month}-01` }).then(r => setSum(r?.[0] || null)).catch(() => setSum(null))
    opsSelect('budgets', { match: { month: `${month}-01` } }).then(r => setBudget(r.reduce((s, b) => s + Number(b.amount || 0), 0))).catch(() => setBudget(null))
  }, [month])
  const cash = (floats.rows || []).reduce((s, f) => s + Number(f.balance || 0), 0)
  const unpaid = (pr.rows || []).filter(p => p.status === 'Invoiced')
  const openPo = (pr.rows || []).filter(p => ['Ordered', 'Delivered'].includes(p.status))
  const card = (to, label, value, sub) => (
    <Link to={to} className="card hover:shadow-md"><p className="text-xs text-gray-600">{label}</p><p className="text-lg font-bold text-navy">{value}</p>{sub && <p className="text-xs text-gray-500">{sub}</p>}</Link>)
  return (
    <div>
      <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide mb-3">Finance</h2>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {card('/finance/field', 'Field cash balance', floats.rows ? usd(cash) : '…', `${(floats.rows || []).length} float(s)`)}
        {card('/finance/budget', 'This month: actual / budget', sum ? usd(sum.operating_costs) : '…', budget ? `of ${usd(budget)} budget` : 'no budget set')}
        {card('/finance/month', 'Unpaid invoices', usd(unpaid.reduce((s, p) => s + Number(p.invoice_amount || 0), 0)), `${unpaid.length} purchase invoice(s)`)}
        {card('/operations/purchasing', 'Open purchase orders', usd(openPo.reduce((s, p) => s + Number(p.order_amount || 0), 0)), `${openPo.length} order(s)`)}
        {card('/finance/month', 'Cost per gram', sum?.cost_per_gram ? usd(sum.cost_per_gram) : '—', 'this month')}
      </div>
    </div>
  )
}
