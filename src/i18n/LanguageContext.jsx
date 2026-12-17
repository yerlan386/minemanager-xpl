import { createContext, useContext, useEffect, useState } from 'react'
import { startTranslator, stopTranslator, makeTranslate } from './translator'

// The choice is kept on this device (browser storage), so it is the same before and after sign-in.
const KEY = 'mm_lang'
const LangCtx = createContext({ lang: 'en', setLang: () => {} })

const nativeNumber = Number.prototype.toLocaleString
const nativeDate = Date.prototype.toLocaleDateString
const nativeTime = Date.prototype.toLocaleTimeString
const nativeDateTime = Date.prototype.toLocaleString
const nativeConfirm = window.confirm.bind(window)
const nativeAlert = window.alert.bind(window)

// Numbers and dates formatted with the browser default follow the chosen language.
function setFormatLocale(lang, tr) {
  if (lang === 'ru') {
    const loc = (l) => (l === undefined ? 'ru-RU' : l)
    Number.prototype.toLocaleString = function (l, o) { return nativeNumber.call(this, loc(l), o) }
    Date.prototype.toLocaleDateString = function (l, o) { return nativeDate.call(this, loc(l), o) }
    Date.prototype.toLocaleTimeString = function (l, o) { return nativeTime.call(this, loc(l), o) }
    Date.prototype.toLocaleString = function (l, o) { return nativeDateTime.call(this, loc(l), o) }
    window.confirm = (m) => nativeConfirm(tr(String(m ?? '')))
    window.alert = (m) => nativeAlert(tr(String(m ?? '')))
  } else {
    Number.prototype.toLocaleString = nativeNumber
    Date.prototype.toLocaleDateString = nativeDate
    Date.prototype.toLocaleTimeString = nativeTime
    Date.prototype.toLocaleString = nativeDateTime
    window.confirm = nativeConfirm
    window.alert = nativeAlert
  }
}

let translatePromise = null
const loadTranslate = () => (translatePromise ||= Promise.all([import('./ru-dict.js'), import('./ru-extra.js'), import('./ru-fleet-earth.js'), import('./ru-finance.js'), import('./ru-dashboard.js'), import('./ru-ux.js'), import('./ru-polish.js')])
  .then(([d, x, f, fin, dash, ux, pol]) => makeTranslate({ exact: d.exact, templates: [...pol.polishTemplates, ...ux.uxTemplates, ...dash.dashboardTemplates, ...fin.financeTemplates, ...f.fleetEarthTemplates, ...d.templates] },
    { extraExact: { ...x.extraExact, ...f.fleetEarthExact, ...fin.financeExact, ...dash.dashboardExact, ...ux.uxExact, ...pol.polishExact }, phrases: x.phrases })))

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try { return localStorage.getItem(KEY) === 'ru' ? 'ru' : 'en' } catch { return 'en' }
  })

  useEffect(() => {
    document.documentElement.lang = lang
    let cancelled = false
    if (lang === 'ru') {
      loadTranslate().then((tr) => { if (!cancelled) { setFormatLocale('ru', tr); startTranslator(tr) } })
    } else {
      setFormatLocale('en'); stopTranslator()
    }
    return () => { cancelled = true }
  }, [lang])

  const setLang = (l) => {
    try { localStorage.setItem(KEY, l) } catch { /* private mode */ }
    setLangState(l)
  }
  return <LangCtx.Provider value={{ lang, setLang }}>{children}</LangCtx.Provider>
}

export const useLang = () => useContext(LangCtx)

// EN | RU switch. Its own labels are never translated.
export function LanguageSwitch({ dark = false, className = '' }) {
  const { lang, setLang } = useLang()
  const base = dark ? 'bg-white/10 border-white/20' : 'bg-slate border-gray-200'
  const btn = (code, label) => (
    <button type="button" onClick={() => setLang(code)} aria-pressed={lang === code}
      title={code === 'en' ? 'English' : 'Русский'}
      className={`hit px-2.5 py-1 rounded-full text-xs font-bold min-h-[32px] transition-colors ${lang === code
        ? 'bg-teal text-navy' : dark ? 'text-white/70 hover:text-white' : 'text-gray-600 hover:text-navy'}`}>
      {label}
    </button>
  )
  return (
    <div data-no-translate role="group" aria-label="Language / Язык"
      className={`inline-flex items-center gap-0.5 rounded-full border p-0.5 ${base} ${className}`}>
      {btn('en', 'EN')}{btn('ru', 'RU')}
    </div>
  )
}
