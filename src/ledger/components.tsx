import './ledger.css'
import { useState, type FormEvent, type ReactNode } from 'react'
import { signIn, signUp, signOut } from '../lib/sb'
import { formatMoney } from '../utils/format'
import { monthLabel, shiftMonth } from './time'
import { useLedger } from './useLedger'

export function money(n: number): string {
  return formatMoney(n)
}

export function MonthNav() {
  const { month, setMonth } = useLedger()
  return (
    <div className="week-nav ledger-month">
      <button type="button" className="week-nav__btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Bulan sebelum">
        ‹
      </button>
      <strong>{monthLabel(month)}</strong>
      <button type="button" className="week-nav__btn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Bulan seterusnya">
        ›
      </button>
    </div>
  )
}

export function ErrorBanner() {
  const { error } = useLedger()
  if (!error) return null
  return <p className="panel ledger-error">⚠️ {error}</p>
}

/** Shows login / setup screens until the ledger is usable. */
export function LedgerGate({ children }: { children: ReactNode }) {
  const { configured, session } = useLedger()
  if (!configured) {
    return (
      <div className="stack">
        <section className="panel">
          <h2>Sambung Supabase dulu</h2>
          <p className="muted">
            Tetapkan <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_ANON_KEY</code> dalam Vercel (atau
            <code> .env.local</code>), kemudian deploy semula. Langkah penuh ada dalam <code>SETUP.md</code>.
          </p>
        </section>
      </div>
    )
  }
  if (!session) return <LoginPanel />
  return <>{children}</>
}

function LoginPanel() {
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
      else {
        const r = await signUp(email.trim(), password)
        if (r === 'confirm-email') setMsg('Semak email untuk sahkan akaun, kemudian log masuk.')
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <section className="page-header">
        <div>
          <h1>Log masuk</h1>
          <p className="muted">Data akaun & transaksi disimpan dalam Supabase kau sendiri.</p>
        </div>
      </section>
      <form className="panel form" onSubmit={submit}>
        <div className="segmented">
          <button type="button" className={`segmented__btn${mode === 'in' ? ' is-active' : ''}`} onClick={() => setMode('in')}>
            Log masuk
          </button>
          <button type="button" className={`segmented__btn${mode === 'up' ? ' is-active' : ''}`} onClick={() => setMode('up')}>
            Daftar
          </button>
        </div>
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Kata laluan
          <input
            type="password"
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {msg ? <p className="form-hint">{msg}</p> : null}
        <div className="form__actions">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? '…' : mode === 'in' ? 'Log masuk' : 'Daftar'}
          </button>
        </div>
      </form>
    </div>
  )
}

export function SignOutButton() {
  return (
    <button type="button" className="btn btn--ghost" onClick={() => signOut()}>
      Log keluar
    </button>
  )
}
