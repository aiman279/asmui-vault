import { createContext, useContext, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Icon } from './icons'
import { catMeta } from './meta'
import { localParts, nowParts, toIso } from './time'
import type { Transaction, Transfer, TxType } from './types'
import { Sheet } from './ui'
import { useLedger } from './useLedger'
import { catLabel, t } from './i18n'

export type EntryTarget =
  | { mode: 'new'; kind?: TxType | 'transfer'; accountId?: string; category?: string; note?: string }
  | { mode: 'edit-tx'; tx: Transaction }
  | { mode: 'edit-transfer'; transfer: Transfer }

const EntryContext = createContext<(t: EntryTarget) => void>(() => {})

// eslint-disable-next-line react-refresh/only-export-components
export function useEntry() {
  return useContext(EntryContext)
}

export function EntryProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const [key, setKey] = useState(0)
  const open = (t: EntryTarget) => {
    setKey((k) => k + 1)
    setTarget(t)
  }
  return (
    <EntryContext.Provider value={open}>
      {children}
      {target ? <EntrySheet key={key} target={target} onClose={() => setTarget(null)} /> : null}
    </EntryContext.Provider>
  )
}

type Kind = TxType | 'transfer'

function EntrySheet({ target, onClose }: { target: EntryTarget; onClose: () => void }) {
  const { accounts, categories, saveTransaction, deleteTransaction, saveTransfer, deleteTransfer, convertToTransfer } =
    useLedger()
  const active = accounts.filter((a) => !a.archived)

  const init = useMemo(() => {
    if (target.mode === 'edit-tx') {
      const t = target.tx
      return {
        kind: t.type as Kind,
        amount: String(t.amount),
        account: t.account_id ?? '',
        to: '',
        category: t.category_id,
        sub: t.subcategory_id ?? '',
        note: t.note,
        exclude: t.exclude_from_reports,
        ...localParts(t.occurred_at),
      }
    }
    if (target.mode === 'edit-transfer') {
      const t = target.transfer
      return {
        kind: 'transfer' as Kind,
        amount: String(t.amount),
        account: t.from_account_id,
        to: t.to_account_id,
        category: 'other',
        sub: '',
        note: t.note,
        exclude: false,
        ...localParts(t.occurred_at),
      }
    }
    const kind = target.kind ?? 'expense'
    return {
      kind,
      amount: '',
      account: target.accountId ?? active[0]?.id ?? '',
      to: active[1]?.id ?? '',
      category: target.category ?? (kind === 'income' ? 'bolt' : 'food'),
      sub: '',
      note: target.note ?? '',
      exclude: false,
      ...nowParts(),
    }
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const [f, setF] = useState(init)
  const [busy, setBusy] = useState(false)
  const [convertTo, setConvertTo] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  const editing = target.mode !== 'new'
  const isTransfer = f.kind === 'transfer'
  const mains = categories.filter((c) => !c.parent_id && (c.kind === 'both' || c.kind === f.kind))
  const subs = categories.filter((c) => c.parent_id === f.category)

  function pickKind(k: Kind) {
    setF((p) => ({ ...p, kind: k, category: k === 'income' ? 'bolt' : k === 'expense' ? 'food' : p.category, sub: '' }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const amount = Math.round(Number(f.amount) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) return
    setBusy(true)
    try {
      const occurred_at = toIso(f.date, f.time)
      if (isTransfer) {
        if (!f.account || !f.to || f.account === f.to) throw new Error(t('Pilih dua akaun berbeza'))
        await saveTransfer(
          { from_account_id: f.account, to_account_id: f.to, amount, occurred_at, note: f.note.trim() },
          target.mode === 'edit-transfer' ? target.transfer.id : undefined,
        )
      } else {
        await saveTransaction(
          {
            type: f.kind as TxType,
            amount,
            account_id: f.account || null,
            category_id: f.category,
            subcategory_id: f.sub || null,
            note: f.note.trim(),
            occurred_at,
            exclude_from_reports: f.exclude,
          },
          target.mode === 'edit-tx' ? target.tx.id : undefined,
        )
      }
      onClose()
    } catch {
      /* error banner shows it */
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm(t('Padam rekod ni?'))) return
    setBusy(true)
    try {
      if (target.mode === 'edit-tx') await deleteTransaction(target.tx.id)
      if (target.mode === 'edit-transfer') await deleteTransfer(target.transfer.id)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  async function convert() {
    if (target.mode !== 'edit-tx' || !convertTo) return
    setBusy(true)
    try {
      await convertToTransfer(target.tx, convertTo)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const title = editing ? 'Edit' : isTransfer ? 'Transfer' : f.kind === 'income' ? 'Duit masuk' : t('Belanja')

  return (
    <Sheet title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {!editing || target.mode === 'edit-tx' ? (
          <div className="seg">
            {(editing ? (['expense', 'income'] as Kind[]) : (['expense', 'income', 'transfer'] as Kind[])).map((k) => (
              <button key={k} type="button" className={f.kind === k ? 'on' : ''} onClick={() => pickKind(k)}>
                {k === 'expense' ? 'Keluar' : k === 'income' ? 'Masuk' : 'Transfer'}
              </button>
            ))}
          </div>
        ) : null}

        <label className="amount">
          <span>RM</span>
          <input
            inputMode="decimal"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="0.00"
            value={f.amount}
            onChange={(e) => set('amount', e.target.value)}
            autoFocus={!editing}
            required
          />
        </label>

        {isTransfer ? (
          <div className="grid2">
            <label className="field">
              {t('Dari')}
              <select value={f.account} onChange={(e) => set('account', e.target.value)}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {t('Ke')}
              <select value={f.to} onChange={(e) => set('to', e.target.value)}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <>
            <div className="cat-grid">
              {mains.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat${f.category === c.id ? ' on' : ''}`}
                  onClick={() => setF((p) => ({ ...p, category: c.id, sub: '' }))}
                >
                  <b style={f.category === c.id ? undefined : { color: catMeta(c.id).tone }}>
                    <Icon name={catMeta(c.id).icon} size={22} />
                  </b>
                  {catLabel(c.id, c.name)}
                </button>
              ))}
            </div>
            {subs.length ? (
              <div className="chips">
                {subs.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip${f.sub === c.id ? ' on' : ''}`}
                    onClick={() => set('sub', f.sub === c.id ? '' : c.id)}
                  >
                    <Icon name={catMeta(c.id).icon} size={15} /> {catLabel(c.id, c.name)}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="chips">
              {active.map((a) => (
                <button key={a.id} type="button" className={`chip${f.account === a.id ? ' on' : ''}`} onClick={() => set('account', a.id)}>
                  {a.name}
                </button>
              ))}
            </div>
          </>
        )}

        <label className="field">
          {t('Catatan')}
          <input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder={t('Nama penghantar / kedai')} />
        </label>

        <div className="grid2">
          <label className="field">
            {t('Tarikh')}
            <input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} required />
          </label>
          <label className="field">
            {t('Masa')}
            <input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} />
          </label>
        </div>

        {!isTransfer ? (
          <label className="check">
            <input type="checkbox" checked={f.exclude} onChange={(e) => set('exclude', e.target.checked)} />
            {t('Jangan kira dalam laporan')}
          </label>
        ) : null}

        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? '…' : t('Simpan')}
        </button>

        {target.mode === 'edit-tx' ? (
          <div className="card" style={{ background: 'var(--card-2)' }}>
            <p className="small muted">
              {t('Duit ni sebenarnya pindah antara akaun sendiri? Jadikan transfer {dir}:', { dir: target.tx.type === 'expense' ? t('ke') : t('dari') })}
            </p>
            <div className="grid2" style={{ marginTop: 10 }}>
              <select className="input" value={convertTo} onChange={(e) => setConvertTo(e.target.value)}>
                <option value="">{t('Pilih akaun…')}</option>
                {active
                  .filter((a) => a.id !== target.tx.account_id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <button type="button" className="btn" disabled={!convertTo || busy} onClick={convert}>
                {t('Jadikan transfer')}
              </button>
            </div>
          </div>
        ) : null}

        {editing ? (
          <button type="button" className="btn btn--danger btn--block" onClick={remove} disabled={busy}>
            {t('Padam')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}
