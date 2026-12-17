/** Totals for what the list below shows, at the top of the page so nobody has to scroll for them. */
export function SummaryCards({ items }) {
  const list = items.filter(Boolean)
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" aria-label="Totals for these dates">
      {list.map(i => (
        <div key={i.label} className="card">
          <p className="text-sm text-gray-600">{i.label}</p>
          <p className="text-2xl font-bold text-navy">{i.value}</p>
          {i.sub && <p className="text-xs text-gray-600">{i.sub}</p>}
        </div>))}
    </div>
  )
}
