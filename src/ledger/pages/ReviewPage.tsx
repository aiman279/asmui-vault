import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Badge, Icon, type IconName } from '../icons'
import { catMeta } from '../meta'
import { localParts } from '../time'
import type { IngestLog, TxType } from '../types'
import { ErrorBanner, LedgerGate, money, Top } from '../ui'
import { useLedger } from '../useLedger'

const STATUS: Record<IngestLog['status'], { icon: IconName; tone: string; label: string }> = {
  saved: { icon: 'check', tone: '#32d74b', label: 'Disimpan' },
  transfer: { icon: 'transfer', tone: '#4f9dff', label: 'Transfer' },
  review: { icon: 'alert', tone: '#ffb340', label: 'Perlu semak' },
  skipped: { icon: 'skip', tone: '#8e8e93', label: 'Diabaikan' },
  duplicate: { icon: 'copy', tone: '#8e8e93', label: 'Pendua' },
  error: { icon: 'alert', tone: '#ff6961', label: 'Ralat' },
}

export function ReviewPage() {
  return (
    <LedgerGate>
      <ReviewInner />
    </LedgerGate>
  )
}

function ReviewInner() {
  const { loadLog, reviewCount } = useLedger()
  const [log, setLog] = useState<IngestLog[]>([])
  const reload = useCallback(() => {
    loadLog(60).then(setLog).catch(() => setLog([]))
  }, [loadLog])

  useEffect(() => {
    reload()
  }, [reload, reviewCount])

  const pending = log.filter((l) => l.status === 'review' && !l.resolved)

  return (
    <div className="stack">
      <Top
        title="Semak"
        back
        action={
          <button type="button" className="link" onClick={reload}>
            Muat semula
          </button>
        }
      />
      <ErrorBanner />

      {pending.length ? (
        pending.map((item) => <ReviewCard key={item.id} item={item} onDone={reload} />)
      ) : (
        <div className="card empty">Tiada yang perlu disemak</div>
      )}

      <span className="section-title">Log terkini</span>
      <div className="card card--flush">
        <div className="list">
          {log.slice(0, 40).map((l) => (
            <div key={l.id} className="row">
              <Badge name={STATUS[l.status].icon} tone={STATUS[l.status].tone} />
              <span className="row__main">
                <span className="row__title" style={{ display: 'block' }}>
                  {STATUS[l.status].label}
                  {l.parsed?.amount ? ` · ${money(l.parsed.amount)}` : ''}
                </span>
                <span className="row__meta" style={{ display: 'block' }}>
                  {l.app} · {localParts(l.received_at).date.slice(5)} {localParts(l.received_at).time}
                  {l.reason ? ` · ${l.reason}` : ''}
                </span>
                <span className="raw" style={{ display: 'block', marginTop: 4 }}>
                  {`${l.title ?? ''} ${l.body ?? ''}`.trim()}
                </span>
              </span>
            </div>
          ))}
          {log.length === 0 ? <div className="empty">Belum ada notification diterima.</div> : null}
        </div>
      </div>
    </div>
  )
}

function ReviewCard({ item, onDone }: { item: IngestLog; onDone: () => void }) {
  const { accounts, categories, saveTransaction, resolveLog } = useLedger()
  const p = item.parsed
  const [type, setType] = useState<TxType>(p?.direction ?? 'expense')
  const [amount, setAmount] = useState(String(p?.amount ?? ''))
  const [account, setAccount] = useState(accounts.find((a) => !a.archived)?.id ?? '')
  const [category, setCategory] = useState(p?.direction === 'income' ? 'bolt' : 'other')
  const [busy, setBusy] = useState(false)
  const mains = categories.filter((c) => !c.parent_id && (c.kind === 'both' || c.kind === type))

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = Number(amount)
    if (!(n > 0)) return
    setBusy(true)
    try {
      await saveTransaction({
        type,
        amount: Math.round(n * 100) / 100,
        account_id: account,
        category_id: category,
        subcategory_id: null,
        note: p?.counterparty ?? item.title ?? '',
        occurred_at: item.received_at,
        exclude_from_reports: false,
      })
      await resolveLog(item.id, { status: 'saved' })
      onDone()
    } finally {
      setBusy(false)
    }
  }

  async function ignore() {
    setBusy(true)
    try {
      await resolveLog(item.id, { status: 'skipped', reason: 'Diabaikan secara manual' })
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={save}>
      <div>
        <p className="small muted">
          {item.app} · {localParts(item.received_at).time} · {item.reason}
        </p>
        <p className="raw" style={{ marginTop: 6, color: 'var(--text)' }}>
          {`${item.title ?? ''} ${item.body ?? ''}`.trim()}
        </p>
      </div>
      <div className="seg">
        {(['expense', 'income'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={type === k ? 'on' : ''}
            onClick={() => {
              setType(k)
              setCategory(k === 'income' ? 'bolt' : 'other')
            }}
          >
            {k === 'expense' ? 'Keluar' : 'Masuk'}
          </button>
        ))}
      </div>
      <div className="grid2">
        <input className="input" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="RM" />
        <select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
          {accounts
            .filter((a) => !a.archived)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      </div>
      <div className="chips">
        {mains.map((c) => (
          <button key={c.id} type="button" className={`chip${category === c.id ? ' on' : ''}`} onClick={() => setCategory(c.id)}>
            <Icon name={catMeta(c.id).icon} size={15} /> {c.name}
          </button>
        ))}
      </div>
      <div className="grid2">
        <button type="button" className="btn" onClick={ignore} disabled={busy}>
          Abaikan
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          Simpan
        </button>
      </div>
    </form>
  )
}
