import { useMemo, useState } from 'react'
import { accessToken, rest } from '../../lib/sb'
import { catLabel, lang, t } from '../i18n'
import { Icon } from '../icons'
import { shrink } from '../scan'
import { round2 } from '../stats'
import type { Transaction, Transfer } from '../types'
import { ErrorBanner, LedgerGate, money, Top } from '../ui'
import { useLedger } from '../useLedger'

interface Line {
  date: string
  time: string | null
  description: string
  amount: number
  direction: 'income' | 'expense'
  category: string
}
interface Row extends Line {
  key: number
  existing: boolean
  pick: boolean
  category_id: string
  subcategory_id: string | null
}

const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })
const localDate = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10)
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`)

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(new Error(t('Fail tak boleh dibaca')))
    r.readAsDataURL(file)
  })
}

export function ImportPage() {
  return (
    <LedgerGate>
      <ImportInner />
    </LedgerGate>
  )
}

function ImportInner() {
  const { accounts, categories, refresh } = useLedger()
  const active = accounts.filter((a) => !a.archived)
  const [account, setAccount] = useState(active[0]?.id ?? '')
  const [stage, setStage] = useState<'pick' | 'reading' | 'review' | 'saving' | 'done'>('pick')
  const [msg, setMsg] = useState<string | null>(null)
  const [meta, setMeta] = useState<{ bank?: string | null; period?: string | null; closing_balance?: number | null }>({})
  const [rows, setRows] = useState<Row[]>([])
  const [saved, setSaved] = useState(0)

  /** Map the AI's category (which may be a subcategory like "fuel") onto this user's categories. */
  function mapCategory(id: string, direction: Line['direction']): { category_id: string; subcategory_id: string | null } {
    const c = categories.find((x) => x.id === id)
    if (c?.parent_id) return { category_id: c.parent_id, subcategory_id: c.id }
    if (c) return { category_id: c.id, subcategory_id: null }
    return { category_id: direction === 'income' ? 'other' : 'other', subcategory_id: null }
  }

  async function read(file: File) {
    if (!account) return
    setMsg(null)
    setStage('reading')
    try {
      let payload: Record<string, string>
      if (/\.(csv|txt)$/i.test(file.name) || file.type.startsWith('text/')) payload = { text: await file.text() }
      else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > 4_000_000) throw new Error(t('PDF terlalu besar (maks 4MB). Cuba export sebulan sahaja.'))
        payload = { data: await readFile(file), media_type: 'application/pdf' }
      } else payload = { data: await shrink(file, 2200, 0.85), media_type: 'image/jpeg' }

      const res = await fetch('/api/statement', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => ({}))) as { result?: { bank?: string; period?: string; closing_balance?: number; transactions: Line[] }; error?: string }
      if (!res.ok || !data.result) throw new Error(data.error ?? `Ralat ${res.status}`)
      const lines = data.result.transactions.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number(x.amount) > 0)
      if (!lines.length) throw new Error(t('Tiada transaksi dijumpai dalam fail ni.'))

      // What this account already has around those dates (entries and transfers), to spot duplicates.
      const dates = lines.map((x) => x.date).sort()
      const from = new Date(dayMs(dates[0]) - 2 * 864e5 - 8 * 3600_000).toISOString()
      const to = new Date(dayMs(dates[dates.length - 1]) + 2 * 864e5).toISOString()
      const range = `occurred_at=gte.${encodeURIComponent(from)}&occurred_at=lt.${encodeURIComponent(to)}`
      const [tx, tr] = await Promise.all([
        rest<Transaction[]>(`transactions?select=id,type,amount,occurred_at&account_id=eq.${account}&${range}`),
        rest<Transfer[]>(`transfers?select=id,amount,occurred_at,from_account_id,to_account_id&or=(from_account_id.eq.${account},to_account_id.eq.${account})&${range}`),
      ])
      const pool = [
        ...tx.map((x) => ({ dir: x.type, amount: Number(x.amount), date: localDate(x.occurred_at), used: false })),
        ...tr.map((x) => ({ dir: x.from_account_id === account ? 'expense' : 'income', amount: Number(x.amount), date: localDate(x.occurred_at), used: false })),
      ]
      const out: Row[] = lines.map((l, i) => {
        // Same direction, same amount, within a day either side; each existing record matches once.
        const hit = pool.find((p) => !p.used && p.dir === l.direction && Math.abs(p.amount - Number(l.amount)) < 0.005 && Math.abs(dayMs(p.date) - dayMs(l.date)) <= 864e5)
        if (hit) hit.used = true
        return { ...l, amount: round2(Number(l.amount)), key: i, existing: Boolean(hit), pick: !hit, ...mapCategory(l.category, l.direction) }
      })
      setMeta({ bank: data.result.bank, period: data.result.period, closing_balance: data.result.closing_balance })
      setRows(out)
      setStage('review')
    } catch (e) {
      setMsg((e as Error).message)
      setStage('pick')
    }
  }

  const picked = rows.filter((r) => r.pick)
  const newCount = rows.filter((r) => !r.existing).length

  async function importPicked() {
    setStage('saving')
    try {
      for (let i = 0; i < picked.length; i += 100) {
        await rest('transactions', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(
            picked.slice(i, i + 100).map((r) => ({
              type: r.direction,
              amount: r.amount,
              account_id: account,
              category_id: r.category_id,
              subcategory_id: r.subcategory_id,
              note: r.description.slice(0, 200),
              occurred_at: new Date(`${r.date}T${r.time && /^\d{2}:\d{2}$/.test(r.time) ? r.time : '12:00'}:00+08:00`).toISOString(),
              source: 'import',
            })),
          ),
        })
      }
      setSaved(picked.length)
      await refresh()
      setStage('done')
    } catch (e) {
      setMsg((e as Error).message)
      setStage('review')
    }
  }

  const mains = useMemo(() => categories.filter((c) => !c.parent_id), [categories])
  const accName = active.find((a) => a.id === account)?.name ?? ''

  return (
    <div className="stack">
      <Top title={t('Import penyata')} back />
      <ErrorBanner />

      {stage === 'pick' || stage === 'reading' ? (
        <div className="card stack">
          <p className="small muted">{t('Upload penyata bank atau e-wallet (PDF, gambar atau CSV). AI baca semua transaksi, dan kau pilih mana yang nak dimasukkan. Yang dah ada dalam Sidecash ditanda supaya tak jadi double.')}</p>
          <label className="field">
            {t('Penyata untuk akaun')}
            <select value={account} onChange={(e) => setAccount(e.target.value)} disabled={stage === 'reading'}>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`scan-btn${stage === 'reading' ? ' busy' : ''}`}>
            <Icon name="file" size={18} />
            {stage === 'reading' ? t('AI tengah baca penyata… (boleh ambil 30 saat)') : t('Pilih fail penyata')}
            <input
              type="file"
              accept="application/pdf,image/*,.csv,text/csv,text/plain"
              hidden
              disabled={stage === 'reading'}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void read(f)
              }}
            />
          </label>
          {msg ? <p className="small" style={{ color: 'var(--red)' }}>{msg}</p> : null}
        </div>
      ) : null}

      {stage === 'review' || stage === 'saving' ? (
        <>
          <div className="card">
            <p style={{ fontWeight: 600 }}>
              {meta.bank ?? accName}
              {meta.period ? <span className="muted small"> · {meta.period}</span> : null}
            </p>
            <p className="small muted" style={{ marginTop: 4 }}>
              {t('{n} transaksi · {m} baru · {e} dah ada', { n: rows.length, m: newCount, e: rows.length - newCount })}
              {meta.closing_balance != null ? ` · ${t('baki akhir {a}', { a: money(meta.closing_balance) })}` : ''}
            </p>
            <div className="chips" style={{ marginTop: 10 }}>
              <button type="button" className="chip" onClick={() => setRows((r) => r.map((x) => ({ ...x, pick: !x.existing })))}>
                {t('Pilih yang baru')}
              </button>
              <button type="button" className="chip" onClick={() => setRows((r) => r.map((x) => ({ ...x, pick: false })))}>
                {t('Kosongkan')}
              </button>
            </div>
          </div>

          <div className="card card--flush">
            {rows.map((r) => (
              <div key={r.key} className={`row imp-row${r.existing ? ' imp-row--old' : ''}`}>
                <button type="button" className={`pick${r.pick ? ' on' : ''}`} style={{ marginLeft: 0, marginRight: 4 }} onClick={() => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, pick: !x.pick } : x)))}>
                  {r.pick ? <Icon name="check" size={14} /> : null}
                </button>
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {r.description}
                  </span>
                  <span className="row__meta" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {fmtDay(r.date)}
                    {r.time ? ` ${r.time}` : ''}
                    {r.existing ? <span className="imp-tag">{t('dah ada')}</span> : null}
                    <select
                      className="imp-cat"
                      value={r.category_id}
                      onChange={(e) => setRows((all) => all.map((x) => (x.key === r.key ? { ...x, category_id: e.target.value, subcategory_id: null } : x)))}
                    >
                      {mains
                        .filter((c) => c.kind === 'both' || c.kind === r.direction)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {catLabel(c.id, c.name)}
                          </option>
                        ))}
                    </select>
                  </span>
                </span>
                <span className={`row__right ${r.direction === 'income' ? 'in' : 'out'}`}>
                  {r.direction === 'income' ? '+' : '−'}
                  {money(r.amount)}
                </span>
              </div>
            ))}
          </div>

          {msg ? <p className="small" style={{ color: 'var(--red)' }}>{msg}</p> : null}
          <p className="small faint">{t('Transfer ke akaun sendiri (contoh ke TNG) masuk sebagai belanja. Lepas import, buka rekod tu dan tekan "Jadikan transfer".')}</p>
          <div className="fs-foot" style={{ background: 'var(--bg)' }}>
            <button type="button" className="btn btn--primary btn--block" disabled={!picked.length || stage === 'saving'} onClick={() => void importPicked()}>
              {stage === 'saving' ? '…' : t('Import {n} transaksi ke {acc}', { n: picked.length, acc: accName })}
            </button>
          </div>
        </>
      ) : null}

      {stage === 'done' ? (
        <div className="card stack" style={{ alignItems: 'center', textAlign: 'center' }}>
          <Icon name="check" size={28} />
          <p>{t('{n} transaksi dimasukkan ke {acc}.', { n: saved, acc: accName })}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setRows([])
              setStage('pick')
            }}
          >
            {t('Import penyata lain')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
