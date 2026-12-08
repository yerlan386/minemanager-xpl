// Translates the rendered page in place. React keeps rendering English; this watches the
// DOM and swaps each known English text (and placeholder/title/aria-label) for Russian.
// The English original is kept so switching back to English restores it.

const ATTRS = ['placeholder', 'title', 'aria-label']
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE'])

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const M_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
const M_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const M_SHORT = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.']
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const D_LONG = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье']
const D_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const reLongMonth = new RegExp(`(\\d{1,2}\\s)?\\b(${MONTHS.join('|')})\\b`, 'g')
const reShortMonth = new RegExp(`\\b(${MONTHS.map(m => m.slice(0, 3)).join('|')})\\b`, 'g')
const reLongDay = new RegExp(`\\b(${DAYS.join('|')})\\b`, 'g')
const reShortDay = new RegExp(`\\b(${DAYS.map(d => d.slice(0, 3)).join('|')})\\b`, 'g')

// Month and weekday names from date formatting, only where the text also has a number.
export function translateDates(s) {
  if (!/\d/.test(s)) return s
  s = s.replace(/(\d) ?g\/m(³|3)/g, '$1 г/м³').replace(/(\d) g(?=$|[\s,.;:)·])/g, '$1 г').replace(/(\d) ?m(³|3)(?![\w])/g, '$1 м³')
    .replace(/(\d) ?L(?=$|[\s,.;:)·\/])/g, '$1 л').replace(/(\d) ?h(?=$|[\s,.;:)·])/g, '$1 ч')
  if (!/[A-Z][a-z]{2}/.test(s)) return s
  return s
    .replace(reLongMonth, (_, day, m) => { const i = MONTHS.indexOf(m); return day ? day + M_GEN[i] : M_NOM[i] })
    .replace(reLongDay, (d) => D_LONG[DAYS.indexOf(d)])
    .replace(reShortMonth, (m) => M_SHORT[MONTHS.findIndex(x => x.startsWith(m))])
    .replace(reShortDay, (d) => D_SHORT[DAYS.findIndex(x => x.startsWith(d))])
}

export function makeTranslate({ exact: base, templates }, { extraExact = {}, phrases = [] } = {}) {
  const exact = { ...base, ...extraExact }
  // A template whose fixed words are only a short joiner ("{} on {}") would match ordinary sentences: skip those.
  templates = templates.filter(([en]) => !(en.startsWith('{}') && en.endsWith('{}') && en.replace(/\{\}/g, '').replace(/[^A-Za-z]/g, '').length < 8))
  const phraseOut = (s) => { let o = s; for (const [en, ru] of phrases) if (o.includes(en)) o = o.split(en).join(ru); return o }
  const compiled = templates.map(([en, ru]) => {
    const re = new RegExp('^' + en.split('{}').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$')
    return [re, ru]
  })
  const cache = new Map()
  function core(s, depth = 0) {
    if (exact[s] !== undefined) return exact[s]
    for (const [re, ru] of compiled) {
      const m = s.match(re)
      if (m) { let i = 1; return ru.replace(/\{\}/g, () => { const v = m[i++]; const w = v.trim(); return w && depth < 3 ? core(w, depth + 1) : v }) }
    }
    // "Label:" and "Label ·" variants of a known label
    const t = s.match(/^(.*?)(\s*[:·])$/)
    if (t && exact[t[1]] !== undefined) return exact[t[1]] + t[2]
    return translateDates(phraseOut(s))
  }
  return function translate(text) {
    if (!text || !/[A-Za-z]/.test(text)) return text
    if (cache.has(text)) return cache.get(text)
    const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0]
    const body = text.trim().replace(/\s+/g, ' ')
    const out = body ? lead + core(body) + trail : text
    if (cache.size < 20000) cache.set(text, out)
    return out
  }
}

let observer = null
const textOrig = new WeakMap() // text node -> { en, ru }
const attrOrig = new WeakMap() // element -> { attr: { en, ru } }

function skip(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.isContentEditable || e.hasAttribute?.('data-no-translate')) return true
  }
  return false
}

function doText(node, tr) {
  const rec = textOrig.get(node)
  if (rec && node.data === rec.ru) return
  const en = node.data
  if (!/[A-Za-z]/.test(en) || skip(node.parentElement)) return
  const ru = tr(en)
  if (ru === en) return
  textOrig.set(node, { en, ru })
  node.data = ru
}

function doAttrs(el, tr) {
  if (skip(el)) return
  for (const a of ATTRS) {
    const v = el.getAttribute(a)
    if (!v) continue
    const recs = attrOrig.get(el) || {}
    if (recs[a] && recs[a].ru === v) continue
    const ru = tr(v)
    if (ru === v) continue
    recs[a] = { en: v, ru }; attrOrig.set(el, recs)
    el.setAttribute(a, ru)
  }
}

function walk(root, tr) {
  if (root.nodeType === 3) return doText(root, tr)
  if (root.nodeType !== 1) return
  doAttrs(root, tr)
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let n
  while ((n = w.nextNode())) n.nodeType === 3 ? doText(n, tr) : doAttrs(n, tr)
}

export function startTranslator(tr) {
  stopTranslator()
  walk(document.body, tr)
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target, tr)
      else if (m.type === 'attributes') doAttrs(m.target, tr)
      else m.addedNodes.forEach(n => walk(n, tr))
    }
    observer.takeRecords() // drop the changes made just now
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
}

export function stopTranslator() {
  if (!observer) return
  observer.disconnect(); observer = null
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let n
  while ((n = w.nextNode())) {
    if (n.nodeType === 3) {
      const r = textOrig.get(n)
      if (r && n.data === r.ru) n.data = r.en
      textOrig.delete(n)
    } else {
      const recs = attrOrig.get(n)
      if (!recs) continue
      for (const a of Object.keys(recs)) if (n.getAttribute(a) === recs[a].ru) n.setAttribute(a, recs[a].en)
      attrOrig.delete(n)
    }
  }
}
