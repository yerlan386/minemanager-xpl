// App-reported events for the audit history (sign in, export, reset link ...).
// Row changes are recorded by the database itself; this covers what only the app sees.
import { supabase, DEMO_MODE } from './supabase'

export function deviceLabel() {
  if (typeof navigator === 'undefined') return null
  const ua = navigator.userAgent || ''
  const kind = /Mobi|Android|iPhone/i.test(ua) ? 'Phone' : 'Computer'
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS'
    : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : ''
  return [kind, os, browser].filter(Boolean).join(' · ')
}

export async function logEvent(action, details = null) {
  if (DEMO_MODE || !navigator.onLine) return
  try {
    await supabase.rpc('log_event', { p_action: action, p_details: details, p_device: deviceLabel(), p_place: null })
  } catch { /* audit must never block the user */ }
}
