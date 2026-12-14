import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ErrorBanner, LedgerGate, money, SignOutButton } from '../components'
import { localParts, nowParts } from '../time'
import type { IngestLog, Rule, TxType } from '../types'
import { useLedger } from '../useLedger'

const STATUS_LABEL: Record<IngestLog['status'], string> = {
  saved: '✅ Disimpan',
  transfer: '⇄ Transfer',
  review: '🟡 Perlu semak',
  skipped: '⏭ Diabaikan',
  duplicate: '♊ Pendua',
  error: '⚠️ Ralat',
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
      <section className="page-header">
        <div>
          <h1>Semak</h1>
          <p className="muted">Notification bank yang masuk melalui Shortcut.</p>
        </div>
        <button type="button" className="btn btn--ghost" onClick={reload}>
          Muat semula
        </button>
      </section>

      <ErrorBanner />

      {pending.length ? (
        pending.map((item) => <ReviewItem key={item.id} item={item} onDone={reload} />)
      ) : (
        <p className="panel muted">Tiada yang perlu disemak. 👍</p>
      )}

      <section className="panel">
        <h2>Log terkini</h2>
        <div className="entry-list">
          {log.slice(0, 30).map((l) => (
            <div key={l.id} className="entry">
              <div>
                <p className="entry__title">{STATUS_LABEL[l.status]}</p>
                <p className="entry__meta">
                  {l.app} · {localParts(l.received_at).date.slice(5)} {localParts(l.received_at).time}
                  {l.reason ? ` · ${l.reason}` : ''}
                </p>
                <p className="entry__meta ledger-raw">{`${l.title ?? ''} ${l.body ?? ''}`.trim()}</p>
              </div>
            </div>
          ))}
          {log.length === 0 ? <p className="muted">Belum ada notification diterima.</p> : null}
        </div>
      </section>

      <RulesPanel />
      <ShortcutHelp />

      <section className="panel">
        <SignOutButton />
      </section>
    </div>
  )
}

