import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { signIn, signUp } from '../lib/sb'
import { formatMoney } from '../utils/format'
import { monthLabel, shiftMonth } from './time'
import { useLedger } from './useLedger'
import { t } from './i18n'

export const money = formatMoney

/** "RM 1,234.56" split for the big hero number. */
export function BigMoney({ value, hidden }: { value: number; hidden?: boolean }) {
  if (hidden) {
    return (
      <span className="hero__value">
        <small>RM</small>••••
      </span>
    )
  }
  const neg = value < 0
  const [whole, cents] = Math.abs(value)
    .toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split('.')
  return (
    <span className={`hero__value${neg ? ' neg' : ''}`}>
      <small>{neg ? '−RM' : 'RM'}</small>
      {whole}
      <span className="cents">.{cents}</span>
    </span>
  )
}

export function Top({ title, back, action }: { title: string; back?: boolean; action?: ReactNode }) {
  const nav = useNavigate()
  return (
    <div className="stack" style={{ gap: 4 }}>
      {back ? (
        <button type="button" className="back" onClick={() => nav(-1)}>
          {t('‹ Kembali')}
        </button>
      ) : null}
      <div className="top">
        <h1>{title}</h1>
        {action}
      </div>
    </div>
  )
}

export function MonthNav() {
  const { month, setMonth } = useLedger()
  return (
    <div className="month-nav">
      <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t('Bulan sebelum')}>
        ‹
      </button>
      <strong>{monthLabel(month)}</strong>
      <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t('Bulan seterusnya')}>
        ›
      </button>
    </div>
  )
}

export function ErrorBanner() {
  const { error } = useLedger()
  return error ? <p className="banner banner--error">{error}</p> : null
}

/** Shows setup / login screens until the ledger is usable. */
export function LedgerGate({ children }: { children: ReactNode }) {
  const { configured, session } = useLedger()
  if (!configured) {
    return (
      <div className="stack">
        <Top title="Sidecash" />
        <div className="card">
          <p>{t('Sambung Supabase dulu.')}</p>
          <p className="muted small" style={{ marginTop: 8 }}>
            Set <code>VITE_SUPABASE_URL</code> + <code>VITE_SUPABASE_ANON_KEY</code> (Vercel) → deploy.
          </p>
        </div>
      </div>
    )
  }
  return session ? <>{children}</> : <Login />
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'in') await signIn(email.trim(), password)
      else if ((await signUp(email.trim(), password)) === 'confirm-email') {
        setMsg(t('Semak email untuk sahkan akaun, kemudian log masuk.'))
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit} style={{ paddingTop: '12vh' }}>
      <div>
        <h1 style={{ fontSize: '2.2rem', fontWeight: 700, letterSpacing: '-0.03em' }}>Sidecash</h1>
        <p className="muted">{t('Gaji, Bolt & Grab, belanja — semua dalam satu tempat.')}</p>
      </div>
      <div className="seg">
        <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>
          {t('Log masuk')}
        </button>
        <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>
          {t('Daftar')}
        </button>
      </div>
      <label className="field">
        Email
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="field">
        {t('Kata laluan')}
        <input
          type="password"
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      {msg ? <p className="banner banner--warn">{msg}</p> : null}
      <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
        {busy ? '…' : mode === 'in' ? 'Log masuk' : t('Daftar')}
      </button>
    </form>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={title}>
        <div className="sheet__grab" />
        <div className="sheet__head">
          <button type="button" className="link" onClick={onClose}>
            {t('Batal')}
          </button>
          <h2>{title}</h2>
          <span style={{ width: 44 }} />
        </div>
        {children}
      </div>
    </>
  )
}
