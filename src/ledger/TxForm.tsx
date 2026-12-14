import { useMemo, useState, type FormEvent } from 'react'
import { localParts, nowParts, toIso } from './time'
import type { Transaction, Transfer, TxType } from './types'
import { useLedger } from './useLedger'

export type FormTarget =
  | { mode: 'new'; kind: TxType | 'transfer' }
  | { mode: 'edit-tx'; tx: Transaction }
  | { mode: 'edit-transfer'; transfer: Transfer }

export function TxForm({ target, onDone }: { target: FormTarget; onDone: () => void }) {
  const {
    accounts,
    categories,
    saveTransaction,
    deleteTransaction,
    saveTransfer,
    deleteTransfer,
    convertToTransfer,
  } = useLedger()
  const active = accounts.filter((a) => !a.archived)

  const initial = useMemo(() => {
    if (target.mode === 'edit-tx') {
      const t = target.tx
      return {
        kind: t.type as TxType | 'transfer',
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
        kind: 'transfer' as const,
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
    return {
      kind: target.kind,
      amount: '',
      account: active[0]?.id ?? '',
      to: active[1]?.id ?? '',
      category: target.kind === 'income' ? 'bolt' : 'food',
      sub: '',
      note: '',
      exclude: false,
      ...nowParts(),
    }
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const [f, setF] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [convertTo, setConvertTo] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  const mains = categories.filter(
    (c) => !c.parent_id && (c.kind === 'both' || c.kind === f.kind),
  )
  const subs = categories.filter((c) => c.parent_id === f.category)
  const isTransfer = f.kind === 'transfer'
  const editing = target.mode !== 'new'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const amount = Math.round(Number(f.amount) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) return
    setBusy(true)
    try {
      const occurred_at = toIso(f.date, f.time)
      if (isTransfer) {
        if (!f.account || !f.to || f.account === f.to) throw new Error('Pilih dua akaun yang berbeza')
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
      onDone()
    } catch {
      /* error banner shows the message */
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm('Padam rekod ni?')) return
    setBusy(true)
    try {
      if (target.mode === 'edit-tx') await deleteTransaction(target.tx.id)
      if (target.mode === 'edit-transfer') await deleteTransfer(target.transfer.id)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  async function convert() {
    if (target.mode !== 'edit-tx' || !convertTo) return
    setBusy(true)
    try {
      await convertToTransfer(target.tx, convertTo)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  const title = editing
    ? isTransfer
      ? 'Edit transfer'
      : 'Edit rekod'
    : isTransfer
      ? 'Transfer baru'
      : f.kind === 'income'
        ? 'Duit masuk'
        : 'Belanja'

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>{title}</h2>

      {!editing ? (
        <div className="segmented segmented--3">
          {(['expense', 'income', 'transfer'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`segmented__btn${f.kind === k ? ' is-active' : ''}`}
              onClick={() =>
                setF((p) => ({ ...p, kind: k, category: k === 'income' ? 'bolt' : k === 'expense' ? 'food' : p.category, sub: '' }))
              }
            >
              {k === 'expense' ? 'Keluar' : k === 'income' ? 'Masuk' : 'Transfer'}
            </button>
          ))}
        </div>
      ) : null}

      <label>
        Amaun (RM)
        <input inputMode="decimal" type="number" step="0.01" min="0.01" value={f.amount} onChange={(e) => set('amount', e.target.value)} required autoFocus={!editing} />
      </label>

      <label>
        {isTransfer ? 'Dari akaun' : 'Akaun'}
        <select value={f.account} onChange={(e) => set('account', e.target.value)}>
          {active.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>

      {isTransfer ? (
        <label>
          Ke akaun
          <select value={f.to} onChange={(e) => set('to', e.target.value)}>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <label>
            Kategori
            <select value={f.category} onChange={(e) => setF((p) => ({ ...p, category: e.target.value, sub: '' }))}>
              {mains.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {subs.length ? (
            <label>
              Subkategori
              <select value={f.sub} onChange={(e) => set('sub', e.target.value)}>
                <option value="">—</option>
                {subs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      )}

      <label>
        Catatan
        <input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Contoh: nama penghantar / kedai" />
      </label>

      <div className="ledger-row2">
        <label>
          Tarikh
          <input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <label>
          Masa
          <input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} />
        </label>
      </div>

      {!isTransfer ? (
        <label className="ledger-check">
          <input type="checkbox" checked={f.exclude} onChange={(e) => set('exclude', e.target.checked)} />
          Jangan kira dalam laporan (contoh: bayar hutang, duit orang)
        </label>
      ) : null}

      <div className="form__actions form__actions--wrap">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? '…' : 'Simpan'}
        </button>
        <button type="button" className="btn btn--ghost" onClick={onDone}>
          Batal
        </button>
        {editing ? (
          <button type="button" className="btn btn--ghost text-danger" onClick={remove} disabled={busy}>
            Padam
          </button>
        ) : null}
      </div>

      {target.mode === 'edit-tx' ? (
        <div className="ledger-convert">
          <p className="form-hint">
            Sebenarnya duit ni pindah antara akaun sendiri? Jadikan transfer
            {target.tx.type === 'expense' ? ' ke:' : ' dari:'}
          </p>
          <div className="form__actions form__actions--wrap">
            <select value={convertTo} onChange={(e) => setConvertTo(e.target.value)}>
              <option value="">Pilih akaun…</option>
              {active
                .filter((a) => a.id !== target.tx.account_id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            <button type="button" className="btn btn--ghost" disabled={!convertTo || busy} onClick={convert}>
              Jadikan transfer
            </button>
          </div>
        </div>
      ) : null}
    </form>
  )
}
