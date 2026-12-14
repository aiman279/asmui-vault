// What is due soon: unpaid bills and loan instalments within the next few days (Malaysia dates).

export interface DueItem {
  name: string
  amount: number | null
  due: string // YYYY-MM-DD
  kind: 'bill' | 'subscription' | 'loan'
}

type Row = Record<string, unknown>

function clampDay(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
}
function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
}

/** Items due between yesterday-and-earlier this month (overdue) and today + `ahead` days, not yet paid. */
export function dueSoon(
  today: string,
  ahead: number,
  bills: Row[],
  billPaidIds: Set<string>,
  loans: Row[],
  loanPaidIds: Set<string>,
): DueItem[] {
  const month = today.slice(0, 7)
  const until = addDays(today, ahead)
  const out: DueItem[] = []
  for (const b of bills) {
    if (b.active === false) continue
    let due: string
    if (b.cycle === 'yearly' && b.due_month) due = `${today.slice(0, 4)}-${String(b.due_month).padStart(2, '0')}-${String(b.due_day).padStart(2, '0')}`
    else due = clampDay(month, Number(b.due_day))
    if (due.slice(0, 7) !== month || billPaidIds.has(String(b.id)) || due > until) continue
    out.push({ name: String(b.name), amount: b.amount == null ? null : Number(b.amount), due, kind: b.kind === 'subscription' ? 'subscription' : 'bill' })
  }
  for (const l of loans) {
    if (l.closed) continue
    let due: string | null = null
    if (l.tenure_months != null && l.first_due) {
      if (Number(l.paid_count) >= Number(l.tenure_months)) continue
      due = addMonths(String(l.first_due), Number(l.paid_count))
    } else if (l.due_day && Number(l.monthly_payment) > 0) due = clampDay(month, Number(l.due_day))
    if (!due || due > until || (due.slice(0, 7) === month && loanPaidIds.has(String(l.id)))) continue
    out.push({ name: String(l.name), amount: Number(l.monthly_payment) || null, due, kind: 'loan' })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}
