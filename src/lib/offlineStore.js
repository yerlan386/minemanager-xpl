// Offline layer for Supabase mode (IndexedDB).
//
// - Every successful read is cached per table, so screens still load with no signal.
// - A write that can't reach Supabase (offline / network error) is saved locally and
//   queued in an outbox. The queue is pushed, in order, when the device is back online.
// - Writes rejected by the server (validation, RLS) are NOT queued: the error is returned
//   to the form as before, so the user can fix it.
import { openDB } from 'idb'

const dbp = typeof indexedDB === 'undefined' ? null : openDB('mm-offline', 1, {
  upgrade(db) {
    db.createObjectStore('rows', { keyPath: ['table', 'id'] }).createIndex('by_table', 'table')
    db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
  },
})

const listeners = new Set()
export function onQueueChange(fn) { listeners.add(fn); return () => listeners.delete(fn) }
async function notify() { const n = await pendingCount(); listeners.forEach(fn => fn(n)) }

export async function pendingCount() {
  if (!dbp) return 0
  return (await dbp).count('outbox')
}

/** Replace/merge server rows into the cache. Rows with a pending local write are kept as-is. */
export async function cacheRows(table, rows, { replace = false } = {}) {
  if (!dbp || !rows) return
  const db = await dbp
  const pending = new Set((await db.getAll('outbox')).filter(o => o.table === table).map(o => o.id))
  const tx = db.transaction('rows', 'readwrite')
  if (replace) {
    // Full-table read: drop cached rows the server no longer has.
    for (const key of await tx.store.index('by_table').getAllKeys(table)) if (!pending.has(key[1])) await tx.store.delete(key)
  }
  for (const r of rows) if (r?.id != null && !pending.has(r.id)) tx.store.put({ table, id: r.id, data: r })
  await tx.done
}

export async function cachedRows(table, filters = {}) {
  if (!dbp) return []
  const all = await (await dbp).getAllFromIndex('rows', 'by_table', table)
  return all.map(x => x.data).filter(r => Object.entries(filters).every(([k, v]) => r[k] === v))
}

/** Rows written locally and not yet synced, so lists show them straight away. */
export async function pendingRows(table, filters = {}) {
  if (!dbp) return []
  const db = await dbp
  const out = []
  for (const o of await db.getAll('outbox')) {
    if (o.table !== table || o.op !== 'upsert') continue
    if (Object.entries(filters).every(([k, v]) => o.data[k] === v)) out.push({ ...o.data, _pending: true })
  }
  return out
}

export async function queueUpsert(table, data) {
  const db = await dbp
  const tx = db.transaction(['rows', 'outbox'], 'readwrite')
  tx.objectStore('rows').put({ table, id: data.id, data })
  // Coalesce: only the newest version of a record needs sending.
  let c = await tx.objectStore('outbox').openCursor()
  while (c) { if (c.value.table === table && c.value.id === data.id && c.value.op === 'upsert') await c.delete(); c = await c.continue() }
  await tx.objectStore('outbox').add({ table, id: data.id, op: 'upsert', data, queued_at: Date.now() })
  await tx.done
  notify()
}

export async function queueDelete(table, id) {
  const db = await dbp
  const tx = db.transaction(['rows', 'outbox'], 'readwrite')
  tx.objectStore('rows').delete([table, id])
  let c = await tx.objectStore('outbox').openCursor()
  let wasOnlyLocal = false
  while (c) { if (c.value.table === table && c.value.id === id) { wasOnlyLocal = true; await c.delete() } c = await c.continue() }
  if (!wasOnlyLocal) await tx.objectStore('outbox').add({ table, id, op: 'delete', queued_at: Date.now() })
  await tx.done
  notify()
}

export async function forgetRow(table, id) {
  if (!dbp) return
  await (await dbp).delete('rows', [table, id])
}

/** True when the failure means "couldn't reach the server", not "server said no". */
export function isNetworkError(error) {
  if (!navigator.onLine) return true
  if (!error) return false
  const msg = String(error.message || error)
  return /Failed to fetch|NetworkError|Load failed|network|timed? ?out|fetch failed/i.test(msg) || error.status === 0
}

let flushing = false
/** Push the outbox in order. Stops at the first network failure; drops (and logs) server-rejected items. */
export async function flushOutbox(supabase) {
  if (!dbp || flushing || !navigator.onLine) return
  flushing = true
  const db = await dbp
  try {
    for (const item of await db.getAll('outbox')) {
      const { error } = item.op === 'delete'
        ? await supabase.from(item.table).delete().eq('id', item.id)
        : await supabase.from(item.table).upsert(item.data)
      if (error && isNetworkError(error)) break
      if (error) {
        // Rejected by the server — keep a record so it isn't lost silently.
        console.error(`[offline] ${item.table} ${item.id} rejected on sync:`, error.message)
        const failed = JSON.parse(localStorage.getItem('mm_sync_failed') || '[]')
        failed.push({ ...item, error: error.message, failed_at: new Date().toISOString() })
        localStorage.setItem('mm_sync_failed', JSON.stringify(failed.slice(-50)))
      }
      await db.delete('outbox', item.seq)
    }
  } finally {
    flushing = false
    notify()
  }
}

export function startAutoFlush(supabase) {
  const run = () => flushOutbox(supabase).catch(e => console.warn('[offline]', e))
  window.addEventListener('online', run)
  setInterval(run, 60_000)
  run()
}