function ReviewItem({ item, onDone }: { item: IngestLog; onDone: () => void }) {
  const { accounts, categories, saveTransaction, resolveLog } = useLedger()
  const p = item.parsed
  const [type, setType] = useState<TxType>(p?.direction ?? 'expense')
  const [amount, setAmount] = useState(String(p?.amount ?? ''))
  const [account, setAccount] = useState(accounts[0]?.id ?? '')
  const [category, setCategory] = useState(type === 'income' ? 'bolt' : 'other')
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
    <form className="panel form" onSubmit={save}>
      <p className="eyebrow">
        {item.app} · {localParts(item.received_at).time}
      </p>
      <p className="ledger-raw">{`${item.title ?? ''} ${item.body ?? ''}`.trim()}</p>
      <p className="form-hint">{item.reason}</p>
      <div className="segmented">
        {(['expense', 'income'] as const).map((k) => (
          <button key={k} type="button" className={`segmented__btn${type === k ? ' is-active' : ''}`} onClick={() => setType(k)}>
            {k === 'expense' ? 'Keluar' : 'Masuk'}
          </button>
        ))}
      </div>
      <div className="ledger-row2">
        <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="RM" />
        <select value={account} onChange={(e) => setAccount(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <select value={category} onChange={(e) => setCategory(e.target.value)}>
        {mains.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="form__actions form__actions--wrap">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          Simpan {amount ? money(Number(amount)) : ''}
        </button>
        <button type="button" className="btn btn--ghost" onClick={ignore} disabled={busy}>
          Abaikan
        </button>
      </div>
    </form>
  )
}

function RulesPanel() {
  const { rules, categories, saveRule, deleteRule } = useLedger()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', app: '', direction: '', pattern: '', action: 'categorize', category: 'food' })
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? id ?? ''

  async function add(e: FormEvent) {
    e.preventDefault()
    const cat = categories.find((c) => c.id === form.category)
    const rule: Omit<Rule, 'id'> = {
      priority: 60,
      name: form.name.trim() || form.pattern.trim(),
      app: form.app.trim() || null,
      direction: (form.direction || null) as TxType | null,
      pattern: form.pattern.trim() || null,
      action: form.action as Rule['action'],
      category_id: form.action === 'skip' ? null : (cat?.parent_id ?? form.category),
      subcategory_id: form.action === 'skip' ? null : cat?.parent_id ? form.category : null,
      enabled: true,
    }
    await saveRule(rule)
    setForm({ ...form, name: '', pattern: '' })
    setOpen(false)
  }

  return (
    <section className="panel">
      <div className="panel__head">
        <h2>Peraturan auto</h2>
        <button type="button" className="btn btn--ghost" onClick={() => setOpen(!open)}>
          {open ? 'Tutup' : '+ Peraturan'}
        </button>
      </div>
      {open ? (
        <form className="form" onSubmit={add}>
          <input placeholder="Nama (pilihan)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Perkataan dalam notification (regex), contoh: PETRON|SHELL" value={form.pattern} onChange={(e) => setForm({ ...form, pattern: e.target.value })} />
          <div className="ledger-row2">
            <input placeholder="App (pilihan)" value={form.app} onChange={(e) => setForm({ ...form, app: e.target.value })} />
            <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
              <option value="">Masuk & keluar</option>
              <option value="income">Masuk sahaja</option>
              <option value="expense">Keluar sahaja</option>
            </select>
          </div>
          <div className="ledger-row2">
            <select value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value })}>
              <option value="categorize">Letak kategori</option>
              <option value="skip">Abaikan notification</option>
            </select>
            {form.action === 'categorize' ? (
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.parent_id ? `↳ ${c.name}` : c.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <button type="submit" className="btn btn--primary">
            Simpan peraturan
          </button>
        </form>
      ) : null}
      <div className="entry-list">
        {rules.map((r) => (
          <div key={r.id} className="entry">
            <div>
              <p className="entry__title">{r.name || r.pattern || '(semua)'}</p>
              <p className="entry__meta">
                {r.app ? `${r.app} · ` : ''}
                {r.direction === 'income' ? 'masuk · ' : r.direction === 'expense' ? 'keluar · ' : ''}
                {r.action === 'skip' ? 'abaikan' : `→ ${catName(r.subcategory_id ?? r.category_id)}`}
              </p>
            </div>
            <div className="entry__actions">
              <button type="button" className="text-link" onClick={() => void saveRule({ ...r, enabled: !r.enabled })}>
                {r.enabled ? 'On' : 'Off'}
              </button>
              <button type="button" className="text-link text-danger" onClick={() => window.confirm('Padam peraturan?') && void deleteRule(r.id)}>
                Padam
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function ShortcutHelp() {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const sample = JSON.stringify({ app: 'TNG eWallet', title: 'Payment', body: 'Payment of RM13.50 to KEDAI X', time: `${nowParts().date}T12:00:00+08:00` })
  return (
    <section className="panel">
      <h2>Setup Shortcut</h2>
      <ol className="muted ledger-steps">
        <li>Shortcuts → Automation → baru → <b>Notification</b> → pilih app bank (TNG eWallet, MAE, AEON Bank, CIMB OCTO).</li>
        <li>Run Immediately, Notify off.</li>
        <li>
          Action <b>Get Contents of URL</b>: <code>{origin}/api/ingest</code>, Method POST, Header{' '}
          <code>Authorization: Bearer &lt;INGEST_TOKEN&gt;</code>.
        </li>
        <li>
          JSON body: <code>app</code> = nama app, <code>title</code> = Notification Title, <code>body</code> = Notification Body.
        </li>
        <li>
          Apple Pay: automation <b>Wallet</b> → JSON <code>{'{"source":"wallet","amount":…,"merchant":…,"card":"Maybank"}'}</code>.
        </li>
      </ol>
      <p className="form-hint">Contoh body: {sample}</p>
    </section>
  )
}
