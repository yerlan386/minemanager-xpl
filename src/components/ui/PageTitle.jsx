// Page heading with an optional (i) button. The explanation opens on demand instead of
// taking space above the tabs on every visit.
import { useState } from 'react'
import { Info } from 'lucide-react'

export function PageTitle({ title, info, icon, actions }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        {icon}
        <h1 className="text-xl font-bold text-navy">{title}</h1>
        {info && (
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={`About ${title}`}
            title={`About ${title}`} className="w-11 h-11 -my-2 inline-flex items-center justify-center rounded-full text-gray-600 hover:text-navy hover:bg-white">
            <Info size={18} />
          </button>
        )}
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      {info && open && <p className="text-sm text-gray-700 bg-white border border-gray-200 rounded-xl px-3 py-2">{info}</p>}
    </div>
  )
}
