import { useState, type CSSProperties, type FormEvent } from 'react'
import { autoLogo, BankPicker, LogoTile } from '../BankPicker'
import { Badge } from '../icons'
import { accountMeta } from '../meta'
import type { Account, AccountType } from '../types'
import { ErrorBanner, LedgerGate, money, Sheet, Top } from '../ui'
import { useLedger } from '../useLedger'
import { t } from '../i18n'
import { ReconcileSheet } from '../Reconcile'
import { WalletCard } from '../WalletCard'

const TYPE_LABEL: Record<AccountType, string> = {
  bank: 'Bank',
  ewallet: 'E-wallet',
  cash: t('Tunai'),
  credit: t('Kad kredit'),
  investment: t('Simpanan'),
}

export function AccountsPage() {
  return (
    <LedgerGate>
      <AccountsInner />
    </LedgerGate>
  )
}

function AccountsInner() {
  const { accounts, balances } = useLedger()
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const [fixing, setFixing] = useState<string | null>(null)
  const bal = (id: string) => balances.find((b) => b.id === id)?.balance ?? 0
  const live = accounts.filter((a) => !a.archived)
  const archived = accounts.filter((a) => a.archived)
  const available = live.filter((a) => a.in_total !== false).reduce((s, a) => s + bal(a.id), 0)
  const worth = live.reduce((s, a) => s + bal(a.id), 0)
  // Each card deals out of one stack into its place in the list, the bottom card first.
  const STEP = 142 // card height + gap, keep in sync with .wlist in index.css

  return (
    <div className="stack">
      <Top
        title={t('Akaun')}
        back
        action={
          <button type="button" className="pill-add" onClick={() => setEditing('new')}>
            {t('+ Tambah')}
          </button>
        }
      />
      <p className="faint small" style={{ marginTop: -8 }}>
        {t('{a} boleh guna · {w} nilai bersih', { a: money(available), w: money(worth) })}
      </p>
      <ErrorBanner />
      <div className="wlist">
        {live.map((a, i) => (
          <WalletCard
            key={a.id}
            account={{ ...a, balance: bal(a.id) }}
            className="wlist__card"
            onClick={() => setEditing(a)}
            style={
              {
                '--from': `${-i * STEP}px`,
                '--i': i,
                '--delay': `${(live.length - 1 - i) * 95}ms`,
                zIndex: i + 1,
              } as CSSProperties
            }
            foot={a.notify_apps.length ? <span className="wcard__chip">auto</span> : null}
          />
        ))}
      </div>
      {archived.length ? (
        <div className="card card--flush">
          <div className="list">
            {archived.map((a) => (
              <button key={a.id} type="button" className="row" onClick={() => setEditing(a)} style={{ opacity: 0.55 }}>
                {a.logo_url || autoLogo(a.name) ? (
                  <LogoTile src={a.logo_url || autoLogo(a.name)} name={a.name} color={accountMeta(a.type).tone} size={38} />
                ) : (
                  <Badge name={accountMeta(a.type).icon} tone={accountMeta(a.type).tone} />
                )}
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {a.name} {t('(arkib)')}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {TYPE_LABEL[a.type]}
                  </span>
                </span>
                <span className={`row__right${bal(a.id) < 0 ? ' neg' : ''}`}>{money(bal(a.id))}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {editing ? <AccountSheet account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onReconcile={(id) => { setEditing(null); setFixing(id) }} /> : null}
      {fixing ? <ReconcileSheet accountId={fixing} onClose={() => setFixing(null)} /> : null}
    </div>
  )
}

function AccountSheet({ account, onClose, onReconcile }: { account: Account | null; onClose: () => void; onReconcile: (id: string) => void }) {
  const { saveAccount, accounts } = useLedger()
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'bank')
  const [opening, setOpening] = useState(String(account?.opening_balance ?? 0))
  const [apps, setApps] = useState((account?.notify_apps ?? []).join(', '))
  const [archived, setArchived] = useState(account?.archived ?? false)
  const [inTotal, setInTotal] = useState(account?.in_total ?? true)
  const [silent, setSilent] = useState(account?.no_incoming_alerts ?? false)
  const [note, setNote] = useState(account?.note ?? '')
  const [logo, setLogo] = useState(account?.logo_url ?? '')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await saveAccount({
        id: account?.id,
        name: name.trim(),
        type,
        opening_balance: Number(opening) || 0,
        notify_apps: apps.split(',').map((s) => s.trim()).filter(Boolean),
        sort: account?.sort ?? accounts.length + 1,
        archived,
        in_total: inTotal,
        no_incoming_alerts: silent,
        note: note.trim(),
        logo_url: logo.trim() || null,
      })
      onClose()
    } catch {
      /* banner */
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={account ? account.name : t('Akaun baru')} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {account ? (
          <button type="button" className="btn btn--block" onClick={() => onReconcile(account.id)}>
            {t('Baki tak sama dengan bank? Betulkan baki')}
          </button>
        ) : null}
        <label className="field">
          {t('Nama')}
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <div className="seg">
          {(Object.keys(TYPE_LABEL) as AccountType[]).map((k) => (
            <button key={k} type="button" className={type === k ? 'on' : ''} onClick={() => setType(k)}>
              {TYPE_LABEL[k]}
            </button>
          ))}
        </div>
        <label className="field">
          {t('Baki permulaan (RM)')}
          <input type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} />
        </label>
        <p className="faint small">{t('Baki sebelum transaksi pertama. Kalau baki tak sama dengan bank, laraskan angka ni.')}</p>
        <label className="field">
          {t('Nama app notification (pisah dengan koma)')}
          <input value={apps} onChange={(e) => setApps(e.target.value)} placeholder="TNG eWallet" />
        </label>
        <p className="faint small">{t('Notification dari app ni direkod terus ke akaun ni. Mesti sama dengan nilai "app" dalam Shortcut.')}</p>
        <label className="field">
          {t('Nota (pilihan)')}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Contoh: pecahan akaun KWSP')} />
        </label>
        <div className="field">
          {t('Bank atau e-wallet')}
          <BankPicker value={logo} onChange={setLogo} />
        </div>
        <label className="check">
          <input type="checkbox" checked={inTotal} onChange={(e) => setInTotal(e.target.checked)} />
          {t('Kira dalam "Jumlah baki" dan laporan bulanan')}
        </label>
        <label className="check">
          <input type="checkbox" checked={silent} onChange={(e) => setSilent(e.target.checked)} />
          {t('App bank ni tak bagi notification duit masuk (contoh MAE)')}
        </label>
        {silent ? <p className="small faint" style={{ marginTop: -6 }}>{t('Transfer keluar ke nama kau sendiri yang takde pasangan akan dianggap masuk ke akaun ni.')}</p> : null}
        {account ? (
          <label className="check">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            {t('Arkibkan (sorok dari Home)')}
          </label>
        ) : null}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
      </form>
    </Sheet>
  )
}
