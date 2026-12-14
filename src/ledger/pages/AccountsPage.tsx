import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorBanner, LedgerGate, money, MonthNav } from '../components'
import { byCategory, monthTotals } from '../stats'
import type { Account, AccountType } from '../types'
import { useLedger } from '../useLedger'

const TYPE_LABEL: Record<AccountType, string> = {
  bank: 'Bank',
  ewallet: 'E-wallet',
  cash: 'Tunai',
  credit: 'Kad kredit',
}

export function AccountsPage() {
  return (
    <LedgerGate>
      <AccountsInner />
    </LedgerGate>
  )
}

function AccountsInner() {
  const { balances, accounts, transactions, categoryName, reviewCount, loading, refresh } = useLedger()
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const visible = balances.filter((b) => !b.archived)
  const total = visible.reduce((s, b) => s + b.balance, 0)
  const totals = monthTotals(transactions)
  const topSpend = byCategory(transactions, 'expense').slice(0, 5)

  return (
    <div className="stack">
      <section className="page-header">
        <div>
          <h1>Akaun</h1>
          <p className="muted">Baki semua akaun, dikira dari transaksi & transfer.</p>
        </div>
        <button type="button" className="btn btn--ghost" onClick={() => void refresh()} disabled={loading}>
          {loading ? '…' : 'Muat semula'}
        </button>
      </section>

      <ErrorBanner />

      {reviewCount > 0 ? (
        <Link to="/semak" className="panel insight insight--watch">
          {reviewCount} notification perlu disemak →
        </Link>
      ) : null}

      <section className="panel hero-balance">
        <p className="hero-balance__label">Jumlah baki</p>
        <p className="hero-balance__value">{money(total)}</p>
        <p className="hero-balance__sub">{visible.length} akaun</p>
      </section>

      <section className="panel">
        <div className="entry-list">
          {visible.map((b) => {
            const acc = accounts.find((a) => a.id === b.id)
            return (
              <button key={b.id} type="button" className="entry ledger-entry-btn" onClick={() => acc && setEditing(acc)}>
                <div>
                  <p className="entry__title">{b.name}</p>
                  <p className="entry__meta">{TYPE_LABEL[b.type]}</p>
                </div>
                <div className="entry__right">
                  <p className={`entry__amount${b.balance < 0 ? ' entry__amount--out' : ''}`}>{money(b.balance)}</p>
                </div>
              </button>
            )
          })}
        </div>
        <div className="form__actions">
          <button type="button" className="btn btn--ghost" onClick={() => setEditing('new')}>
            + Tambah akaun
          </button>
        </div>
      </section>

      {editing ? <AccountForm account={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}

      <MonthNav />
      <section className="panel">
        <div className="summary-rows">
          <div className="summary-row">
            <span>Duit masuk</span>
            <strong className="text-positive">{money(totals.income)}</strong>
          </div>
          <div className="summary-row">
            <span>Belanja</span>
            <strong className="text-danger">{money(totals.expense)}</strong>
          </div>
          <div className="summary-row summary-row--total">
            <span>Bersih</span>
            <strong>{money(totals.net)}</strong>
          </div>
        </div>
        <p className="form-hint">Transfer antara akaun sendiri dan rekod "jangan kira" tak masuk kiraan ni.</p>
      </section>

      {topSpend.length ? (
        <section className="panel">
          <h2>Belanja terbesar</h2>
          <div className="summary-rows">
            {topSpend.map((c) => (
              <div key={c.id} className="summary-row">
                <span>{categoryName(c.id)}</span>
                <strong>{money(c.amount)}</strong>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function AccountForm({ account, onDone }: { account: Account | null; onDone: () => void }) {
  const { saveAccount, accounts } = useLedger()
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'bank')
  const [opening, setOpening] = useState(String(account?.opening_balance ?? 0))
  const [apps, setApps] = useState((account?.notify_apps ?? []).join(', '))
  const [archived, setArchived] = useState(account?.archived ?? false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await saveAccount({
        id: account?.id,
        name: name.trim(),
        type,
        opening_balance: Number(opening) || 0,
        notify_apps: apps.split(',').map((s) => s.trim()).filter(Boolean),
        sort: account?.sort ?? accounts.length + 1,
        archived,
      })
      onDone()
    } catch {
      /* banner */
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>{account ? `Edit ${account.name}` : 'Akaun baru'}</h2>
      <label>
        Nama
        <input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Jenis
        <select value={type} onChange={(e) => setType(e.target.value as AccountType)}>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Baki permulaan (RM)
        <input type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} />
      </label>
      <p className="form-hint">
        Baki permulaan ialah baki sebelum transaksi pertama. Kalau baki tak sama dengan bank, ubah angka ni.
      </p>
      <label>
        Nama app notification (pisah dengan koma)
        <input value={apps} onChange={(e) => setApps(e.target.value)} placeholder="Contoh: TNG eWallet" />
      </label>
      <p className="form-hint">Notification dari app ni akan direkod ke akaun ni secara automatik.</p>
      {account ? (
        <label className="ledger-check">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          Arkibkan (sorok) akaun ni
        </label>
      ) : null}
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          Simpan
        </button>
        <button type="button" className="btn btn--ghost" onClick={onDone}>
          Batal
        </button>
      </div>
    </form>
  )
}
