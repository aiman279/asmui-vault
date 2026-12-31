import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { rest } from '../../lib/sb'
import { useEntry } from '../EntrySheet'
import { FeedList } from '../FeedList'
import { catLabel, lang, t } from '../i18n'
import { Badge, Icon } from '../icons'
import { catMeta } from '../meta'
import { shrink, useAiAvailable } from '../scan'
import { round2 } from '../stats'
import { nowParts } from '../time'
import type { FeedItem, Transaction, Trip } from '../types'
import { ErrorBanner, LedgerGate, money, Sheet, Top } from '../ui'
import { useLedger } from '../useLedger'
import { noteLabel } from '../noteLabel'

const CURRENCIES = ['MYR', 'CNY', 'THB', 'IDR', 'SGD', 'JPY', 'KRW', 'VND', 'SAR', 'AED', 'TRY', 'USD', 'EUR', 'GBP', 'AUD']
const DAY = 864e5
const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const localDate = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)

function fmtDate(d: string, withYear = true): string {
  return new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
}
function fmtRange(trip: Trip): string {
  return `${fmtDate(trip.start_date)} – ${fmtDate(trip.end_date)}`
}
function dayName(d: string): string {
  const w = new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { weekday: 'short' })
  return `${w} ${Number(d.slice(8))}`
}

/** Net trip cost: expenses minus money paid back (e.g. a friend's share). */
function tripTotals(txs: Transaction[]) {
  let spent = 0
  let back = 0
  let count = 0
  for (const x of txs) {
    if (x.exclude_from_reports) continue
    count++
    if (x.type === 'income') back += x.amount
    else spent += x.amount
  }
  return { spent: round2(spent), back: round2(back), net: round2(spent - back), count }
}

