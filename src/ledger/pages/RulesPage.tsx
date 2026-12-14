import { useState, type FormEvent } from 'react'
import { Badge } from '../icons'
import { catMeta } from '../meta'
import type { Rule, TxType } from '../types'
import { ErrorBanner, LedgerGate, Sheet, Top } from '../ui'
import { useLedger } from '../useLedger'

export function RulesPage() {
  return (
    <LedgerGate>
      <RulesInner />
    </LedgerGate>
  )
}

function RulesInner() {
  const { rules, categoryName, saveRule, deleteRule } = useLedger()
  const [open, setOpen] = useState(false)

  return (
    <div className="stack">
      <Top
        title="Peraturan"
        back
        action={
          <button type="button" className="link" onClick={() => setOpen(true)}>
            + Tambah
          </button>
        }
      />
      <p className="muted small" style={{ padding: '0 4px' }}>
        Notification bank dipadankan dari atas ke bawah. Peraturan pertama yang padan menentukan kategori, atau abaikan notification tu.
      </p>
      <ErrorBanner />
      <div className="card card--flush">
        <div className="list">
          {rules.map((r) => {
            const cat = r.subcategory_id ?? r.category_id
            return (
              <div key={r.id} className="row" style={{ opacity: r.enabled ? 1 : 0.45 }}>
                {r.action === 'skip' ? <Badge name="skip" tone="#8e8e93" /> : <Badge name={catMeta(cat).icon} tone={catMeta(cat).tone} />}
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {r.name || r.pattern || '(semua)'}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {r.app ? `${r.app} · ` : ''}
                    {r.direction === 'income' ? 'masuk · ' : r.direction === 'expense' ? 'keluar · ' : ''}
                    {r.action === 'skip' ? 'abaikan' : `→ ${categoryName(cat)}`}
                  </span>
                </span>
                <span style={{ display: 'flex', gap: 12 }}>
                  <button type="button" className="link" onClick={() => void saveRule({ ...r, enabled: !r.enabled })}>
                    {r.enabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    className="link"
                    style={{ color: 'var(--red)' }}
                    onClick={() => window.confirm('Padam peraturan ni?') && void deleteRule(r.id)}
                  >
                    Padam
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      </div>
      {open ? <RuleSheet onClose={() => setOpen(false)} /> : null}
    </div>
  )
}

function RuleSheet({ onClose }: { onClose: () => void }) {
  const { categories, saveRule } = useLedger()
  const [f, setF] = useState({ name: '', pattern: '', app: '', direction: '', action: 'categorize', category: 'food' })
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cat = categories.find((c) => c.id === f.category)
    const rule: Omit<Rule, 'id'> = {
      priority: 60,
      name: f.name.trim() || f.pattern.trim(),
      app: f.app.trim() || null,
      direction: (f.direction || null) as TxType | null,
      pattern: f.pattern.trim() || null,
      action: f.action as Rule['action'],
      category_id: f.action === 'skip' ? null : (cat?.parent_id ?? f.category),
      subcategory_id: f.action === 'skip' || !cat?.parent_id ? null : f.category,
      enabled: true,
    }
    setBusy(true)
    try {
      await saveRule(rule)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Peraturan baru" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          Perkataan dalam notification
          <input value={f.pattern} onChange={(e) => setF({ ...f, pattern: e.target.value })} placeholder="PETRON|SHELL" required />
        </label>
        <p className="faint small">Guna | untuk "atau". Huruf besar/kecil tak penting.</p>
        <label className="field">
          Nama (pilihan)
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <div className="grid2">
          <label className="field">
            App (pilihan)
            <input value={f.app} onChange={(e) => setF({ ...f, app: e.target.value })} placeholder="Semua" />
          </label>
          <label className="field">
            Arah
            <select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}>
              <option value="">Masuk & keluar</option>
              <option value="income">Masuk</option>
              <option value="expense">Keluar</option>
            </select>
          </label>
        </div>
        <div className="seg">
          <button type="button" className={f.action === 'categorize' ? 'on' : ''} onClick={() => setF({ ...f, action: 'categorize' })}>
            Letak kategori
          </button>
          <button type="button" className={f.action === 'skip' ? 'on' : ''} onClick={() => setF({ ...f, action: 'skip' })}>
            Abaikan
          </button>
        </div>
        {f.action === 'categorize' ? (
          <label className="field">
            Kategori
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parent_id ? `   ↳ ${c.name}` : c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          Simpan
        </button>
      </form>
    </Sheet>
  )
}
