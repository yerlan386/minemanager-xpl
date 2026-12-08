// Staff names for pick-lists (no pay data). Reads the staff_directory view so every
// signed-in role, Gold Room included, can pick a person. Demo mode uses the sample list.
import { useEffect, useState } from 'react'
import { dbSelect, DEMO_MODE } from '../lib/supabase'
import { EMPLOYEES } from '../data/employees'

export function useStaff({ activeOnly = true } = {}) {
  const [staff, setStaff] = useState([])
  useEffect(() => {
    let alive = true
    ;(async () => {
      const rows = DEMO_MODE ? EMPLOYEES : ((await dbSelect('staff_directory')).data || [])
      if (alive) setStaff(rows
        .filter(e => !activeOnly || (e.status ?? 'Active') === 'Active')
        .sort((a, b) => a.name.localeCompare(b.name)))
    })()
    return () => { alive = false }
  }, [activeOnly])
  return staff
}
