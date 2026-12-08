import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react'
import { supabase, DEMO_MODE } from '../lib/supabase'
import { DEMO_USERS } from '../data/employees'
import { can, APP_ROLES } from '../lib/roles'
import { logEvent, deviceLabel } from '../lib/audit'

const AuthContext = createContext(null)
const IDLE_LOCK_MS = 30 * 60 * 1000   // lock the screen after 30 minutes idle (shared phones)

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null)
  const [loading, setLoading] = useState(true)
  const [locked, setLocked]   = useState(false)
  const [recovery, setRecovery] = useState(false)   // opened from a set-password link
  const lastActive = useRef(Date.now())

  // Read the user's profile (name, role, active). Offline: use the copy cached at the last sign-in.
  async function fetchProfile(authUser) {
    if (!authUser) return null
    const cacheKey = `mm_profile_${authUser.id}`
    const { data, error } = await supabase.from('user_profiles').select('*').eq('id', authUser.id).maybeSingle()
    if (error || !data) {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null')
      if (cached && error) return { ...authUser, ...cached }
      // No profile row: signed in, but no role. Nothing opens.
      return { ...authUser, name: authUser.email, role: null, active: false }
    }
    const role = APP_ROLES.includes(data.role) ? data.role : null
    const profile = { name: data.name, role, employeeId: data.employee_id, active: data.active !== false && !!role }
    localStorage.setItem(cacheKey, JSON.stringify(profile))
    return { ...authUser, ...profile }
  }

  useEffect(() => {
    if (DEMO_MODE) {
      const saved = localStorage.getItem('mm_session')
      if (saved) setUser(JSON.parse(saved))
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) setUser(await fetchProfile(session.user))
      setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (session?.user) setUser(await fetchProfile(session.user))
      else setUser(null)
    })
    return () => subscription.unsubscribe()
  }, [])

  // Idle lock: any touch, key or scroll counts as activity. Drafts stay on the device.
  useEffect(() => {
    if (!user) return
    const mark = () => { lastActive.current = Date.now() }
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart']
    events.forEach(e => window.addEventListener(e, mark, { passive: true }))
    const t = setInterval(() => {
      if (!locked && Date.now() - lastActive.current > IDLE_LOCK_MS) {
        setLocked(true)
        logEvent('screen_locked')
      }
    }, 30 * 1000)
    return () => { events.forEach(e => window.removeEventListener(e, mark)); clearInterval(t) }
  }, [user, locked])

  async function login(email, password) {
    if (DEMO_MODE) {
      const found = DEMO_USERS.find(u => u.email === email && u.password === password)
      if (!found) return { error: { message: 'Wrong email or password.' } }
      const session = { ...found, password: undefined }
      localStorage.setItem('mm_session', JSON.stringify(session))
      setUser(session)
      return { error: null }
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      const msg = (error.message || '').toLowerCase()
      if (msg.includes('banned')) {
        return { error: { message: 'This account is locked or switched off. Wait 15 minutes, or ask the Manager.' } }
      }
      if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
        const { data: state } = await supabase.rpc('log_signin_failure', { p_email: email, p_device: deviceLabel() })
        if (state === 'locked') {
          return { error: { message: 'Five wrong attempts. This account is locked for 15 minutes and the Manager can see it.' } }
        }
        return { error: { message: 'Wrong email or password.' } }
      }
      if (error.status === 0 || msg.includes('fetch')) {
        return { error: { message: 'No connection. Sign in again when you have signal.' } }
      }
      return { error }
    }

    if (data?.user) {
      const profile = await fetchProfile(data.user)
      if (!profile.active) {
        await supabase.auth.signOut()
        return { error: { message: 'This account has no active role. Ask the Manager to switch it on.' } }
      }
      setUser(profile)
      lastActive.current = Date.now()
      logEvent('sign_in')
    }
    return { error: null }
  }

  // Unlock after idle: check the password again without losing the screen or drafts.
  async function unlock(password) {
    const { error } = await supabase.auth.signInWithPassword({ email: user.email, password })
    if (error) {
      await supabase.rpc('log_signin_failure', { p_email: user.email, p_device: deviceLabel() })
      return { error: { message: 'Wrong password.' } }
    }
    lastActive.current = Date.now()
    setLocked(false)
    logEvent('screen_unlocked')
    return { error: null }
  }

  async function logout() {
    if (DEMO_MODE) {
      localStorage.removeItem('mm_session')
      setUser(null)
      return
    }
    await logEvent('sign_out')
    await supabase.auth.signOut()
    setUser(null)
    setLocked(false)
  }

  const finishRecovery = useCallback(() => setRecovery(false), [])

  const value = { user, loading, login, logout, locked, unlock, recovery, finishRecovery, isDemo: DEMO_MODE }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export function useHasAccess(permission) {
  const { user } = useAuth()
  return can(user, permission)
}
