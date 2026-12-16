import { useEffect, useMemo, useState } from 'react'
import { rest } from '../../lib/sb'
import { loanOwed, useGoals } from '../goals'
import { lang, t } from '../i18n'
import { catMeta } from '../meta'
import { round2 } from '../stats'
import { monthKeyNow, monthRange, shiftMonth } from '../time'
import type { Transaction } from '../types'
import { LedgerGate, money, Top } from '../ui'
import { useLedger } from '../useLedger'
import { EveryDay } from '../EveryDay'

const MONTHS = 6
const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'
const monthShort = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString(LOCALE, { month: 'short' })
const localMonth = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 7)

export function InsightsPage() {
  return (
    <LedgerGate>
      <InsightsInner />
    </LedgerGate>
  )
}

type Lite = Pick<Transaction, 'type' | 'amount' | 'account_id' | 'category_id' | 'subcategory_id' | 'exclude_from_reports' | 'occurred_at' | 'refund_of'>

function InsightsInner() {
  const { accounts, balances, categoryName, transactions } = useLedger()
  const g = useGoals()
  const [rows, setRows] = useState<Lite[] | null>(null)
  const now = monthKeyNow()
  const months = useMemo(() => Array.from({ length: MONTHS }, (_, i) => shiftMonth(now, i - MONTHS + 1)), [now])

  useEffect(() => {
    const from = monthRange(months[0]).from
    void rest<Lite[]>(
      `transactions?select=type,amount,account_id,category_id,subcategory_id,exclude_from_reports,occurred_at,refund_of&occurred_at=gte.${encodeURIComponent(from)}&limit=5000`,
    )
      .then((r) => setRows(r.map((x) => ({ ...x, amount: Number(x.amount) }))))
      .catch(() => setRows([]))
  }, [months, transactions])

  // Same rules as monthly reports: skip excluded entries and accounts kept out of the total (KWSP, ASB).
  const off = useMemo(() => new Set(accounts.filter((a) => a.in_total === false).map((a) => a.id)), [accounts])
  const report = useMemo(() => (rows ?? []).filter((x) => !x.exclude_from_reports && !(x.account_id && off.has(x.account_id))), [rows, off])

  const perMonth = useMemo(
    () =>
      months.map((m) => {
        let income = 0
        let spend = 0
        for (const x of report) {
          if (localMonth(x.occurred_at) !== m) continue
          if (x.type === 'income' && x.refund_of) spend -= x.amount
          else if (x.type === 'income') income += x.amount
          else spend += x.amount
        }
        return { m, income: round2(income), spend: round2(spend) }
      }),
    [months, report],
  )
  const max = Math.max(1, ...perMonth.flatMap((x) => [x.income, x.spend]))
  const done = perMonth.slice(0, -1).filter((x) => x.income || x.spend)
  const avgSpend = done.length ? round2(done.reduce((s, x) => s + x.spend, 0) / done.length) : 0
  const avgIncome = done.length ? round2(done.reduce((s, x) => s + x.income, 0) / done.length) : 0

  // Category change: this month vs last month.
  const catChange = useMemo(() => {
    const prev = shiftMonth(now, -1)
    const sum = (m: string) => {
      const map = new Map<string, number>()
      for (const x of report) {
        if (localMonth(x.occurred_at) !== m) continue
        const refund = x.type === 'income' && x.refund_of
        if (x.type !== 'expense' && !refund) continue
        map.set(x.category_id, (map.get(x.category_id) ?? 0) + (refund ? -x.amount : x.amount))
      }
      return map
    }
    const a = sum(now)
    const b = sum(prev)
    return [...new Set([...a.keys(), ...b.keys()])]
      .map((id) => ({ id, now: round2(a.get(id) ?? 0), prev: round2(b.get(id) ?? 0) }))
      .filter((x) => x.now > 0 || x.prev > 0)
      .sort((x, y) => y.now - x.now)
      .slice(0, 8)
  }, [report, now])

  // Net worth: every account (KWSP and ASB included) + money owed to you − loans − money you owe.
  const assets = balances.filter((b) => !b.archived)
  const assetTotal = round2(assets.reduce((s, b) => s + b.balance, 0))
  const loans = g.loans.map((l) => ({ name: l.name, owed: loanOwed(l) }))
  const loanTotal = round2(loans.reduce((s, l) => s + l.owed, 0))
  const owedToMe = round2(g.ious.filter((r) => r.direction === 'owed_to_me').reduce((s, r) => s + r.amount_left, 0))
  const iOwe = round2(g.ious.filter((r) => r.direction === 'i_owe').reduce((s, r) => s + r.amount_left, 0))
  const netWorth = round2(assetTotal + owedToMe - loanTotal - iOwe)

  return (
    <div className="stack">
      <Top title={t('Laporan')} back />

      <EveryDay rows={report} firstMonth={months[0]} />

      <div className="card">
        <p className="muted small" style={{ fontWeight: 600 }}>
          {t('Masuk vs keluar · {n} bulan', { n: MONTHS })}
        </p>
        <div className="trend">
          {perMonth.map((x) => (
            <div key={x.m} className={`trend__col${x.m === now ? ' now' : ''}`}>
              <div className="trend__bars">
                <i className="in" style={{ height: `${(x.income / max) * 100}%` }} title={money(x.income)} />
                <i className="out" style={{ height: `${(Math.max(0, x.spend) / max) * 100}%` }} title={money(x.spend)} />
              </div>
              <span>{monthShort(x.m)}</span>
            </div>
          ))}
        </div>
        <div className="io">
          <div>
            <span>{t('Purata masuk')}</span>
            <strong className="in">{money(avgIncome)}</strong>
          </div>
          <div>
            <span>{t('Purata keluar')}</span>
            <strong className="neg">{money(avgSpend)}</strong>
          </div>
          <div>
            <span>{t('Purata baki')}</span>
            <strong>{money(round2(avgIncome - avgSpend))}</strong>
          </div>
        </div>
        <p className="small faint" style={{ marginTop: 10 }}>
          {t('Purata ikut bulan yang dah lepas. Data bermula dari bulan pertama yang ada rekod.')}
        </p>
      </div>

      <div className="card">
        <p className="muted small" style={{ fontWeight: 600, marginBottom: 10 }}>
          {t('Kategori: bulan ni vs bulan lepas')}
        </p>
        {catChange.length === 0 ? <p className="small muted">{t('Belum ada data.')}</p> : null}
        {catChange.map((c) => {
          const diff = round2(c.now - c.prev)
          return (
            <div key={c.id} className="cmp-row">
              <span className="cmp-dot" style={{ background: catMeta(c.id).tone }} />
              <span style={{ flex: 1 }}>{categoryName(c.id)}</span>
              <span className="muted small">{money(c.prev)}</span>
              <b>{money(c.now)}</b>
              <span className={`cmp-diff ${diff > 0 ? 'neg' : 'in'}`}>{c.prev ? `${diff > 0 ? '+' : ''}${Math.round((diff / c.prev) * 100)}%` : t('baru')}</span>
            </div>
          )
        })}
      </div>

      <div className="card">
        <p className="muted small" style={{ fontWeight: 600 }}>
          {t('Net worth')}
        </p>
        <div className="nw-total">{money(netWorth)}</div>
        <div className="nw-group">
          <div className="nw-head">
            <span>{t('Aset')}</span>
            <b className="in">{money(assetTotal + owedToMe)}</b>
          </div>
          {assets.map((b) => (
            <div key={b.id} className="nw-row">
              <span>
                {b.name}
                {b.in_total === false ? <span className="muted small"> · {t('simpanan')}</span> : null}
              </span>
              <span>{money(b.balance)}</span>
            </div>
          ))}
          {owedToMe ? (
            <div className="nw-row">
              <span>{t('Orang hutang kau')}</span>
              <span>{money(owedToMe)}</span>
            </div>
          ) : null}
        </div>
        <div className="nw-group">
          <div className="nw-head">
            <span>{t('Hutang')}</span>
            <b className="neg">−{money(loanTotal + iOwe)}</b>
          </div>
          {loans.map((l) => (
            <div key={l.name} className="nw-row">
              <span>{l.name}</span>
              <span>−{money(l.owed)}</span>
            </div>
          ))}
          {iOwe ? (
            <div className="nw-row">
              <span>{t('Kau hutang orang')}</span>
              <span>−{money(iOwe)}</span>
            </div>
          ) : null}
        </div>
        {g.error === 'migration' ? <p className="small faint">{t('Jalankan migration 005 untuk masukkan pinjaman & hutang.')}</p> : null}
      </div>
    </div>
  )
}
