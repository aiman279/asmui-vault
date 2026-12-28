// Pure parsing + rule logic for bank notifications. No I/O here, so it is easy to test.

export type Direction = 'income' | 'expense'

export interface ParsedAlert {
  amount: number | null
  direction: Direction | null
  counterparty: string | null
  text: string
}

export interface Rule {
  id: string
  priority: number
  name: string
  app: string | null
  direction: Direction | null
  pattern: string | null
  action: 'categorize' | 'skip'
  category_id: string | null
  subcategory_id: string | null
  enabled: boolean
}

export interface AccountLite {
  id: string
  name: string
  notify_apps: string[]
  archived?: boolean
  /** The bank app does not notify money coming in (e.g. MAE): own transfers into it are assumed. */
  no_incoming_alerts?: boolean
}

const AMOUNT_RE =
  /(?:RM|MYR)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i

// Order matters: income words are checked first, because "You've received a payment of RM30"
// contains both "received" and "payment".
const INCOME_RE =
  /\b(received|receive|you got|credited|dikreditkan|terima|diterima|masuk ke akaun|incoming|deposit(?:ed)?|refund(?:ed)?|cash ?back|sent you|transferred you|duitnow received|money in|(?:in)?to your e-?wallet)\b/i
const EXPENSE_RE =
  /\b(paid|pay(?:ment)?|spent|spend|debited|didebitkan|deducted|purchase[ds]?|bayar(?:an)?|dibayar|belanja|sent|transfer(?:red)? to|you have transferred|successfully transferred|transferred\s+rm|withdraw(?:al|n)?|pengeluaran|charged|sale debit|reload(?:ed)?|top ?up|duitnow qr for|duitnow to (?:acct|account|mobile|mykad|proxy|id)|qr payment|scan & pay)\b/i

export function normalizeAmount(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? round2(raw) : null
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')
  const n = Number(cleaned)
  return Number.isFinite(n) && n > 0 ? round2(n) : null
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function cleanName(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^[\s:*-]+|[\s:*.,-]+$/g, '')
    .trim()
    .slice(0, 80)
}

/** Words that say a payment happened but name no shop ("Payment", "Your payment is successful!"). */
export const GENERIC_NAME = /^(?:your\s+)?(?:payment|pembayaran|transaction|transaksi|purchase|notification|alert)?\s*(?:is|was|has been)?\s*(?:successful(?:ly)?|berjaya|completed|done)?\s*[!.]?$/i

export function parseAlert(title: string, body: string): ParsedAlert {
  const text = `${title ?? ''} ${body ?? ''}`.replace(/\s+/g, ' ').trim()
  const m = text.match(AMOUNT_RE)
  const amount = m ? normalizeAmount(m[1]) : null

  let direction: Direction | null = null
  if (INCOME_RE.test(text)) direction = 'income'
  else if (EXPENSE_RE.test(text)) direction = 'expense'

  // Counterparty: "from X" for money in; "at X" / "to X" for money out.
  const stop = String.raw`(?=\s+(?:on|at|via|pada|for|ref|reference|with|using|melalui|is|was|has|successful|berjaya)\b|[,;!\n]|\.(?=\s|$)|\s+RM|$)`
  const re = (words: string) => new RegExp(String.raw`\b(?:${words})\s+(.+?)${stop}`, 'i')
  const order =
    direction === 'expense'
      ? [re('at|di'), re(String.raw`(?:duitnow to \w+)\s+RM\s?[\d.,]+\s+to`), re(String.raw`(?:paid|dibayar|bayar|payment of|pembayaran(?: sebanyak)?)\s+RM\s?[\d.,]+\s+(?:for|untuk)`), re('to|kepada|ke'), re('from|daripada|dari')]
      : [re('from|daripada|dari'), re('to|kepada|ke'), re('at|di')]
  let counterparty: string | null = null
  // Bank boilerplate ("Call the no at the back of your card…") is not a merchant.
  const cpText = text.replace(/\bSdn\.\s*Bhd\.?/gi, 'Sdn Bhd').replace(/[^.!]*\b(call|hubungi|if you need assistance|if this wasn't you)\b[^.!]*[.!]?/gi, ' ')
  // TNG: "You've received money! AYRA AQEELA BINTI ARIZAL has transferred RM 14.00 to you."
  const sender = direction === 'income' ? cpText.match(/(?:^|[!.?]\s+)([^!.?]{2,80}?)\s+(?:has transferred|telah memindahkan)\s+RM/i) : null
  if (sender) {
    const name = cleanName(sender[1])
    if (name && !/^(you|anda)\b/i.test(name) && !GENERIC_NAME.test(name)) counterparty = name
  }
  for (const r of counterparty ? [] : order) {
    const hit = cpText.match(r)
    if (!hit) continue
    // CIMB writes "to AZIZAH BINTI MAM/Maybank": the part after "/" is the receiving bank.
    const name = cleanName(hit[1].replace(/\s*\/\s*[A-Za-z][\w &.-]{1,30}$/, ''))
    if (name && !/^(your|akaun anda|you|anda|acct|account)\b/i.test(name) && !GENERIC_NAME.test(name)) {
      counterparty = name
      break
    }
  }

  // "…amounting to RM 0.01 on …" has no real counterparty: don't keep an amount or date as a name.
  if (counterparty && /^(rm\s*[\d.,]+|\d[\d\s:/.-]*(am|pm)?)$/i.test(counterparty.trim())) counterparty = null
  return { amount, direction, counterparty, text }
}

/** Find the account whose notify_apps matches the notification's app name. */
export function matchAccount(app: string, accounts: AccountLite[]): AccountLite | null {
  const a = app.trim().toLowerCase()
  if (!a) return null
  let best: AccountLite | null = null
  let bestLen = 0
  for (const acc of accounts) {
    if (acc.archived) continue
    for (const n of acc.notify_apps ?? []) {
      const k = n.trim().toLowerCase()
      if (!k) continue
      if (a === k || a.includes(k) || k.includes(a)) {
        if (k.length > bestLen) {
          best = acc
          bestLen = k.length
        }
      }
    }
  }
  return best
}

function ruleMatches(rule: Rule, app: string, direction: Direction | null, text: string): boolean {
  if (!rule.enabled) return false
  if (rule.app && !app.toLowerCase().includes(rule.app.toLowerCase())) return false
  if (rule.direction && rule.direction !== direction) return false
  if (rule.pattern) {
    try {
      if (!new RegExp(rule.pattern, 'i').test(text)) return false
    } catch {
      return false
    }
  }
  return true
}

export function findSkipRule(rules: Rule[], app: string, text: string): Rule | null {
  return (
    [...rules]
      .sort((a, b) => a.priority - b.priority)
      .find((r) => r.action === 'skip' && ruleMatches(r, app, null, text)) ?? null
  )
}

export function findCategoryRule(
  rules: Rule[],
  app: string,
  direction: Direction,
  text: string,
): Rule | null {
  return (
    [...rules]
      .sort((a, b) => a.priority - b.priority)
      .find((r) => r.action === 'categorize' && r.category_id && ruleMatches(r, app, direction, text)) ??
    null
  )
}

/** True when the text mentions one of the owner's own names (used to spot own-account transfers). */
export function mentionsOwner(text: string, ownerNames: string[]): boolean {
  const t = text.toUpperCase().replace(/['’`]/g, '')
  return ownerNames.some((n) => {
    const k = n.trim().toUpperCase().replace(/['’`]/g, '')
    return k.length >= 4 && t.includes(k)
  })
}
