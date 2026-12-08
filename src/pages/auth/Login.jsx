import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { supabase, DEMO_MODE } from '../../lib/supabase'
import { Logo } from '../../components/brand/Brand'
import { LanguageSwitch } from '../../i18n/LanguageContext'

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ email: '', password: '' })
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(''); setInfo('')
    setLoading(true)
    const { error: err } = await login(form.email.trim(), form.password)
    setLoading(false)
    if (err) setError(err.message)
    else navigate('/')
  }

  // A person resets only their own password, through a link sent to their own email.
  async function forgot() {
    setError(''); setInfo('')
    if (!form.email.trim()) { setError('Enter your email first, then tap "Forgot password".'); return }
    if (DEMO_MODE) return
    const { error: err } = await supabase.auth.resetPasswordForEmail(form.email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`
    })
    if (err) setError('Could not send the link. Check the email and try again.')
    else setInfo('If this email has an account, a link to set a new password is on its way.')
  }

  return (
    <div className="min-h-screen bg-navy flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="flex justify-end mb-4"><LanguageSwitch dark /></div>
        <div className="text-center mb-8">
          <Logo tone="onDark" size="lg" className="justify-center" />
          <p className="text-white/60 text-sm mt-4">Celestium Corporate Ltd · Njeni, Zimbabwe</p>
        </div>

        <div className="bg-white rounded-2xl p-6 shadow-2xl">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="form-label">Email</label>
              <input id="email" type="email" className="form-input" placeholder="you@celestium.zw"
                value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
                autoComplete="email" />
            </div>
            <div>
              <label htmlFor="password" className="form-label">Password</label>
              <div className="relative">
                <input id="password" type={showPw ? 'text' : 'password'} className="form-input pr-12"
                  placeholder="••••••••" value={form.password}
                  onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                  autoComplete="current-password" />
                <button type="button" onClick={() => setShowPw(p => !p)} aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700 p-2">
                  {showPw ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            {error && <p role="alert" className="text-red-700 text-sm font-medium bg-red-50 px-3 py-2 rounded-xl">{error}</p>}
            {info && <p className="text-green-800 text-sm font-medium bg-green-50 px-3 py-2 rounded-xl">{info}</p>}
            <button type="submit" disabled={loading || !form.email || !form.password} className="btn-primary w-full text-base py-4">
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
            <button type="button" onClick={forgot} className="w-full text-sm font-semibold text-navy underline py-2">
              Forgot password
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
