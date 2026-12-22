// Weekly balance check: when the user last compared every account with the bank apps.
import { nowParts } from './time'

const KEY = 'sidecash-balcheck'

export function lastBalanceCheck(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function markBalanceChecked(): void {
  try {
    localStorage.setItem(KEY, nowParts().date)
  } catch {
    /* storage off: the reminder just shows again */
  }
}

/** Show the reminder on Sundays (until done that day) or when the last check is over a week old. */
export function balanceCheckDue(): boolean {
  const today = nowParts().date
  const last = lastBalanceCheck()
  if (!last) return true
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / 864e5
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0
  return days >= 7 || (sunday && last !== today)
}
