import { createContext, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Icon } from './icons'
import { catMeta } from './meta'
import { localParts, nowParts, toIso } from './time'
import type { PaymentMethod, Transaction, Transfer, TxType } from './types'
import { Sheet } from './ui'
import { useLedger } from './useLedger'
import { catLabel, t } from './i18n'
import { scanReceipt, shrink, useAiAvailable, type ScanResult } from './scan'
import { rest } from '../lib/sb'
import { money } from './ui'
import { noteLabel, noteToStore } from './noteLabel'

export type EntryTarget =
  | { mode: 'new'; kind?: TxType | 'transfer'; accountId?: string; category?: string; note?: string; scanFile?: File; tripId?: string }
  | { mode: 'edit-tx'; tx: Transaction; focusNote?: boolean }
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
  const { accounts, categories, trips, saveTransaction, deleteTransaction, saveTransfer, deleteTransfer, convertToTransfer } =
    useLedger()
  const active = accounts.filter((a) => !a.archived)
  const today = nowParts().date
  // Trips worth offering: not archived and not over for more than 30 days (plus the one already picked).
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
  const ongoing = trips.find((x) => !x.archived && x.start_date <= today && x.end_date >= today)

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
        note: noteLabel(t.note),
        exclude: t.exclude_from_reports,
        pay: (t.payment_method ?? '') as PaymentMethod | '',
        trip: t.trip_id ?? '',
        fx: t.original_amount != null ? String(t.original_amount) : '',
        refund: t.refund_of ?? '',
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
        note: noteLabel(t.note),
        exclude: false,
        pay: '' as PaymentMethod | '',
        trip: '',
        fx: '',
        refund: '',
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
      pay: '' as PaymentMethod | '',
      trip: target.tripId ?? (kind === 'expense' ? (ongoing?.id ?? '') : ''),
      fx: '',
      refund: '',
      ...nowParts(),
    }
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const [f, setF] = useState(init)
  const [busy, setBusy] = useState(false)
  const [convertTo, setConvertTo] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const [scanning, setScanning] = useState(false)
  const ai = useAiAvailable()
  // undefined = untouched, '' = removed, data URL = new photo
  const [receipt, setReceipt] = useState<string | undefined>(undefined)
  const [scanMsg, setScanMsg] = useState('')

  function applyScan(r: ScanResult) {
    const cat = categories.find((c) => c.id === r.category && !c.parent_id) ? r.category : 'other'
    const sub = r.subcategory && categories.some((c) => c.id === r.subcategory && c.parent_id === cat) ? r.subcategory : ''
    // Cash receipts go to the cash account (e.g. Rezeki) when there is one.
    const cash = r.payment === 'cash' ? active.find((a) => a.type === 'cash') : undefined
    const note = [r.merchant, r.fuel_type && r.litres ? `${r.fuel_type} ${r.litres}L` : r.summary].filter(Boolean).join(' · ')
    setF((p) => ({
      ...p,
      kind: 'expense',
      amount: r.amount != null ? String(r.amount) : p.amount,
      category: cat,
      sub,
      note: note || p.note,
      account: cash?.id ?? p.account,
      pay: r.payment === 'cash' ? 'cash' : r.payment === 'card' ? 'card' : r.payment === 'ewallet' ? 'qr' : p.pay,
      date: r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : p.date,
      time: r.time && /^\d{2}:\d{2}$/.test(r.time) ? r.time : p.time,
    }))
    setScanMsg(r.amount != null ? t('Siap. Semak dulu sebelum simpan.') : t('Jumlah tak jelas, isi sendiri.'))
  }

  async function runScan(file: File) {
    setScanning(true)
    setScanMsg('')
    try {
      void shrink(file, 1000, 0.6).then((b) => setReceipt(`data:image/jpeg;base64,${b}`)).catch(() => {})
      applyScan(await scanReceipt(file))
    } catch (err) {
      setScanMsg((err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  useEffect(() => {
    if (target.mode === 'new' && target.scanFile) void runScan(target.scanFile)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const editing = target.mode !== 'new'
  const isTransfer = f.kind === 'transfer'
  const trip = trips.find((x) => x.id === f.trip)
  const tripOptions = trips.filter((x) => x.id === f.trip || (!x.archived && x.end_date >= cutoff))
  const foreign = trip && trip.currency !== 'MYR' ? trip : null

  function setFx(v: string) {
    setF((p) => {
      const n = Number(v)
      const rate = foreign?.rate
      return { ...p, fx: v, amount: rate && v && Number.isFinite(n) ? (Math.round(n * rate * 100) / 100).toFixed(2) : p.amount }
    })
  }
  // A refund keeps the expense category of what it pays back.
  const mains = categories.filter((c) => !c.parent_id && (c.kind === 'both' || c.kind === (f.refund && f.kind === 'income' ? 'expense' : f.kind)))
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
          { from_account_id: f.account, to_account_id: f.to, amount, occurred_at, note: noteToStore(f.note.trim(), target.mode === 'edit-transfer' ? target.transfer.note : null) },
          target.mode === 'edit-transfer' ? target.transfer.id : undefined,
        )
      } else {
        const savedId = await saveTransaction(
          {
            type: f.kind as TxType,
            amount,
            account_id: f.account || null,
            category_id: f.category,
            subcategory_id: f.sub || null,
            note: noteToStore(f.note.trim(), target.mode === 'edit-tx' ? target.tx.note : null),
            occurred_at,
            exclude_from_reports: f.exclude,
            payment_method: f.pay || (active.find((a) => a.id === f.account)?.type === 'cash' ? 'cash' : null),
            trip_id: f.trip || null,
            refund_of: f.kind === 'income' && f.refund ? f.refund : null,
            original_currency: trip && trip.currency !== 'MYR' && f.fx ? trip.currency : null,
            original_amount: trip && trip.currency !== 'MYR' && f.fx ? Math.round(Number(f.fx) * 100) / 100 : null,
          },
          target.mode === 'edit-tx' ? target.tx.id : undefined,
        )
        // Keep the receipt photo with the entry (stored apart so lists stay light).
        if (savedId && receipt !== undefined) {
          if (receipt)
            await rest('receipts?on_conflict=transaction_id', {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
              body: JSON.stringify({ transaction_id: savedId, image: receipt }),
            }).catch(() => {})
          else await rest(`receipts?transaction_id=eq.${savedId}`, { method: 'DELETE' }).catch(() => {})
        }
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

  const title = editing ? 'Edit' : isTransfer ? 'Transfer' : f.kind === 'income' ? t('Duit masuk') : t('Belanja')

  return (
    <Sheet title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {!editing || target.mode === 'edit-tx' ? (
          <div className="seg">
            {(editing ? (['expense', 'income'] as Kind[]) : (['expense', 'income', 'transfer'] as Kind[])).map((k) => (
              <button key={k} type="button" className={f.kind === k ? 'on' : ''} onClick={() => pickKind(k)}>
                {k === 'expense' ? t('Keluar') : k === 'income' ? t('Masuk') : 'Transfer'}
              </button>
            ))}
          </div>
        ) : null}

        {ai && !editing && !isTransfer ? (
          <label className={`scan-btn${scanning ? ' busy' : ''}`}>
            <Icon name={scanning ? 'receipt' : 'camera'} size={18} />
            {scanning ? t('AI tengah baca resit…') : t('Scan resit')}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              disabled={scanning}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void runScan(file)
              }}
            />
          </label>
        ) : null}
        {scanMsg ? <p className="small muted" style={{ margin: '-4px 4px 0' }}>{scanMsg}</p> : null}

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
            autoFocus={!editing && !(target.mode === 'new' && target.scanFile)}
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

        {!isTransfer && tripOptions.length ? (
          <div className="stack" style={{ gap: 8 }}>
            <span className="small muted" style={{ padding: '0 4px' }}>
              {t('Trip')}
            </span>
            <div className="chips">
              <button type="button" className={`chip${!f.trip ? ' on' : ''}`} onClick={() => setF((p) => ({ ...p, trip: '', fx: '' }))}>
                {t('Tiada')}
              </button>
              {tripOptions.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={`chip${f.trip === x.id ? ' on' : ''}`}
                  onClick={() => setF((p) => ({ ...p, trip: x.id, fx: x.id === p.trip ? p.fx : '' }))}
                >
                  <Icon name="plane" size={15} /> {x.name}
                </button>
              ))}
            </div>
            {foreign ? (
              <label className="field">
                {t('Jumlah dalam {cur}', { cur: foreign.currency })}
                <input inputMode="decimal" type="number" step="0.01" min="0" placeholder="0.00" value={f.fx} onChange={(e) => setFx(e.target.value)} />
                <span className="small faint">
                  {foreign.rate
                    ? t('1 {cur} = RM{rate} · RM dikira automatik', { cur: foreign.currency, rate: foreign.rate })
                    : t('Set kadar tukaran dalam trip untuk kira RM automatik')}
                </span>
              </label>
            ) : null}
          </div>
        ) : null}

        {!isTransfer && f.kind === 'income' ? <RefundPicker value={f.refund} onPick={(x) => setF((p) => (x ? { ...p, refund: x.id, category: x.category_id, sub: x.subcategory_id ?? '', account: x.account_id ?? p.account, trip: x.trip_id ?? p.trip, note: p.note || `Refund · ${x.note}` } : { ...p, refund: '' }))} /> : null}

        <label className="field">
          {t('Catatan')}
          <input
            value={f.note}
            onChange={(e) => set('note', e.target.value)}
            placeholder={t('Nama penghantar / kedai')}
            autoFocus={target.mode === 'edit-tx' && target.focusNote}
            onFocus={(e) => target.mode === 'edit-tx' && target.focusNote && /\bQR$/.test(e.currentTarget.value) && e.currentTarget.select()}
          />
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
          <div className="chips">
            {(
              [
                ['cash', t('Tunai')],
                ['qr', 'QR'],
                ['card', t('Kad')],
                ['transfer', 'Transfer'],
              ] as [PaymentMethod, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" className={`chip${f.pay === k ? ' on' : ''}`} onClick={() => set('pay', f.pay === k ? '' : k)}>
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {!isTransfer ? (
          <ReceiptRow
            txId={target.mode === 'edit-tx' ? target.tx.id : null}
            value={receipt}
            onChange={setReceipt}
          />
        ) : null}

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

/** For income: mark it as a refund of an earlier expense, so it comes off spending instead of counting as income. */
function RefundPicker({ value, onPick }: { value: string; onPick: (tx: Transaction | null) => void }) {
  const { categoryName } = useLedger()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Transaction[] | null>(null)
  const [picked, setPicked] = useState<Transaction | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!value) {
      setPicked(null)
      return
    }
    if (picked?.id === value) return
    void rest<Transaction[]>(`transactions?select=*&id=eq.${value}`).then((r) => setPicked(r[0] ? { ...r[0], amount: Number(r[0].amount) } : null)).catch(() => {})
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || rows) return
    const from = new Date(Date.now() - 120 * 864e5).toISOString()
    void rest<Transaction[]>(`transactions?select=*&type=eq.expense&occurred_at=gte.${encodeURIComponent(from)}&order=occurred_at.desc&limit=200`)
      .then((r) => setRows(r.map((x) => ({ ...x, amount: Number(x.amount) }))))
      .catch(() => setRows([]))
  }, [open, rows])

  if (picked)
    return (
      <div className="refund-chip">
        <Icon name="repeat" size={16} />
        <span style={{ flex: 1, minWidth: 0 }}>
          {t('Refund untuk')} <b>{noteLabel(picked.note) || categoryName(picked.category_id)}</b> · {money(picked.amount)}
        </span>
        <button type="button" className="link" onClick={() => onPick(null)} aria-label={t('Buang')}>
          ✕
        </button>
      </div>
    )

  const shown = (rows ?? []).filter((x) => !q.trim() || `${x.note} ${x.amount}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="stack" style={{ gap: 8 }}>
      <button type="button" className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(!open)}>
        <Icon name="repeat" size={15} /> {t('Ni refund? Pilih belanja asal')}
      </button>
      {open ? (
        <div className="card card--flush" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <div style={{ padding: '8px 12px' }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Cari catatan atau amaun')} />
          </div>
          {rows === null ? <div className="empty">…</div> : null}
          {shown.map((x) => (
            <button
              key={x.id}
              type="button"
              className="row"
              onClick={() => {
                setPicked(x)
                setOpen(false)
                onPick(x)
              }}
            >
              <span className="row__main">
                <span className="row__title" style={{ display: 'block' }}>
                  {noteLabel(x.note) || categoryName(x.category_id)}
                </span>
                <span className="row__meta" style={{ display: 'block' }}>
                  {localParts(x.occurred_at).date} · {categoryName(x.subcategory_id ?? x.category_id)}
                </span>
              </span>
              <span className="row__right out">−{money(x.amount)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Receipt photo for an entry: shows the saved one (loaded on demand) or the one just taken. */
function ReceiptRow({ txId, value, onChange }: { txId: string | null; value: string | undefined; onChange: (v: string | undefined) => void }) {
  const [saved, setSaved] = useState<string | null | undefined>(txId ? undefined : null)
  const [view, setView] = useState(false)
  useEffect(() => {
    if (!txId) return
    void rest<{ image: string }[]>(`receipts?select=image&transaction_id=eq.${txId}`)
      .then((r) => setSaved(r[0]?.image ?? null))
      .catch(() => setSaved(null))
  }, [txId])
  const shown = value === undefined ? saved : value || null

  return (
    <div className="receipt-row">
      {shown ? (
        <>
          <button type="button" className="receipt-thumb" style={{ backgroundImage: `url(${shown})` }} onClick={() => setView(true)} aria-label={t('Lihat resit')} />
          <span className="small muted" style={{ flex: 1 }}>
            {t('Resit disimpan')}
          </span>
          <button type="button" className="link small" onClick={() => onChange('')}>
            {t('Buang')}
          </button>
        </>
      ) : (
        <label className="link small" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <Icon name="receipt" size={15} /> {saved === undefined ? '…' : t('Lampirkan gambar resit')}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void shrink(file, 1000, 0.6).then((b) => onChange(`data:image/jpeg;base64,${b}`))
            }}
          />
        </label>
      )}
      {view && shown ? (
        <div className="receipt-view" onClick={() => setView(false)}>
          <img src={shown} alt={t('Resit')} />
        </div>
      ) : null}
    </div>
  )
}
