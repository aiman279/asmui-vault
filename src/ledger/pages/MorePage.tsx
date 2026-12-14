import { Link } from 'react-router-dom'
import { getSession, signOut } from '../../lib/sb'
import { LedgerGate, Top } from '../ui'
import { useLedger } from '../useLedger'

export function MorePage() {
  return (
    <LedgerGate>
      <MoreInner />
    </LedgerGate>
  )
}

function MoreInner() {
  const { reviewCount, accounts, rules } = useLedger()
  const items = [
    { to: '/akaun', icon: '🏦', title: 'Akaun', meta: `${accounts.filter((a) => !a.archived).length} akaun · baki & notification app` },
    { to: '/semak', icon: '🔔', title: 'Semak notification', meta: 'Yang tak pasti & log terkini', badge: reviewCount },
    { to: '/peraturan', icon: '⚙️', title: 'Peraturan auto', meta: `${rules.length} peraturan kategori` },
    { to: '/setup', icon: '📲', title: 'Setup Shortcut', meta: 'Sambung notification bank & Apple Pay' },
  ]

  return (
    <div className="stack">
      <Top title="Lagi" />
      <div className="card card--flush">
        <div className="list">
          {items.map((i) => (
            <Link key={i.to} to={i.to} className="row">
              <span className="icon">{i.icon}</span>
              <span className="row__main">
                <span className="row__title" style={{ display: 'block' }}>
                  {i.title}
                  {i.badge ? <span className="badge badge--inline">{i.badge}</span> : null}
                </span>
                <span className="row__meta" style={{ display: 'block' }}>
                  {i.meta}
                </span>
              </span>
              <span className="row__chev">›</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="card">
        <p className="small muted">Log masuk sebagai</p>
        <p style={{ marginTop: 4 }}>{getSession()?.user.email ?? '—'}</p>
        <button type="button" className="btn btn--block" style={{ marginTop: 12 }} onClick={() => signOut()}>
          Log keluar
        </button>
      </div>

      <p className="faint small" style={{ textAlign: 'center' }}>
        Sidecash v2.0
      </p>
    </div>
  )
}
