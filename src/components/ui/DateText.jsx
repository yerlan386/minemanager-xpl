import { showDate } from '../../lib/dates'

/** A date shown as "Tue 8 Dec". Tables sort it by the real date (see Table). */
export function DateText({ iso, weekday = true }) {
  return <span className="whitespace-nowrap">{showDate(iso, { weekday })}</span>
}
