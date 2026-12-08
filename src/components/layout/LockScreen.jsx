import { useState } from 'react'
import { Lock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

// Shown after 30 minutes idle. The screen underneath (and any draft) is kept.
export function LockScreen() {
  const { user, unlock, logout } = useAuth()
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    const { error: err } = await unlock(pw)
    setBusy(false)
    if (err) setError(err.message)
    setPw('')
  }
  return (
    <div className="fixed inset-0 z-[100] bg-navy/95 flex items-center justify-center p-6">
      <form onSubmit={submit} className="bg-white rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-2xl">
        <div className="flex items-center gap-3">
          <Lock size={22} className="text-navy" />
          <div>
            <p className="font-bold text-navy">Screen locked</p>
            <p className="text-xs text-gray-600">Locked after 30 minutes idle. Your drafts are kept.</p>
          </div>
        </div>
        <p className="text-sm text-gray-700">Signed in as <strong>{user?.name}</strong></p>
        <div>
          <label htmlFor="unlock-pw" className="form-label">Password</label>
          <input id="unlock-pw" type="password" className="form-input" value={pw} onChange={e => setPw(e.target.value)} autoFocus autoComplete="current-password" />
        </div>
        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{error}</p>}
        <button type="submit" disabled={busy || !pw} className="btn-primary w-full">{busy ? 'Checking…' : 'Unlock'}</button>
        <button type="button" onClick={logout} className="w-full text-sm font-semibold text-gray-600 py-2">Sign out instead</button>
      </form>
    </div>
  )
}
