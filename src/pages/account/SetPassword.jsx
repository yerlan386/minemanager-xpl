import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Input } from '../../components/ui/FormField'
import { Logo } from '../../components/brand/Brand'

// Used two ways: from the "set password" email link (standalone page), and from
// "Change my password" in the account menu. A person only ever sets their own password here.
export default function SetPassword({ standalone = false }) {
  const { user, loading, finishRecovery } = useAuth()
  const navigate = useNavigate()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  async function save(e) {
    e.preventDefault()
    const errs = {}
    if (pw.length < 8) errs.pw = 'Password must be at least 8 characters.'
    if (pw2 !== pw) errs.pw2 = 'The two passwords are not the same.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setSaving(false)
    if (error) { setErrors({ form: error.message.includes('different') ? 'Choose a password you have not used before.' : 'Could not save the password. The link may have expired: ask for a new one.' }); return }
    setDone(true)
    finishRecovery()
  }

  const body = (
    <div className="card space-y-4 max-w-md">
      <h1 className="text-xl font-bold text-navy">{standalone ? 'Set your password' : 'Change my password'}</h1>
      {done ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-green-800 font-semibold"><CheckCircle2 size={20} /> Password saved.</p>
          <button className="btn-primary w-full" onClick={() => navigate('/')}>Go to Dashboard</button>
        </div>
      ) : !user && !loading ? (
        <p className="text-sm text-gray-600">This link has expired or was already used. Go to the sign-in page and tap "Forgot password" to get a new one.</p>
      ) : (
        <form onSubmit={save} className="space-y-4" noValidate>
          <Input label="New password" type="password" value={pw} onChange={e => setPw(e.target.value)} error={errors.pw} autoComplete="new-password" />
          <Input label="Type it again" type="password" value={pw2} onChange={e => setPw2(e.target.value)} error={errors.pw2} autoComplete="new-password" />
          {errors.form && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{errors.form}</p>}
          <button type="submit" disabled={saving} className="btn-primary w-full">{saving ? 'Saving…' : 'Save password'}</button>
        </form>
      )}
    </div>
  )
  if (!standalone) return body
  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <Logo tone="onDark" size="lg" className="justify-center mb-6" />
        {body}
      </div>
    </div>
  )
}
