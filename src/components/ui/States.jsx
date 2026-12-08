// Shared list states: loading, empty, error. Every list uses these so no screen stays blank.
import { AlertTriangle } from 'lucide-react'

export function LoadingRecords({ text = 'Loading records…', dark = false }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center py-10 gap-3">
      <div className={`w-8 h-8 border-4 ${dark ? 'border-gold' : 'border-navy'} border-t-transparent rounded-full animate-spin`} />
      <p className={`text-sm font-medium ${dark ? 'text-white/80' : 'text-gray-600'}`}>{text}</p>
    </div>
  )
}

export function LoadError({ message, onRetry }) {
  return (
    <div role="alert" className="card border-red-200 bg-red-50 flex items-start gap-3">
      <AlertTriangle size={20} className="text-red-600 shrink-0 mt-0.5" />
      <div className="flex-1">
        <p className="text-sm font-semibold text-red-800">Could not load records.</p>
        {message && <p className="text-xs text-red-700 mt-0.5">{message}</p>}
      </div>
      {onRetry && <button onClick={onRetry} className="btn-outline py-2 px-3 text-sm">Try again</button>}
    </div>
  )
}

export function SuccessBanner({ children }) {
  if (!children) return null
  return (
    <div role="status" className="bg-green-50 border border-green-200 text-green-800 rounded-2xl px-4 py-3 text-sm font-semibold">
      {children}
    </div>
  )
}
