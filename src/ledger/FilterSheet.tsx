// Filter & sort for the Transactions page (Belanje style), with saved filters kept on this device.
import { useRef, useState } from 'react'
import { catLabel, t } from './i18n'
import { Icon, type IconName } from './icons'
import type { Category, FeedItem } from './types'
import { useLedger } from './useLedger'

export type SortKey = 'newest' | 'oldest' | 'largest' | 'smallest' | 'az'
export type Kind = 'income' | 'expense' | 'transfer'
export type Other = 'auto' | 'manual' | 'excluded' | 'trip'

export interface TxFilter {
  sort: SortKey
  kinds: Kind[]
  min: string
  max: string
  categories: string[]
  accounts: string[] // '' = needs account
  other: Other[]
  payments?: string[]
}

export const EMPTY_FILTER: TxFilter = { sort: 'newest', kinds: [], min: '', max: '', categories: [], accounts: [], other: [], payments: [] }

const SAVED_KEY = 'sidecash-saved-filters'

export interface SavedFilter {
  name: string
  filter: TxFilter
}

export function loadSaved(): SavedFilter[] {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as SavedFilter[]
  } catch {
    return []
  }
}
function storeSaved(list: SavedFilter[]) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list))
  } catch {
    /* ignore */
  }
}

export function activeCount(f: TxFilter): number {
  return (
    (f.kinds.length ? 1 : 0) +
    (f.min || f.max ? 1 : 0) +
    (f.categories.length ? 1 : 0) +
    (f.accounts.length ? 1 : 0) +
    (f.other.length ? 1 : 0) +
    (f.payments?.length ? 1 : 0) +
    (f.sort !== 'newest' ? 1 : 0)
  )
}

