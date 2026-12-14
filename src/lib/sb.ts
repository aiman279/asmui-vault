// Tiny Supabase client over REST (no extra npm dependency).
// Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel / .env.local.

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? ''
const SESSION_KEY = 'aflow-sb-session'

export const sbConfigured = Boolean(URL_BASE && ANON_KEY)

export interface Session {
  access_token: string
  refresh_token: string
  expires_at: number // unix seconds
  user: { id: string; email?: string; nickname?: string }
}

type Listener = (s: Session | null) => void
const listeners = new Set<Listener>()

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

let session: Session | null = readSession()

function setSession(next: Session | null) {
  session = next
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
  listeners.forEach((fn) => fn(next))
}

export function getSession(): Session | null {
  return session
}

export function onSessionChange(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

interface TokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number
  user: { id: string; email?: string; user_metadata?: { nickname?: string } }
  error_description?: string
  msg?: string
}

function toSession(r: TokenResponse): Session {
  return {
    access_token: r.access_token,
    refresh_token: r.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (r.expires_in ?? 3600),
    user: { id: r.user.id, email: r.user.email, nickname: r.user.user_metadata?.nickname },
  }
}

async function authFetch(path: string, body: unknown): Promise<TokenResponse> {
  const res = await fetch(`${URL_BASE}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as TokenResponse
  if (!res.ok) {
    const err = new Error(data.error_description || data.msg || `Ralat ${res.status}`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return data
}

export async function signIn(email: string, password: string): Promise<void> {
  setSession(toSession(await authFetch('token?grant_type=password', { email, password })))
}

export async function signUp(email: string, password: string): Promise<'signed-in' | 'confirm-email'> {
  const data = await authFetch('signup', { email, password })
  if (data.access_token) {
    setSession(toSession(data))
    return 'signed-in'
  }
  return 'confirm-email'
}

export function signOut(): void {
  setSession(null)
}

let refreshing: Promise<void> | null = null

async function ensureFresh(force = false): Promise<string> {
  if (!session) throw new Error('Belum log masuk')
  if (!force && session.expires_at - 60 > Date.now() / 1000) return session.access_token
  // Refresh tokens don't expire on their own, so the user stays logged in until they log out.
  // Only a rejected refresh token (400/401) logs out; a network error keeps the session.
  refreshing ??= authFetch('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
    .then((r) => setSession(toSession(r)))
    .catch((e: Error & { status?: number }) => {
      if (e.status === 400 || e.status === 401) setSession(null)
      throw e
    })
    .finally(() => {
      refreshing = null
    })
  await refreshing
  return session!.access_token
}

/** Call PostgREST: rest('transactions?select=*&order=occurred_at.desc') */
export async function rest<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const call = async (token: string) =>
    fetch(`${URL_BASE}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(init.headers ?? {}),
      },
    })
  let res = await call(await ensureFresh())
  if (res.status === 401) res = await call(await ensureFresh(true)) // token expired early: refresh once and retry
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try {
      msg = (JSON.parse(text) as { message?: string }).message ?? text
    } catch {
      /* keep text */
    }
    throw new Error(msg || `Ralat ${res.status}`)
  }
  return (text ? JSON.parse(text) : null) as T
}

/** Display name: nickname if set, else the part of the email before @. */
export function displayName(): string {
  const u = session?.user
  return u?.nickname?.trim() || (u?.email ?? '').split('@')[0]
}

/** Save a nickname on the Supabase user (user_metadata), so it follows the account to every device. */
export async function updateNickname(nickname: string): Promise<void> {
  const token = await ensureFresh()
  const res = await fetch(`${URL_BASE}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { nickname: nickname.trim() } }),
  })
  if (!res.ok) throw new Error(`Ralat ${res.status}`)
  if (session) setSession({ ...session, user: { ...session.user, nickname: nickname.trim() } })
}

/** Fresh access token for calling our own /api routes. */
export async function accessToken(): Promise<string> {
  return ensureFresh()
}
