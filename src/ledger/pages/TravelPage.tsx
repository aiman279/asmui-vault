import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SpendDonut } from '../Donut'
import { useEntry } from '../EntrySheet'
import { FeedList } from '../FeedList'
import { catLabel, lang, t } from '../i18n'
import { Icon } from '../icons'
import { round2 } from '../stats'
import { nowParts } from '../time'
import type { FeedItem, Transaction, Trip } from '../types'
import { ErrorBanner, LedgerGate, money, Sheet, Top } from '../ui'
import { useLedger } from '../useLedger'

const CURRENCIES = ['MYR', 'CNY', 'THB', 'IDR', 'SGD', 'JPY', 'KRW', 'VND', 'SAR', 'AED', 'TRY', 'USD', 'EUR', 'GBP', 'AUD']

const DAY = 864e5
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

function fmtDate(d: string): string {
  return new Date(`${d}T00:00:00`).toLocaleDateString(lang === 'en' ? 'en-MY' : 'ms-MY', { day: 'numeric', month: 'short' })
}

function fmtRange(trip: Trip): string {
  const y = trip.end_date.slice(0, 4)
  return `${fmtDate(trip.start_date)} – ${fmtDate(trip.end_date)} ${y}`
}

function status(trip: Trip): { label: string; tone: string } {
  const today = nowParts().date
  const total = days(trip.start_date, trip.end_date) + 1
  if (today < trip.start_date) {
    const n = days(today, trip.start_date)
    return { label: n === 1 ? t('Esok') : t('Lagi {n} hari', { n }), tone: '#4f9dff' }
  }
  if (today <= trip.end_date) return { label: t('Hari {d} / {n}', { d: days(trip.start_date, today) + 1, n: total }), tone: '#32d74b' }
  return { label: t('Selesai'), tone: '#8e8e93' }
}

/** Net trip cost: expenses minus money paid back (e.g. a friend's share). */
function tripTotals(txs: Transaction[], trip: Trip) {
  let spent = 0
  let back = 0
  let before = 0
  let foreign = 0
  for (const x of txs) {
    if (x.exclude_from_reports) continue
    if (x.type === 'income') {
      back += x.amount
      continue
    }
    spent += x.amount
    if (x.occurred_at.slice(0, 10) < trip.start_date) before += x.amount
    if (x.original_currency === trip.currency && x.original_amount != null) foreign += Number(x.original_amount)
  }
  return { spent: round2(spent), back: round2(back), net: round2(spent - back), before: round2(before), during: round2(spent - before), foreign: round2(foreign) }
}

function BudgetBar({ used, budget }: { used: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, (used / budget) * 100) : 0
  const over = used > budget
  return (
    <div className="bar" aria-hidden="true">
      <i style={{ width: `${pct}%`, background: over ? 'var(--red)' : pct > 80 ? '#ffb340' : 'var(--green)' }} />
    </div>
  )
}

// ───────────────────────── List ─────────────────────────

export function TravelPage() {
  return (
    <LedgerGate>
      <TravelInner />
    </LedgerGate>
  )
}

