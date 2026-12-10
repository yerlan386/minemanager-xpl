// Which month the Finance pages open on: the last closed period, not the month in progress.
// 1. The latest month closed in "Monthly result and close" (finance_month_close).
// 2. If no month has been closed yet: the month before the newest month that has cash book
//    lines (the newest month is still being entered), or that month if it is the only one.
// 3. With no data at all: last calendar month.
import { useMemo } from 'react'
import { useRows } from '../../hooks/useRows'

export function pickClosedMonth(dataMonths, closedRows, now = new Date()) {
  const closed = (closedRows || []).map(c => String(c.month).slice(0, 7)).sort()
  if (closed.length) return closed[closed.length - 1]
  const months = [...new Set(dataMonths || [])].sort()
  if (months.length > 1) return months[months.length - 2]
  if (months.length === 1) return months[0]
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Returns '' while loading, then the YYYY-MM month to open on.
export function useClosedMonth() {
  const closed = useRows('finance_month_close', { order: 'month' })
  const totals = useRows('fin_month_totals', { order: 'period', ascending: true })
  return useMemo(() => {
    if (closed.rows === null || totals.rows === null) return ''
    const dataMonths = (totals.err ? [] : totals.rows || []).map(t => String(t.period).slice(0, 7))
    return pickClosedMonth(dataMonths, closed.err ? [] : closed.rows)
  }, [closed.rows, closed.err, totals.rows, totals.err])
}
