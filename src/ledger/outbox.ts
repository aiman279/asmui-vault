// Entries added while offline wait here (in localStorage) until they can be sent to Supabase.
// Each one already has its final id, and is sent with "ignore duplicates", so sending it twice is harmless.

export interface OutboxItem {
  id: string
  kind: 'tx' | 'transfer'
  body: Record<string, unknown>
  queued_at: string
  /** Last error from the server (not a network error); the item stays until fixed or deleted. */
  error?: string
}

const key = (userId: string) => `sidecash-outbox:${userId}`

export function readOutbox(userId: string | undefined): OutboxItem[] {
  if (!userId) return []
  try {
    return JSON.parse(localStorage.getItem(key(userId)) ?? '[]') as OutboxItem[]
  } catch {
    return []
  }
}

export function writeOutbox(userId: string | undefined, items: OutboxItem[]): void {
  if (!userId) return
  try {
    if (items.length) localStorage.setItem(key(userId), JSON.stringify(items))
    else localStorage.removeItem(key(userId))
  } catch {
    /* storage full: keep in memory for this session */
  }
}

export function newId(): string {
  const c: Crypto = globalThis.crypto
  if (typeof c.randomUUID === 'function') return c.randomUUID()
  // Fallback for old browsers: RFC 4122 v4 from getRandomValues.
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