function TravelInner() {
  const { trips, loadTripTransactions, transactions } = useLedger()
  const [editing, setEditing] = useState<Trip | 'new' | null>(null)
  const [totals, setTotals] = useState<Record<string, number>>({})

  useEffect(() => {
    let alive = true
    void Promise.all(trips.map(async (x) => [x.id, tripTotals(await loadTripTransactions(x.id), x).net] as const))
      .then((rows) => alive && setTotals(Object.fromEntries(rows)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [trips, transactions, loadTripTransactions])

  const today = nowParts().date
  const upcoming = trips.filter((x) => !x.archived && x.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date))
  const past = trips.filter((x) => x.archived || x.end_date < today)

  return (
    <div className="stack">
      <Top
        title={t('Travel')}
        back
        action={
          <button type="button" className="round-btn" aria-label={t('Trip baru')} onClick={() => setEditing('new')}>
            +
          </button>
        }
      />
      <ErrorBanner />

      {trips.length === 0 ? (
        <div className="card empty">
          <Icon name="plane" size={28} />
          <p style={{ marginTop: 8 }}>{t('Belum ada trip.')}</p>
          <button type="button" className="btn btn--primary" style={{ marginTop: 12 }} onClick={() => setEditing('new')}>
            {t('+ Trip baru')}
          </button>
        </div>
      ) : null}

      {upcoming.length ? <span className="section-title">{t('Akan datang & sedang berjalan')}</span> : null}
      {upcoming.map((x) => (
        <TripCard key={x.id} trip={x} net={totals[x.id]} />
      ))}

      {past.length ? <span className="section-title">{t('Trip lepas')}</span> : null}
      {past.map((x) => (
        <TripCard key={x.id} trip={x} net={totals[x.id]} />
      ))}

      {editing ? <TripForm trip={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  )
}

function TripCard({ trip, net }: { trip: Trip; net?: number }) {
  const s = status(trip)
  return (
    <Link to={`/travel/${trip.id}`} className="card trip-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className="trip-card__icon">
          <Icon name="plane" size={20} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="row__title" style={{ display: 'block' }}>
            {trip.name}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            {fmtRange(trip)}
            {trip.destination ? ` · ${trip.destination}` : ''}
          </span>
        </span>
        <span className="trip-pill" style={{ color: s.tone, borderColor: `${s.tone}55` }}>
          {s.label}
        </span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14 }}>
        <span className="muted small">{t('Kos bersih')}</span>
        <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
          {net == null ? '…' : money(net)}
          {trip.budget ? <span className="muted small"> / {money(trip.budget)}</span> : null}
        </strong>
      </div>
      {trip.budget && net != null ? (
        <div style={{ marginTop: 8 }}>
          <BudgetBar used={net} budget={trip.budget} />
        </div>
      ) : null}
    </Link>
  )
}

// ───────────────────────── Detail ─────────────────────────

export function TripPage() {
  return (
    <LedgerGate>
      <TripInner />
    </LedgerGate>
  )
}

function TripInner() {
  const { id = '' } = useParams()
  const { trips, transactions, loadTripTransactions } = useLedger()
  const open = useEntry()
  const trip = trips.find((x) => x.id === id)
  const [txs, setTxs] = useState<Transaction[] | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let alive = true
    if (id) void loadTripTransactions(id).then((r) => alive && setTxs(r)).catch(() => alive && setTxs([]))
    return () => {
      alive = false
    }
  }, [id, transactions, loadTripTransactions])

  const sum = useMemo(() => (trip && txs ? tripTotals(txs, trip) : null), [txs, trip])
  const slices = useMemo(() => {
    const map = new Map<string, number>()
    for (const x of txs ?? []) {
      if (x.type !== 'expense' || x.exclude_from_reports) continue
      const key = x.subcategory_id ?? x.category_id
      map.set(key, (map.get(key) ?? 0) + x.amount)
    }
    return [...map.entries()]
      .map(([cid, amount]) => ({ id: cid, label: catLabel(cid, cid), amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount)
  }, [txs])
  const feed = useMemo<FeedItem[]>(() => (txs ?? []).map((tx) => ({ kind: 'tx' as const, at: tx.occurred_at, tx })), [txs])

  if (!trip) {
    return (
      <div className="stack">
        <Top title={t('Travel')} back />
        <div className="card empty">{trips.length ? t('Trip tak dijumpai.') : '…'}</div>
      </div>
    )
  }

  const s = status(trip)
  const nDays = days(trip.start_date, trip.end_date) + 1
  const [whole, cents] = Math.abs(sum?.net ?? 0).toFixed(2).split('.')

  return (
    <div className="stack">
      <Top
        title={trip.name}
        back
        action={
          <button type="button" className="round-btn" aria-label={t('Edit trip')} onClick={() => setEditing(true)}>
            <Icon name="sliders" size={18} />
          </button>
        }
      />
      <ErrorBanner />

      <div className="hero">
        <div className="hero__label">
          {fmtRange(trip)} · {t('{n} hari', { n: nDays })}
          {trip.destination ? ` · ${trip.destination}` : ''}
        </div>
        <div className="hero__value">
          <small>RM</small>
          {Number(whole).toLocaleString('en-MY')}
          <span className="cents">.{cents}</span>
        </div>
        <div className="hero__sub">
          <span className="trip-pill" style={{ color: s.tone, borderColor: `${s.tone}55` }}>
            {s.label}
          </span>
          <span className="muted">{t('Kos bersih trip')}</span>
        </div>
      </div>

      {trip.budget ? (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="muted">{t('Bajet')}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>
              {money(sum?.net ?? 0)} / {money(trip.budget)}
            </span>
          </div>
          <BudgetBar used={sum?.net ?? 0} budget={trip.budget} />
          <p className="small muted" style={{ marginTop: 10 }}>
            {(sum?.net ?? 0) > trip.budget
              ? t('Lebih bajet {amount}', { amount: money(round2((sum?.net ?? 0) - trip.budget)) })
              : t('Baki bajet {amount}', { amount: money(round2(trip.budget - (sum?.net ?? 0))) })}
          </p>
        </div>
      ) : null}

      <div className="quick">
        <button type="button" onClick={() => open({ mode: 'new', kind: 'expense', tripId: trip.id, category: 'food' })}>
          <span style={{ color: 'var(--red)' }}>↑</span> {t('Belanja')}
        </button>
        <label className="quick__btn">
          <Icon name="camera" size={16} /> {t('Scan resit')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) open({ mode: 'new', kind: 'expense', tripId: trip.id, scanFile: file })
            }}
          />
        </label>
        <button type="button" onClick={() => open({ mode: 'new', kind: 'income', tripId: trip.id, category: 'other' })}>
          <span style={{ color: 'var(--green)' }}>↓</span> {t('Bayar balik')}
        </button>
      </div>

      {sum ? (
        <div className="card">
          <div className="trip-stats">
            <div>
              <span>{t('Belanja')}</span>
              <b>{money(sum.spent)}</b>
            </div>
            <div>
              <span>{t('Dibayar balik')}</span>
              <b style={{ color: 'var(--green)' }}>{money(sum.back)}</b>
            </div>
            <div>
              <span>{t('Sebelum trip')}</span>
              <b>{money(sum.before)}</b>
            </div>
            <div>
              <span>{t('Semasa trip')}</span>
              <b>{money(sum.during)}</b>
            </div>
            <div>
              <span>{t('Purata sehari')}</span>
              <b>{money(round2(sum.during / nDays))}</b>
            </div>
            {trip.currency !== 'MYR' ? (
              <div>
                <span>{t('Dalam {cur}', { cur: trip.currency })}</span>
                <b>
                  {sum.foreign.toLocaleString('en-MY', { maximumFractionDigits: 2 })} {trip.currency}
                </b>
              </div>
            ) : null}
          </div>
          {trip.currency !== 'MYR' ? (
            <p className="small faint" style={{ marginTop: 10 }}>
              {trip.rate ? t('Kadar: 1 {cur} = RM{rate}', { cur: trip.currency, rate: trip.rate }) : t('Kadar tukaran belum diset. Tekan butang edit di atas.')}
            </p>
          ) : null}
        </div>
      ) : null}

      {slices.length ? (
        <div className="card">
          <p className="muted" style={{ fontWeight: 600, marginBottom: 14 }}>
            {t('Ke mana duit pergi')}
          </p>
          <SpendDonut slices={slices} total={sum?.spent ?? 0} />
        </div>
      ) : null}

      <span className="section-title">{t('Rekod trip')}</span>
      {txs ? <FeedList items={feed} emptyText={t('Belum ada rekod untuk trip ni.')} /> : <div className="card empty">…</div>}

      {editing ? <TripForm trip={trip} onClose={() => setEditing(false)} /> : null}
    </div>
  )
}