function coverStyle(trip: Trip): CSSProperties {
  return trip.cover_url
    ? { backgroundImage: `url(${trip.cover_url})` }
    : { backgroundImage: 'linear-gradient(135deg, #1f3b57 0%, #3a2a5c 55%, #5c2a3e 100%)' }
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
  const [editing, setEditing] = useState(false)
  const [sums, setSums] = useState<Record<string, { net: number; count: number }>>({})

  useEffect(() => {
    let alive = true
    void Promise.all(trips.map(async (x) => [x.id, tripTotals(await loadTripTransactions(x.id))] as const))
      .then((rows) => alive && setSums(Object.fromEntries(rows)))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [trips, transactions, loadTripTransactions])

  const today = nowParts().date
  const sorted = [
    ...trips.filter((x) => !x.archived && x.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date)),
    ...trips.filter((x) => x.archived || x.end_date < today),
  ]

  return (
    <div className="stack">
      <Top
        title={t('Trip')}
        back
        action={
          <button type="button" className="round-btn" aria-label={t('Trip baru')} onClick={() => setEditing(true)}>
            <span style={{ fontSize: '1.4rem', lineHeight: 1 }}>+</span>
          </button>
        }
      />
      <ErrorBanner />

      {trips.length === 0 ? (
        <div className="card empty">
          <Icon name="plane" size={28} />
          <p style={{ marginTop: 8 }}>{t('Belum ada trip.')}</p>
          <button type="button" className="btn btn--primary" style={{ marginTop: 12 }} onClick={() => setEditing(true)}>
            {t('+ Trip baru')}
          </button>
        </div>
      ) : null}

      {sorted.map((x) => {
        const s = sums[x.id]
        return (
          <Link key={x.id} to={`/travel/${x.id}`} className="trip-tile">
            <div className="trip-tile__cover" style={coverStyle(x)}>
              {!x.cover_url ? <Icon name="plane" size={36} /> : null}
            </div>
            <div className="trip-tile__body">
              <span className="trip-tile__name">{x.name}</span>
              <span className="trip-tile__meta">
                {fmtRange(x)}
                {s ? ` · ${t('{n} rekod', { n: s.count })}` : ''}
              </span>
              <span className="trip-tile__total">{s ? money(s.net) : '…'}</span>
            </div>
          </Link>
        )
      })}

      {editing ? <TripForm trip={null} onClose={() => setEditing(false)} /> : null}
    </div>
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
  const nav = useNavigate()
  const { trips, transactions, loadTripTransactions, categoryName } = useLedger()
  const open = useEntry()
  const trip = trips.find((x) => x.id === id)
  const [txs, setTxs] = useState<Transaction[] | null>(null)
  const [tab, setTab] = useState<'breakdown' | 'tx'>('breakdown')
  const [sheet, setSheet] = useState<'edit' | 'budget' | 'add' | null>(null)
  const ai = useAiAvailable()

  useEffect(() => {
    let alive = true
    if (id) void loadTripTransactions(id).then((r) => alive && setTxs(r)).catch(() => alive && setTxs([]))
    return () => {
      alive = false
    }
  }, [id, transactions, loadTripTransactions])

  const sum = useMemo(() => tripTotals(txs ?? []), [txs])
  // What each booking cost the owner: a refund (income with refund_of) comes off the booking it refunds, and money
  // friends paid back for their share, filed under a subcategory (e.g. Hotel), comes off that subcategory's bookings
  // in proportion. So the day bars and categories show the owner's own share.
  const mine = useMemo(() => {
    const list = (txs ?? []).filter((x) => !x.exclude_from_reports)
    const refunds = new Map<string, number>()
    const shares = new Map<string, number>()
    for (const x of list) {
      if (x.type !== 'income') continue
      if (x.refund_of) refunds.set(x.refund_of, (refunds.get(x.refund_of) ?? 0) + x.amount)
      else if (x.subcategory_id) shares.set(x.subcategory_id, (shares.get(x.subcategory_id) ?? 0) + x.amount)
    }
    const base = new Map<string, number>()
    const byKey = new Map<string, number>()
    for (const x of list) {
      if (x.type !== 'expense') continue
      const v = Math.max(0, x.amount - (refunds.get(x.id) ?? 0))
      base.set(x.id, v)
      const key = x.subcategory_id ?? x.category_id
      byKey.set(key, (byKey.get(key) ?? 0) + v)
    }
    const out = new Map<string, number>()
    for (const x of list) {
      if (x.type !== 'expense') continue
      const key = x.subcategory_id ?? x.category_id
      const total = byKey.get(key) ?? 0
      const factor = total > 0 ? Math.max(0, 1 - (shares.get(key) ?? 0) / total) : 1
      out.set(x.id, (base.get(x.id) ?? 0) * factor)
    }
    return out
  }, [txs])

  // Day bars: days before the trip that had spending (bookings), then every trip day.
  const dayRows = useMemo(() => {
    if (!trip) return []
    const map = new Map<string, number>()
    for (const x of txs ?? []) {
      const v = mine.get(x.id) ?? 0
      if (v <= 0) continue
      const d = localDate(x.occurred_at)
      map.set(d, (map.get(d) ?? 0) + v)
    }
    const before = [...map.entries()]
      .filter(([d]) => d < trip.start_date)
      .sort((a, b) => b[1] - a[1])
      .map(([d, v]) => ({ d, v: round2(v) }))
    const during = Array.from({ length: days(trip.start_date, trip.end_date) + 1 }, (_, i) => {
      const d = addDays(trip.start_date, i)
      return { d, v: round2(map.get(d) ?? 0) }
    })
    const after = [...map.entries()]
      .filter(([d]) => d > trip.end_date)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([d, v]) => ({ d, v: round2(v) }))
    return [...before, ...during, ...after]
  }, [txs, trip, mine])
  const maxDay = Math.max(1, ...dayRows.map((r) => r.v))

  const cats = useMemo(() => {
    const map = new Map<string, number>()
    for (const x of txs ?? []) {
      const v = mine.get(x.id) ?? 0
      if (v <= 0) continue
      const key = x.subcategory_id ?? x.category_id
      map.set(key, (map.get(key) ?? 0) + v)
    }
    return [...map.entries()].map(([cid, v]) => ({ id: cid, v: round2(v) })).filter((c) => c.v > 0).sort((a, b) => b.v - a.v)
  }, [txs, mine])
  const catTotal = round2(cats.reduce((t2, c) => t2 + c.v, 0))
  // Money paid back that isn't tied to a refund or a subcategory: shown as its own line.
  const shared = round2(Math.max(0, catTotal - sum.net))

  const feed = useMemo<FeedItem[]>(() => (txs ?? []).map((tx) => ({ kind: 'tx' as const, at: tx.occurred_at, tx })), [txs])

  if (!trip) {
    return (
      <div className="stack">
        <Top title={t('Trip')} back />
        <div className="card empty">{trips.length ? t('Trip tak dijumpai.') : '…'}</div>
      </div>
    )
  }

  const nDays = days(trip.start_date, trip.end_date) + 1
  const pct = trip.budget ? Math.min(100, (sum.net / trip.budget) * 100) : 0

  return (
    <div className="stack trip-page">
      <div className="trip-hero" style={coverStyle(trip)}>
        <div className="trip-hero__shade" />
        <button type="button" className="trip-hero__btn" style={{ left: 16 }} onClick={() => nav(-1)} aria-label={t('‹ Kembali')}>
          <Icon name="chevron" size={20} style={{ transform: 'rotate(180deg)' }} />
        </button>
        <button type="button" className="trip-hero__btn" style={{ right: 16 }} onClick={() => setSheet('edit')} aria-label={t('Edit trip')}>
          <Icon name="dots" size={22} />
        </button>
        <div className="trip-hero__text">
          <h1>{trip.name}</h1>
          <p>
            {fmtRange(trip)}
            {trip.destination ? ` · ${trip.destination}` : ''}
          </p>
        </div>
      </div>

      <ErrorBanner />

      <div className="trip-total">
        <strong>{money(sum.net)}</strong>
        <span>
          {t('{n} rekod', { n: sum.count })} · {t('{n} hari', { n: nDays })}
          {sum.back > 0 ? ` · ${t('dibayar balik {amount}', { amount: money(sum.back) })}` : ''}
        </span>
        <button type="button" className="trip-budget" onClick={() => setSheet('budget')}>
          <Icon name="flag" size={16} />
          {trip.budget ? (
            <>
              {money(sum.net)} / {money(trip.budget)}
              <span className="trip-budget__bar">
                <i style={{ width: `${pct}%`, background: sum.net > trip.budget ? 'var(--red)' : pct > 80 ? '#ffb340' : 'var(--green)' }} />
              </span>
            </>
          ) : (
            t('Set bajet')
          )}
        </button>
      </div>

      <div className="seg">
        <button type="button" className={tab === 'breakdown' ? 'on' : ''} onClick={() => setTab('breakdown')}>
          {t('Pecahan')}
        </button>
        <button type="button" className={tab === 'tx' ? 'on' : ''} onClick={() => setTab('tx')}>
          {t('Rekod')}
        </button>
      </div>

      {tab === 'breakdown' ? (
        <>
          <div className="card trip-days">
            {dayRows.map((r) => (
              <div key={r.d} className={`trip-day${r.d < trip.start_date || r.d > trip.end_date ? ' trip-day--out' : ''}`}>
                <span className="trip-day__label" title={fmtDate(r.d)}>
                  {r.d < trip.start_date || r.d > trip.end_date ? fmtDate(r.d, false) : dayName(r.d)}
                </span>
                <span className="trip-day__track">
                  <i style={{ width: `${(r.v / maxDay) * 100}%` }} />
                </span>
                <span className="trip-day__val">{r.v ? money(r.v) : '—'}</span>
              </div>
            ))}
          </div>

          <div className="card">
            {cats.length === 0 ? <p className="muted small">{t('Belum ada belanja untuk trip ni.')}</p> : null}
            {cats.map((c) => {
              const p = catTotal ? (c.v / catTotal) * 100 : 0
              return (
                <div key={c.id} className="trip-cat">
                  <div className="trip-cat__head">
                    <span>{categoryName(c.id) || catLabel(c.id, c.id)}</span>
                    <span>
                      <b>{money(c.v)}</b> <span className="muted small">{p.toFixed(1)}%</span>
                    </span>
                  </div>
                  <span className="trip-cat__track">
                    <i style={{ width: `${p}%`, background: catMeta(c.id).tone }} />
                  </span>
                </div>
              )
            })}
            {shared > 0 ? (
              <>
                <div className="trip-cat__head" style={{ marginTop: 10 }}>
                  <span className="muted">{t('Bahagian kawan dibayar balik')}</span>
                  <span>
                    <b>−{money(shared)}</b>
                  </span>
                </div>
                <div className="trip-cat__head" style={{ marginTop: 6 }}>
                  <span>{t('Kos bersih')}</span>
                  <span>
                    <b>{money(sum.net)}</b>
                  </span>
                </div>
              </>
            ) : null}
            <div className="trip-perday">
              <span className="muted">{t('Purata sehari')}</span>
              <b>{money(round2(sum.net / nDays))}</b>
            </div>
            {trip.currency !== 'MYR' && trip.rate ? (
              <p className="small faint" style={{ marginTop: 8 }}>
                {t('Kadar: 1 {cur} = RM{rate}', { cur: trip.currency, rate: trip.rate })}
              </p>
            ) : null}
          </div>
        </>
      ) : txs ? (
        <FeedList items={feed} emptyText={t('Belum ada rekod untuk trip ni.')} />
      ) : (
        <div className="card empty">…</div>
      )}

      <div className="trip-actions">
        <button type="button" className="btn btn--block trip-add" onClick={() => setSheet('add')}>
          <span style={{ fontSize: '1.3rem', lineHeight: 1 }}>+</span> {t('Tambah rekod')}
        </button>
        <div className={ai ? 'grid2' : ''}>
          <button type="button" className="btn btn--block" onClick={() => open({ mode: 'new', kind: 'expense', tripId: trip.id, category: 'food' })}>
            {t('Belanja baru')}
          </button>
          {ai ? <label className="btn" style={{ textAlign: 'center' }}>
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
          </label> : null}
        </div>
      </div>

      {sheet === 'edit' ? <TripForm trip={trip} onClose={() => setSheet(null)} /> : null}
      {sheet === 'budget' ? <BudgetSheet trip={trip} onClose={() => setSheet(null)} /> : null}
      {sheet === 'add' ? <AddToTripSheet trip={trip} onClose={() => setSheet(null)} /> : null}
    </div>
  )
}

