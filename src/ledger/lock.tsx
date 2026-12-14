// Face ID / Touch ID app lock using a local passkey (WebAuthn platform authenticator).
// It only gates the UI on this device — like the app lock in banking apps. The Supabase session stays as is.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { getSession } from '../lib/sb'
import { Icon } from './icons'
import { t } from './i18n'

const CRED_KEY = 'sidecash-lock-cred'
const RELOCK_AFTER_MS = 60_000

function b64(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
}

function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}

function randomBytes(n: number): Uint8Array {
  const a = new Uint8Array(n)
  crypto.getRandomValues(a)
  return a
}

function storedCred(): string | null {
  try {
    return localStorage.getItem(CRED_KEY)
  } catch {
    return null
  }
}

export async function lockSupported(): Promise<boolean> {
  try {
    return Boolean(
      window.PublicKeyCredential &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()),
    )
  } catch {
    return false
  }
}

interface LockValue {
  enabled: boolean
  enable: () => Promise<void>
  disable: () => void
}

const LockContext = createContext<LockValue>({ enabled: false, enable: async () => {}, disable: () => {} })

// eslint-disable-next-line react-refresh/only-export-components
export function useLock() {
  return useContext(LockContext)
}

export function LockGate({ children }: { children: ReactNode }) {
  const [cred, setCred] = useState<string | null>(storedCred)
  const [locked, setLocked] = useState(() => Boolean(storedCred() && getSession()))
  const [error, setError] = useState<string | null>(null)
  const hiddenAt = useRef<number | null>(null)

  // Lock again when the app comes back after being in the background for a while.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now()
      else if (cred && getSession() && hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS) setLocked(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [cred])

  const unlock = useCallback(async () => {
    if (!cred) return setLocked(false)
    setError(null)
    try {
      await navigator.credentials.get({
        publicKey: {
          challenge: randomBytes(32) as BufferSource,
          allowCredentials: [{ type: 'public-key', id: unb64(cred) as BufferSource }],
          userVerification: 'required',
          timeout: 60_000,
        },
      })
      setLocked(false)
    } catch {
      setError(t('Tak berjaya. Cuba lagi.'))
    }
  }, [cred])

  // Try right away on open; iOS may need a tap, so the button stays as a fallback.
  useEffect(() => {
    if (locked) void unlock()
  }, [locked]) // eslint-disable-line react-hooks/exhaustive-deps

  const enable = useCallback(async () => {
    const email = getSession()?.user.email ?? 'sidecash'
    const created = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Sidecash', id: window.location.hostname },
        user: { id: randomBytes(16) as BufferSource, name: email, displayName: email },
        challenge: randomBytes(32) as BufferSource,
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null
    if (!created) throw new Error(t('Dibatalkan'))
    const id = b64(created.rawId)
    localStorage.setItem(CRED_KEY, id)
    setCred(id)
  }, [])

  const disable = useCallback(() => {
    localStorage.removeItem(CRED_KEY)
    setCred(null)
    setLocked(false)
  }, [])

  return (
    <LockContext.Provider value={{ enabled: Boolean(cred), enable, disable }}>
      {locked ? (
        <div className="lock">
          <div className="lock__mark">
            <Icon name="shield" size={34} />
          </div>
          <h1>{t('Sidecash dikunci')}</h1>
          <p className="muted">{t('Guna Face ID untuk buka.')}</p>
          {error ? <p className="small" style={{ color: 'var(--red)' }}>{error}</p> : null}
          <button type="button" className="btn btn--primary" onClick={() => void unlock()}>
            {t('Buka dengan Face ID')}
          </button>
        </div>
      ) : (
        children
      )}
    </LockContext.Provider>
  )
}
