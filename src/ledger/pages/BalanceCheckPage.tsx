// Weekly balance check (/baki): compare each account with its bank app. "Ngam" or type the real balance;
// differences become one adjustment each (kept out of reports), like "Betulkan baki".
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { markBalanceChecked, lastBalanceCheck } from '../balanceCheck'
import { Icon } from '../icons'
import { t } from '../i18n'
import { nowParts, toIso, dayLabel } from '../time'
import { ErrorBanner, LedgerGate, money, Top } from '../ui'
import { useLedger } from '../useLedger'
import { cardColor } from '../WalletCard'

export function BalanceCheckPage() {
  return (
    <LedgerGate>
      <BalanceCheckInner />
    </LedgerGate>
  )
}

type Answer = { ok: true } | { ok: false; value: string }

function BalanceCheckInner() {
  const { balances, saveTransaction } = useLedger()
  const list = balances.filter((b) => !b.archived && b.in_total !== false)
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ fixed: { name: string; diff: number }[] } | null>(null)
  const last = lastBalanceCheck()

  const diffOf = (id: string, balance: number) => {
    const a = answers[id]
    if (!a || a.ok || a.value === '') return 0
    return Math.round((Number(a.value) - balance) * 100) / 100
  }
  const answered = list.filter((b) => {
    const a = answers[b.id]
    return a && (a.ok || a.value !== '')
  }).length

  async function save() {
    setBusy(true)
    try {
      const fixed: { name: string; diff: number }[] = []
      const { date, time } = nowParts()
      for (const b of list) {
        const diff = diffOf(b.id, b.balance)
        if (!diff) continue
        await saveTransaction({
          type: diff > 0 ? 'income' : 'expense',
          amount: Math.abs(diff),
          account_id: b.id,
          category_id: 'other',
          subcategory_id: null,
          note: t('Pelarasan baki · semakan mingguan'),
          occurred_at: toIso(date, time),
          exclude_from_reports: true,
        })
        fixed.push({ name: b.name, diff })
      }
      markBalanceChecked()
      setDone({ fixed })
    } catch {
      /* banner */
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="stack">
        <Top title={t('Semak baki')} back />
        <div className="card bc-done">
          <span className="bc-done__icon">
            <Icon name="check" size={28} />
          </span>
          <strong>{done.fixed.length ? t('{n} baki dibetulkan', { n: done.fixed.length }) : t('Semua baki ngam')}</strong>
          {done.fixed.map((f) => (
            <span key={f.name} className="muted small">
              {f.name}: {f.diff > 0 ? '+' : '−'}
              {money(Math.abs(f.diff))}
            </span>
          ))}
          {done.fixed.length ? (
            <p className="small faint">{t('Kalau beza besar, hantar screenshot atau penyata kat Claude untuk cari transaksi yang terlepas.')}</p>
          ) : null}
          <Link to="/" className="btn btn--primary btn--block">
            {t('Siap')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <Top title={t('Semak baki')} back />
      <ErrorBanner />
      <p className="muted small" style={{ padding: '0 4px', margin: 0 }}>
        {t('Buka app bank satu-satu. Kalau baki sama, tekan Ngam. Kalau lain, taip baki sebenar.')}
        {last ? ` ${t('Semakan lepas: {d}.', { d: dayLabel(last) })}` : ''}
      </p>

      <div className="card card--flush">
        <div className="list">
          {list.map((b) => {
            const a = answers[b.id]
            const diff = diffOf(b.id, b.balance)
            return (
              <div key={b.id} className="row bc-row">
                <span className="bc-row__dot" style={{ background: cardColor(b) }} />
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {b.name}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {t('Sidecash: {a}', { a: money(b.balance) })}
                    {diff ? (
                      <span className={diff > 0 ? 'in' : 'neg'}>
                        {' '}
                        · {diff > 0 ? '+' : '−'}
                        {money(Math.abs(diff))}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="bc-row__act">
                  {a && !a.ok ? (
                    <input
                      className="bc-row__input"
                      inputMode="decimal"
                      type="number"
                      step="0.01"
                      placeholder={b.balance.toFixed(2)}
                      value={a.value}
                      autoFocus
                      onChange={(e) => setAnswers({ ...answers, [b.id]: { ok: false, value: e.target.value } })}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`bc-btn${a?.ok ? ' is-on' : ''}`}
                        onClick={() => setAnswers({ ...answers, [b.id]: { ok: true } })}
                      >
                        <Icon name="check" size={16} /> {t('Ngam')}
                      </button>
                      <button type="button" className="bc-btn bc-btn--ghost" onClick={() => setAnswers({ ...answers, [b.id]: { ok: false, value: '' } })}>
                        {t('Lain')}
                      </button>
                    </>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      <button type="button" className="btn btn--primary btn--block" disabled={busy || answered < list.length} onClick={save}>
        {answered < list.length ? t('{n} lagi nak disemak', { n: list.length - answered }) : t('Simpan semakan')}
      </button>
      <p className="faint small" style={{ padding: '0 4px' }}>
        {t('Beza direkod sebagai pelarasan, tak dikira dalam laporan belanja.')}
      </p>
    </div>
  )
}