/** Apply a filter (and sort) to the feed. */
export function applyFilter(items: FeedItem[], f: TxFilter, categoryName: (id: string | null) => string): FeedItem[] {
  const min = f.min ? Number(f.min) : null
  const max = f.max ? Number(f.max) : null
  const out = items.filter((item) => {
    const amount = item.kind === 'tx' ? item.tx.amount : item.transfer.amount
    if (min != null && amount < min) return false
    if (max != null && amount > max) return false
    if (item.kind === 'tx') {
      const x = item.tx
      if (f.kinds.length && !f.kinds.includes(x.type)) return false
      if (f.categories.length && !f.categories.includes(x.category_id) && !(x.subcategory_id && f.categories.includes(x.subcategory_id))) return false
      if (f.accounts.length && !f.accounts.includes(x.account_id ?? '')) return false
      if (f.payments?.length && !f.payments.includes(x.payment_method ?? '')) return false
      if (f.other.length) {
        const ok =
          (f.other.includes('auto') && x.source === 'auto') ||
          (f.other.includes('manual') && x.source !== 'auto') ||
          (f.other.includes('excluded') && x.exclude_from_reports) ||
          (f.other.includes('trip') && !!x.trip_id)
        if (!ok) return false
      }
      return true
    }
    const x = item.transfer
    if (f.kinds.length && !f.kinds.includes('transfer')) return false
    if (f.categories.length) return false
    if (f.payments?.length && !f.payments.includes('transfer')) return false
    if (f.accounts.length && !f.accounts.includes(x.from_account_id) && !f.accounts.includes(x.to_account_id)) return false
    if (f.other.length && !(f.other.includes('auto') && x.source === 'auto') && !(f.other.includes('manual') && x.source !== 'auto')) return false
    return true
  })
  const amt = (i: FeedItem) => (i.kind === 'tx' ? i.tx.amount : i.transfer.amount)
  const name = (i: FeedItem) => (i.kind === 'tx' ? i.tx.note || categoryName(i.tx.category_id) : i.transfer.note || 'Transfer').toLowerCase()
  switch (f.sort) {
    case 'oldest':
      return out.sort((a, b) => a.at.localeCompare(b.at))
    case 'largest':
      return out.sort((a, b) => amt(b) - amt(a))
    case 'smallest':
      return out.sort((a, b) => amt(a) - amt(b))
    case 'az':
      return out.sort((a, b) => name(a).localeCompare(name(b)))
    default:
      return out.sort((a, b) => b.at.localeCompare(a.at))
  }
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

function CheckRow({ icon, label, on, onClick }: { icon: IconName; label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="fs-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="row__main">
        <span className="row__title">{label}</span>
      </span>
      <span className={`pick${on ? ' on' : ''}`}>{on ? <Icon name="check" size={14} /> : null}</span>
    </button>
  )
}

export function FilterSheet({
  value,
  onApply,
  onClose,
  countFor,
}: {
  value: TxFilter
  onApply: (f: TxFilter) => void
  onClose: () => void
  countFor: (f: TxFilter) => number
}) {
  const { accounts, categories } = useLedger()
  const [f, setF] = useState<TxFilter>(value)
  const [saved, setSaved] = useState<SavedFilter[]>(loadSaved)
  const [catsOpen, setCatsOpen] = useState(value.categories.length > 0)
  const pressTimer = useRef(0)
  const set = <K extends keyof TxFilter>(k: K, v: TxFilter[K]) => setF((p) => ({ ...p, [k]: v }))

  const mains = categories.filter((c) => !c.parent_id)
  const subsOf = (c: Category) => categories.filter((s) => s.parent_id === c.id)

  function saveCurrent() {
    const name = window.prompt(t('Nama tapisan'))?.trim()
    if (!name) return
    const next = [...saved.filter((s) => s.name !== name), { name, filter: f }]
    setSaved(next)
    storeSaved(next)
  }
  function removeSaved(name: string) {
    if (!window.confirm(t('Padam tapisan "{name}"?', { name }))) return
    const next = saved.filter((s) => s.name !== name)
    setSaved(next)
    storeSaved(next)
  }

  const SORTS: [SortKey, string][] = [
    ['newest', t('Terbaru dulu')],
    ['oldest', t('Terlama dulu')],
    ['largest', t('Amaun terbesar')],
    ['smallest', t('Amaun terkecil')],
    ['az', t('Nama A ke Z')],
  ]

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet fs" role="dialog" aria-label={t('Tapis & susun')}>
        <div className="sheet__head">
          <button type="button" className="link" onClick={onClose} aria-label={t('Tutup')}>
            ✕
          </button>
          <h2>{t('Tapis & susun')}</h2>
          <button type="button" className="link" onClick={() => setF(EMPTY_FILTER)}>
            {t('Reset')}
          </button>
        </div>

        <div className="fs-body">
          <span className="section-title">{t('Tapisan disimpan')}</span>
          <div className="chips">
            {saved.map((s) => (
              <button
                key={s.name}
                type="button"
                className="chip"
                // Long press (iOS has no right-click) deletes the saved filter; a tap applies it.
                onPointerDown={() => {
                  pressTimer.current = window.setTimeout(() => {
                    pressTimer.current = -1
                    removeSaved(s.name)
                  }, 600)
                }}
                onPointerUp={() => window.clearTimeout(pressTimer.current)}
                onPointerLeave={() => window.clearTimeout(pressTimer.current)}
                onClick={() => {
                  if (pressTimer.current === -1) {
                    pressTimer.current = 0
                    return
                  }
                  setF(s.filter)
                }}
                onContextMenu={(e) => e.preventDefault()}
              >
                {s.name}
              </button>
            ))}
            <button type="button" className="chip chip--ghost" onClick={saveCurrent}>
              + {t('Simpan tapisan')}
            </button>
          </div>
          <p className="small faint">{t('Tekan untuk guna. Tekan lama untuk padam.')}</p>

          <span className="section-title">{t('Susun ikut')}</span>
          <div className="chips">
            {SORTS.map(([k, label]) => (
              <button key={k} type="button" className={`chip${f.sort === k ? ' on' : ''}`} onClick={() => set('sort', k)}>
                {label}
              </button>
            ))}
          </div>

          <span className="section-title">{t('Jenis')}</span>
          <div className="card card--flush">
            <CheckRow icon="trend" label={t('Masuk')} on={f.kinds.includes('income')} onClick={() => set('kinds', toggle(f.kinds, 'income'))} />
            <CheckRow icon="bag" label={t('Keluar')} on={f.kinds.includes('expense')} onClick={() => set('kinds', toggle(f.kinds, 'expense'))} />
            <CheckRow icon="transfer" label="Transfer" on={f.kinds.includes('transfer')} onClick={() => set('kinds', toggle(f.kinds, 'transfer'))} />
          </div>

          <span className="section-title">{t('Cara bayar')}</span>
          <div className="card card--flush">
            {(
              [
                ['cash', 'cash', t('Tunai')],
                ['qr', 'zap', 'QR'],
                ['card', 'card', t('Kad')],
                ['transfer', 'transfer', 'Transfer'],
              ] as [string, IconName, string][]
            ).map(([k, icon, label]) => (
              <CheckRow key={k} icon={icon} label={label} on={(f.payments ?? []).includes(k)} onClick={() => set('payments', toggle(f.payments ?? [], k))} />
            ))}
          </div>

          <span className="section-title">{t('Amaun')}</span>
          <div className="grid2">
            <label className="field">
              {t('Min')}
              <input inputMode="decimal" type="number" min="0" step="0.01" placeholder="RM  —" value={f.min} onChange={(e) => set('min', e.target.value)} />
            </label>
            <label className="field">
              {t('Maks')}
              <input inputMode="decimal" type="number" min="0" step="0.01" placeholder="RM  —" value={f.max} onChange={(e) => set('max', e.target.value)} />
            </label>
          </div>

          <button type="button" className="section-title fs-toggle" onClick={() => setCatsOpen(!catsOpen)}>
            {t('Kategori')} {f.categories.length ? `(${f.categories.length})` : ''} <span>{catsOpen ? '⌃' : '⌄'}</span>
          </button>
          {catsOpen ? (
            <div className="card card--flush">
              {mains.map((c) => (
                <div key={c.id}>
                  <CheckRow icon="file" label={catLabel(c.id, c.name)} on={f.categories.includes(c.id)} onClick={() => set('categories', toggle(f.categories, c.id))} />
                  {subsOf(c).map((s) => (
                    <div key={s.id} style={{ paddingLeft: 28 }}>
                      <CheckRow icon="chevron" label={catLabel(s.id, s.name)} on={f.categories.includes(s.id)} onClick={() => set('categories', toggle(f.categories, s.id))} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          <span className="section-title">{t('Akaun')}</span>
          <div className="card card--flush">
            {accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <CheckRow key={a.id} icon="card" label={a.name} on={f.accounts.includes(a.id)} onClick={() => set('accounts', toggle(f.accounts, a.id))} />
              ))}
            <CheckRow icon="alert" label={t('Tiada akaun')} on={f.accounts.includes('')} onClick={() => set('accounts', toggle(f.accounts, ''))} />
          </div>

          <span className="section-title">{t('Lain-lain')}</span>
          <div className="card card--flush">
            <CheckRow icon="zap" label={t('Auto dari notification')} on={f.other.includes('auto')} onClick={() => set('other', toggle(f.other, 'auto'))} />
            <CheckRow icon="file" label={t('Dimasukkan sendiri')} on={f.other.includes('manual')} onClick={() => set('other', toggle(f.other, 'manual'))} />
            <CheckRow icon="eyeOff" label={t('Tak dikira dalam laporan')} on={f.other.includes('excluded')} onClick={() => set('other', toggle(f.other, 'excluded'))} />
            <CheckRow icon="plane" label={t('Dalam trip')} on={f.other.includes('trip')} onClick={() => set('other', toggle(f.other, 'trip'))} />
          </div>
        </div>

        <div className="fs-foot">
          <button
            type="button"
            className="btn btn--primary btn--block"
            onClick={() => {
              onApply(f)
              onClose()
            }}
          >
            {t('Tunjuk {n} rekod', { n: countFor(f) })}
          </button>
        </div>
      </div>
    </>
  )
}