// ───────────────────────── Sheets ─────────────────────────

function BudgetSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const { saveTrip } = useLedger()
  const [value, setValue] = useState(trip.budget != null ? String(trip.budget) : '')
  const [busy, setBusy] = useState(false)
  async function save(budget: number | null) {
    setBusy(true)
    try {
      const { id, ...fields } = trip
      await saveTrip({ ...fields, id, budget })
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={t('Bajet trip')} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void save(value ? Number(value) : null)
        }}
      >
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="0" placeholder="0.00" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </label>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {trip.budget != null ? (
          <button type="button" className="btn btn--block" disabled={busy} onClick={() => void save(null)}>
            {t('Buang bajet')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

/** Pick existing entries (last 120 days, not in any trip) and link them to this trip. */
function AddToTripSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const { linkToTrip, categoryName, accountName } = useLedger()
  const [rows, setRows] = useState<Transaction[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const from = new Date(Math.min(Date.now(), Date.parse(trip.start_date)) - 120 * DAY).toISOString()
    void rest<Transaction[]>(
      `transactions?select=*&trip_id=is.null&occurred_at=gte.${encodeURIComponent(from)}&order=occurred_at.desc&limit=300`,
    )
      .then((r) => setRows(r.map((x) => ({ ...x, amount: Number(x.amount) }))))
      .catch(() => setRows([]))
  }, [trip.start_date])

  const shown = (rows ?? []).filter((x) => {
    if (!q.trim()) return true
    const s = q.trim().toLowerCase()
    return x.note.toLowerCase().includes(s) || categoryName(x.subcategory_id ?? x.category_id).toLowerCase().includes(s)
  })

  function toggle(id: string) {
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  async function save() {
    if (!picked.size) return
    setBusy(true)
    try {
      await linkToTrip([...picked], trip.id)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={t('Tambah ke trip')} onClose={onClose}>
      <div className="stack">
        <label className="field">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Cari catatan atau kategori')} />
        </label>
        <div className="card card--flush" style={{ maxHeight: '50dvh', overflowY: 'auto' }}>
          {rows === null ? <div className="empty">…</div> : null}
          {rows && shown.length === 0 ? <div className="empty">{t('Tiada rekod.')}</div> : null}
          {shown.map((x) => {
            const cat = x.subcategory_id ?? x.category_id
            const on = picked.has(x.id)
            return (
              <button key={x.id} type="button" className="row" onClick={() => toggle(x.id)}>
                <Badge name={catMeta(cat).icon} tone={catMeta(cat).tone} />
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {noteLabel(x.note) || categoryName(cat)}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {fmtDate(localDate(x.occurred_at))} · {accountName(x.account_id)}
                  </span>
                </span>
                <span className={`row__right ${x.type === 'income' ? 'in' : 'out'}`}>
                  {x.type === 'income' ? '+' : '−'}
                  {money(x.amount)}
                </span>
                <span className={`pick${on ? ' on' : ''}`}>{on ? <Icon name="check" size={14} /> : null}</span>
              </button>
            )
          })}
        </div>
        <button type="button" className="btn btn--primary btn--block" disabled={busy || !picked.size} onClick={() => void save()}>
          {picked.size ? t('Tambah {n} rekod', { n: picked.size }) : t('Pilih rekod')}
        </button>
      </div>
    </Sheet>
  )
}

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
    cover_url: trip?.cover_url ?? null,
  })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  async function pickCover(file: File) {
    setMsg('…')
    try {
      set('cover_url', `data:image/jpeg;base64,${await shrink(file, 1200, 0.72)}`)
      setMsg('')
    } catch {
      setMsg(t('Gambar tak boleh dibuka'))
    }
  }

  async function fetchRate() {
    setMsg('…')
    try {
      const res = await fetch(`https://open.er-api.com/v6/latest/${f.currency}`)
      const data = (await res.json()) as { rates?: Record<string, number> }
      const myr = data.rates?.MYR
      if (!myr) throw new Error('no rate')
      set('rate', String(Math.round(myr * 1e6) / 1e6))
      setMsg(t('Kadar terkini dimasukkan'))
    } catch {
      setMsg(t('Tak dapat ambil kadar. Isi sendiri.'))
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
        cover_url: f.cover_url,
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
        <label className="trip-cover-pick" style={f.cover_url ? { backgroundImage: `url(${f.cover_url})` } : undefined}>
          {!f.cover_url ? (
            <span>
              <Icon name="camera" size={20} /> {t('Tambah gambar cover')}
            </span>
          ) : (
            <span className="trip-cover-pick__change">{t('Tukar gambar')}</span>
          )}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void pickCover(file)
            }}
          />
        </label>
        {f.cover_url ? (
          <button type="button" className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => set('cover_url', null)}>
            {t('Buang gambar')}
          </button>
        ) : null}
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
              <input inputMode="decimal" type="number" step="0.000001" min="0" value={f.rate} onChange={(e) => set('rate', e.target.value)} placeholder="0.62" style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={() => void fetchRate()}>
                {t('Kadar terkini')}
              </button>
            </div>
          </label>
        ) : null}
        {msg ? <span className="small faint">{msg}</span> : null}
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
