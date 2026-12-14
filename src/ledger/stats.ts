import { localParts } from './time'
import type { Transaction } from './types'

export const DRIVER_INCOME = ['bolt', 'grab'] as const

export function monthTotals(txs: Transaction[]) {
  let income = 0
  let expense = 0
  for (const t of txs) {
    if (t.exclude_from_reports) continue
    // A refund pays back an expense: it lowers spending instead of counting as income.
    if (t.type === 'income' && t.refund_of) expense -= t.amount
    else if (t.type === 'income') income += t.amount
    else expense += t.amount
  }
  return { income: round2(income), expense: round2(expense), net: round2(income - expense) }
}

export function byCategory(txs: Transaction[], type: 'income' | 'expense') {
  const map = new Map<string, number>()
  for (const t of txs) {
    if (t.exclude_from_reports) continue
    const refund = t.type === 'income' && !!t.refund_of
    if (type === 'expense' ? !(t.type === 'expense' || refund) : t.type !== 'income' || refund) continue
    map.set(t.category_id, (map.get(t.category_id) ?? 0) + (refund ? -t.amount : t.amount))
  }
  return [...map.entries()]
    .map(([id, amount]) => ({ id, amount: round2(amount) }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
}

export interface DriverDay {
  date: string
  bolt: number
  grab: number
  fuel: number
  toll: number
  net: number
}

export function driverSummary(txs: Transaction[]) {
  const days = new Map<string, DriverDay>()
  const day = (date: string) => {
    let d = days.get(date)
    if (!d) {
      d = { date, bolt: 0, grab: 0, fuel: 0, toll: 0, net: 0 }
      days.set(date, d)
    }
    return d
  }
  for (const t of txs) {
    if (t.exclude_from_reports) continue
    const { date } = localParts(t.occurred_at)
    if (t.type === 'income' && t.category_id === 'bolt') day(date).bolt += t.amount
    else if (t.type === 'income' && t.category_id === 'grab') day(date).grab += t.amount
    else if (t.type === 'expense' && t.subcategory_id === 'fuel') day(date).fuel += t.amount
    else if (t.type === 'expense' && t.subcategory_id === 'toll') day(date).toll += t.amount
  }
  const list = [...days.values()]
    .map((d) => ({ ...d, net: round2(d.bolt + d.grab - d.fuel - d.toll) }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const sum = (k: keyof Omit<DriverDay, 'date'>) => round2(list.reduce((s, d) => s + d[k], 0))
  const totals = { bolt: sum('bolt'), grab: sum('grab'), fuel: sum('fuel'), toll: sum('toll'), net: sum('net') }
  const activeDays = list.filter((d) => d.bolt + d.grab > 0).length
  return { days: list, totals, activeDays, perDay: activeDays ? round2(totals.net / activeDays) : 0 }
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}
