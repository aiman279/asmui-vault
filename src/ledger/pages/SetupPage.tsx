import { LedgerGate, Top } from '../ui'
import { useLedger } from '../useLedger'

export function SetupPage() {
  return (
    <LedgerGate>
      <SetupInner />
    </LedgerGate>
  )
}

function SetupInner() {
  const { accounts } = useLedger()
  const url = `${window.location.origin}/api/ingest`
  const apps = accounts.flatMap((a) => a.notify_apps.slice(0, 1).map((n) => ({ app: n, account: a.name })))

  return (
    <div className="stack">
      <Top title="Setup Shortcut" back />

      <div className="card stack">
        <p className="small muted">URL endpoint</p>
        <code style={{ fontSize: '0.9rem' }}>{url}</code>
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(url)}>
          Salin URL
        </button>
      </div>

      <span className="section-title">Notification bank</span>
      <div className="card">
        <ol className="steps">
          <li>
            Shortcuts → <b>Automation</b> → <b>+</b> → <b>Notification</b> → pilih app bank.
          </li>
          <li>
            <b>Run Immediately</b>, matikan Notify When Run.
          </li>
          <li>
            Action <b>Get Contents of URL</b> → tampal URL di atas.
          </li>
          <li>
            Method <b>POST</b>. Header <code>Authorization</code> = <code>Bearer &lt;INGEST_TOKEN&gt;</code>.
          </li>
          <li>
            Body <b>JSON</b>: <code>app</code> (nama app), <code>title</code> = Shortcut Input → Title, <code>body</code> = Shortcut
            Input → Body.
          </li>
        </ol>
      </div>

      <span className="section-title">Nilai "app" ikut akaun</span>
      <div className="card card--flush">
        <div className="list">
          {apps.map((a) => (
            <div key={a.app} className="row">
              <span className="row__main">
                <code>{a.app}</code>
              </span>
              <span className="muted small">→ {a.account}</span>
            </div>
          ))}
        </div>
      </div>

      <span className="section-title">Apple Pay</span>
      <div className="card">
        <ol className="steps">
          <li>
            Automation → <b>Wallet</b> → pilih kad → Run Immediately.
          </li>
          <li>Get Contents of URL yang sama (URL, POST, header).</li>
          <li>
            JSON: <code>source</code> = <code>wallet</code>, <code>amount</code> = Amount, <code>merchant</code> = Merchant,{' '}
            <code>card</code> = <code>Maybank</code>.
          </li>
        </ol>
      </div>

      <p className="faint small" style={{ padding: '0 4px' }}>
        Lepas setup, tengok hasil di Lagi → Semak notification. Transfer antara akaun sendiri dipadankan secara automatik.
      </p>
    </div>
  )
}
