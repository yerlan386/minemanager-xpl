// Goldroom data helpers. Gold records go straight to the server (no offline queue):
// the server calculates grades, totals and the safe register, so a gold record is
// only real once the server has accepted it.
import { supabase } from './supabase'
import { friendlyError } from './validate'

export const GOLD_STATUSES = ['Cleaned', 'Sealed', 'In safe', 'In transit', 'With buyer', 'Sold', 'Poured']
export const MAT_CONDITIONS = ['Good', 'Worn', 'Torn', 'Clogged', 'Replaced']
export const CLEAN_METHODS = ['Panning', 'Shaking table', 'Magnet and blower', 'Acid wash', 'Smelting only']

export const g = v => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })} g`)
export const pct = v => (v === null || v === undefined ? '—' : `${Number(v) > 0 ? '+' : ''}${Number(v).toFixed(1)}%`)
export const money = v => (v === null || v === undefined ? '—' : `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)

function offlineGuard() {
  if (!navigator.onLine) throw new Error('Gold records need a connection. Nothing was saved; try again when online.')
}

export async function goldSelect(table, { order = 'created_at', ascending = false, match } = {}) {
  let q = supabase.from(table).select('*').order(order, { ascending })
  if (match) q = q.match(match)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error))
  return data || []
}

export async function goldSave(table, row) {
  offlineGuard()
  const { data, error } = await supabase.from(table).upsert(row).select().single()
  if (error) throw new Error(friendlyError(error))
  return data
}

export async function goldUpdate(table, id, changes) {
  offlineGuard()
  const { data, error } = await supabase.from(table).update(changes).eq('id', id).select().single()
  if (error) throw new Error(friendlyError(error))
  return data
}

export async function goldRpc(fn, args) {
  offlineGuard()
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error))
  return data
}

// Photos: private bucket, read through short-lived links.
export async function uploadGoldPhoto(folder, file, bucket = 'gold-photos') {
  offlineGuard()
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw new Error(friendlyError(error))
  return path
}

export async function goldPhotoUrl(path, bucket = 'gold-photos') {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 300)
  return data?.signedUrl || null
}
