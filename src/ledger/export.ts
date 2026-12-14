// Export every entry and transfer as one CSV (for backup or Excel).
import { rest } from '../lib/sb'
import type { Account, Category, Transaction, Transfer } from './types'

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const local = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}

async function all<T>(path: string): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const page = await rest<T[]>(`${path}&limit=1000&offset=${offset}`)
    out.push(...page)
    if (page.length < 1000) return out
  }
}

export async function exportCsv(): Promise<number> {
  const [tx, tr, acc, cat] = await Promise.all([
    all<Transaction>('transactions?select=*&order=occurred_at.asc'),
    all<Transfer>('transfers?select=*&order=occurred_at.asc'),
    rest<Account[]>('accounts?select=*'),
    rest<Category[]>('categories?select=id,name,kind,parent_id,sort'),
  ])
  const an = new Map(acc.map((a) => [a.id, a.name]))
  const cn = new Map(cat.map((c) => [c.id, c.name]))
  const rows: string[][] = []
  for (const x of tx) {
    const { date, time } = local(x.occurred_at)
    rows.push([date, time, x.type, String(Number(x.amount).toFixed(2)), an.get(x.account_id ?? '') ?? '', '', cn.get(x.category_id) ?? x.category_id, x.subcategory_id ? (cn.get(x.subcategory_id) ?? x.subcategory_id) : '', x.note, x.source, x.exclude_from_reports ? 'yes' : '', x.refund_of ? 'refund' : '', x.id])
  }
  for (const x of tr) {
    const { date, time } = local(x.occurred_at)
    rows.push([date, time, 'transfer', String(Number(x.amount).toFixed(2)), an.get(x.from_account_id) ?? '', an.get(x.to_account_id) ?? '', '', '', x.note, x.source, '', '', x.id])
  }
  rows.sort((a, b) => `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`))
  const header = ['date', 'time', 'type', 'amount', 'account', 'to_account', 'category', 'subcategory', 'note', 'source', 'excluded', 'refund', 'id']
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\n')
  const name = `sidecash-${new Date().toISOString().slice(0, 10)}.csv`
  const file = new File([csv], name, { type: 'text/csv' })

  // iPhone: open the share sheet (Save to Files, AirDrop, email). Elsewhere: download.
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name })
      return rows.length
    } catch (e) {
      if ((e as Error).name === 'AbortError') return rows.length
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return rows.length
}