// ───────────────────────── Form ─────────────────────────

function TripForm({ trip, onClose }: { trip: Trip | null; onClose: () => void }) {
  const { saveTrip, deleteTrip } = useLedger()
  const nav = useNavigate()
  const today = nowParts().date
  const [f, setF] = useState({
    name: trip?.name ?? '',
    destination: trip?.destination ?? '',
    start_date: trip?.start_date ?? today,
    end_date: trip?.end_date ?? today,
    currency: trip?.currency ?? 'MYR',
    rate: trip?.rate != null ? String(trip.rate) : '',
    budget: trip?.budget != null ? String(trip.budget) : '',
    note: trip?.note ?? '',
    archived: trip?.archived ?? false,
  })
  const [busy, setBusy] = useState(false)
  const [rateMsg, setRateMsg] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  async function fetchRate() {
    setRateMsg('…')
    try {
      const res = await fetch(`https://open.er-api.com/v6/latest/${f.currency}`)
      const data = (await res.json()) as { rates?: Record<string, number> }
      const myr = data.rates?.MYR
      if (!myr) throw new Error('no rate')
      set('rate', String(Math.round(myr * 1e6) / 1e6))
      setRateMsg(t('Kadar terkini dimasukkan'))
    } catch {
      setRateMsg(t('Tak dapat ambil kadar. Isi sendiri.'))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim() || f.end_date < f.start_date) return
    setBusy(true)
    try {
      await saveTrip({
        id: trip?.id,
        name: f.name.trim(),
        destination: f.destination.trim(),
        start_date: f.start_date,
        end_date: f.end_date,
        currency: f.currency,
        rate: f.currency === 'MYR' || !f.rate ? null : Number(f.rate),
        budget: f.budget ? Number(f.budget) : null,
        note: f.note.trim(),
        archived: f.archived,
      })
      onClose()
    } catch {
      /* error banner */
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!trip || !window.confirm(t('Padam trip ni? Rekod belanja kekal, cuma tak dikaitkan dengan trip lagi.'))) return
    await deleteTrip(trip.id)
    onClose()
    nav('/travel', { replace: true })
  }

  return (
    <Sheet title={trip ? t('Edit trip') : t('Trip baru')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t('Nama trip')}
          <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={t('Contoh: Yunnan')} required />
        </label>
        <label className="field">
          {t('Destinasi (pilihan)')}
          <input value={f.destination} onChange={(e) => set('destination', e.target.value)} placeholder={t('Contoh: Kunming, China')} />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Mula')}
            <input type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} required />
          </label>
          <label className="field">
            {t('Tamat')}
            <input type="date" value={f.end_date} min={f.start_date} onChange={(e) => set('end_date', e.target.value)} required />
          </label>
        </div>
        <div className="grid2">
          <label className="field">
            {t('Mata wang')}
            <select value={f.currency} onChange={(e) => setF((p) => ({ ...p, currency: e.target.value, rate: '' }))}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Bajet RM (pilihan)')}
            <input inputMode="decimal" type="number" step="0.01" min="0" value={f.budget} onChange={(e) => set('budget', e.target.value)} placeholder="0.00" />
          </label>
        </div>
        {f.currency !== 'MYR' ? (
          <label className="field">
            {t('1 {cur} = RM', { cur: f.currency })}
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                inputMode="decimal"
                type="number"
                step="0.000001"
                min="0"
                value={f.rate}
                onChange={(e) => set('rate', e.target.value)}
                placeholder="0.62"
                style={{ flex: 1 }}
              />
              <button type="button" className="btn" onClick={() => void fetchRate()}>
                {t('Kadar terkini')}
              </button>
            </div>
            {rateMsg ? <span className="small faint">{rateMsg}</span> : null}
          </label>
        ) : null}
        <label className="field">
          {t('Nota (pilihan)')}
          <input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder={t('Contoh: kongsi kos dengan kawan')} />
        </label>
        {trip ? (
          <label className="check">
            <input type="checkbox" checked={f.archived} onChange={(e) => set('archived', e.target.checked)} />
            {t('Arkibkan trip')}
          </label>
        ) : null}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {trip ? (
          <button type="button" className="btn btn--danger btn--block" onClick={() => void remove()}>
            {t('Padam trip')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}
