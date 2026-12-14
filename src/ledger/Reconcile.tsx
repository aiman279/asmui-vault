// "Set actual balance": when Sidecash and the bank app disagree, add one adjustment entry
// (kept out of reports) so the balance matches what the bank shows.
import { useState, type FormEvent } from 'react'
import { t } from './i18n'
import { nowParts, toIso } from './time'
import { money, Sheet } from './ui'
import { useLedger } from './useLedger'

export function ReconcileSheet({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { balances, saveTransaction } = useLedger()
  const acc = balances.find((b) => b.id === accountId)
  const current = acc?.balance ?? 0
  const [actual, setActual] = useState('')
  const [busy, setBusy] = useState(false)
  const diff = actual === '' ? 0 : Math.round((Number(actual) - current) * 100) / 100

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!diff) return onClose()
    setBusy(true)
    try {
      const { date, time } = nowParts()
      await saveTransaction({
        type: diff > 0 ? 'income' : 'expense',
        amount: Math.abs(diff),
        account_id: accountId,
        category_id: 'other',
        subcategory_id: null,
        note: t('Pelarasan baki'),
        occurred_at: toIso(date, time),
        exclude_from_reports: true,
      })
      onClose()
    } catch {
      /* banner */
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('Betulkan baki {name}', { name: acc?.name ?? '' })} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="kv">
          <span className="muted">{t('Baki dalam Sidecash')}</span>
          <b>{money(current)}</b>
        </div>
        <label className="field">
          {t('Baki sebenar dalam app bank')}
          <label className="amount" style={{ margin: 0 }}>
            <span>RM</span>
            <input inputMode="decimal" type="number" step="0.01" placeholder={current.toFixed(2)} value={actual} onChange={(e) => setActual(e.target.value)} autoFocus required />
          </label>
        </label>
        {actual !== '' ? (
          <p className="small" style={{ color: diff === 0 ? 'var(--green)' : 'var(--muted)' }}>
            {diff === 0
              ? t('Dah ngam, tak perlu pelarasan.')
              : t('Satu rekod pelarasan {sign}{amount} akan ditambah. Tak dikira dalam laporan belanja.', { sign: diff > 0 ? '+' : '−', amount: money(Math.abs(diff)) })}
          </p>
        ) : null}
        <p className="small faint">{t('Lebih baik cari transaksi yang terlepas dulu (hantar penyata kat Claude dalam chat). Guna ni untuk beza kecil atau bila tak jumpa punca.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy || actual === ''}>
          {diff ? t('Betulkan baki') : t('Tutup')}
        </button>
      </form>
    </Sheet>
  )
}
