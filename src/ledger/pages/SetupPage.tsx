import { lang, t } from '../i18n'
import { LedgerGate, Top } from '../ui'
import { useLedger } from '../useLedger'

export function SetupPage() {
  return (
    <LedgerGate>
      <SetupInner />
    </LedgerGate>
  )
}

const EN = lang === 'en'

function SetupInner() {
  const { accounts } = useLedger()
  const url = `${window.location.origin}/api/ingest`
  const apps = accounts.flatMap((a) => a.notify_apps.slice(0, 1).map((n) => ({ app: n, account: a.name })))

  return (
    <div className="stack">
      <Top title={t('Setup Shortcut')} back />

      <div className="card stack">
        <p className="small muted">{t('URL endpoint')}</p>
        <code style={{ fontSize: '0.9rem' }}>{url}</code>
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(url)}>
          {t('Salin URL')}
        </button>
      </div>

      <span className="section-title">{t('Notification bank')}</span>
      <div className="card">
        {EN ? (
          <ol className="steps">
            <li>
              Shortcuts → <b>Automation</b> → <b>+</b> → <b>Notification</b> → pick the bank app.
            </li>
            <li>
              <b>Run Immediately</b>, turn off Notify When Run.
            </li>
            <li>
              Action <b>Get Contents of URL</b> → paste the URL above.
            </li>
            <li>
              Method <b>POST</b>. Header <code>Authorization</code> = <code>Bearer &lt;INGEST_TOKEN&gt;</code>.
            </li>
            <li>
              Body <b>JSON</b>: <code>app</code> (app name), <code>title</code> = Shortcut Input → Title, <code>body</code> = Shortcut
              Input → Body.
            </li>
          </ol>
        ) : (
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
        )}
      </div>

      <span className="section-title">{t('Nilai "app" ikut akaun')}</span>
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
            Automation → <b>Wallet</b> → {EN ? 'pick the card' : 'pilih kad'} → Run Immediately.
          </li>
          <li>{EN ? 'Same Get Contents of URL (URL, POST, header).' : 'Get Contents of URL yang sama (URL, POST, header).'}</li>
          <li>
            JSON: <code>source</code> = <code>wallet</code>, <code>amount</code> = Amount, <code>merchant</code> = Merchant,{' '}
            <code>card</code> = <code>Maybank</code>.
          </li>
        </ol>
      </div>

      <p className="faint small" style={{ padding: '0 4px' }}>
        {t('Lepas setup, tengok hasil di Lagi → Semak notification. Transfer antara akaun sendiri dipadankan secara automatik.')}
      </p>
    </div>
  )
}
