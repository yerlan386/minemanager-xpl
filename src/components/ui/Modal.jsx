import { X } from 'lucide-react'
import { useEffect, useState } from 'react'

export function Modal({ open, onClose, title, children, size = 'md', z = 'z-50' }) {
  useEffect(() => {
    if (open) document.body.style.overflow = 'hidden'
    else document.body.style.overflow = ''
    return () => { document.body.style.overflow = '' }
  }, [open])

  if (!open) return null
  const widths = { sm: 'max-w-md', md: 'max-w-3xl', lg: 'max-w-5xl', xl: 'max-w-7xl' }
  return (
    <div className={`fixed inset-0 ${z} flex items-end sm:items-center justify-center p-0 sm:p-4`}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className={`relative bg-white w-full ${widths[size]} rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto`}>
        {title && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
            <h2 className="text-lg font-bold text-navy">{title}</h2>
            <button onClick={onClose} className="p-2 rounded-xl hover:bg-gray-100 text-gray-600 transition-colors">
              <X size={20} />
            </button>
          </div>
        )}
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', danger = false }) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <p className="text-gray-600 mb-6">{message}</p>
      <div className="flex gap-3">
        <button onClick={onClose} className="btn-outline flex-1">Cancel</button>
        <button onClick={onConfirm} className={`flex-1 ${danger ? 'btn-danger' : 'btn-primary'}`}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}

/**
 * In-app "are you sure?" box that shows what will be removed (replaces the browser pop-up).
 * const [ask, dialog] = useConfirm(); if (!(await ask({ title, rows: [['Date', 'Tue 8 Dec'], ...] }))) return
 * Render {dialog} once in the page.
 */
export function useConfirm() {
  const [st, setSt] = useState(null)
  const ask = opts => new Promise(res => setSt({ confirmLabel: 'Delete', danger: true, ...opts, res }))
  const close = v => { st?.res(v); setSt(null) }
  const dialog = (
    <Modal open={!!st} onClose={() => close(false)} title={st?.title} size="sm" z="z-[60]">
      {st?.message && <p className="text-gray-600 mb-3">{st.message}</p>}
      {st?.rows?.length > 0 && (
        <dl className="bg-slate rounded-xl p-3 mb-3 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
          {st.rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-gray-600">{k}</dt><dd className="font-semibold text-navy break-words">{v}</dd></div>))}
        </dl>)}
      {st?.danger && <p className="text-xs text-gray-600 mb-4">This cannot be undone.</p>}
      <div className="flex gap-3">
        <button onClick={() => close(false)} className="btn-outline flex-1">Cancel</button>
        <button onClick={() => close(true)} className={`flex-1 ${st?.danger ? 'btn-danger' : 'btn-primary'}`}>{st?.confirmLabel}</button>
      </div>
    </Modal>
  )
  return [ask, dialog]
}
