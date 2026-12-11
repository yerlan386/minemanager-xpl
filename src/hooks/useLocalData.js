import { useState, useEffect, useCallback } from 'react'
import { dbSelect, dbUpsert, dbDelete } from '../lib/supabase'

export function useLocalData(table, filters = {}) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // A failed read keeps the last rows and reports the error, so a load problem never looks like an empty table.
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error: e } = await dbSelect(table, filters)
      if (e) {
        console.error(`[useLocalData] select failed on "${table}":`, e.message)
        setError(e.message || 'Could not load')
      } else {
        setRows(data || [])
        setError(null)
      }
    } catch (e) {
      setError(e.message || 'Could not load')
    }
    setLoading(false)
  }, [table, JSON.stringify(filters)])

  useEffect(() => { load() }, [load])

  async function upsert(record) {
    const newRecord = { id: record.id || crypto.randomUUID(), ...record }
    const { error } = await dbUpsert(table, newRecord)
    if (error) {
      console.error(`[useLocalData] upsert failed on "${table}":`, error.message)
      throw new Error(error.message)
    }
    await load()
    return newRecord
  }

  async function remove(id) {
    await dbDelete(table, id)
    setRows(r => r.filter(x => x.id !== id))
  }

  return { rows, loading, error, upsert, remove, reload: load }
}
