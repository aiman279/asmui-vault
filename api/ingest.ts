// POST /api/ingest — receives bank notifications / Apple Pay events from an iOS Shortcut.
//
// Body (notification):  { "app": "TNG eWallet", "title": "...", "body": "...", "time": "optional ISO" }
// Body (Apple Pay):     { "source": "wallet", "amount": "RM13.50", "merchant": "Petron", "card": "Maybank Mastercard" }
// Header: Authorization: Bearer <INGEST_TOKEN>
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INGEST_TOKEN, INGEST_USER_ID, OWNER_NAMES (comma separated)

import {
  findCategoryRule,
  GENERIC_NAME,
  findSkipRule,
  matchAccount,
  mentionsOwner,
  normalizeAmount,
  parseAlert,
  type AccountLite,
  type Direction,
  type Rule,
} from './_lib/parse.js'
import { sendPush } from './_lib/webpush.js'
import { asLang, catIn, noteIn, type Lang } from './_lib/lang.js'

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const INGEST_TOKEN = process.env.INGEST_TOKEN ?? ''
const USER_ID = process.env.INGEST_USER_ID ?? ''
const OWNER_NAMES = (process.env.OWNER_NAMES ?? '').split(',').map((s) => s.trim()).filter(Boolean)

const MATCH_WINDOW_MIN = 20
const VAPID = {
  publicKey: process.env.VAPID_PUBLIC_KEY ?? '',
  privateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  subject: process.env.VAPID_SUBJECT || 'mailto:sidecash@example.com',
}
const rm = (n: number) => `RM${n.toFixed(2)}`

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * An auto-debit (e.g. Netflix on CIMB) pays a bill or a loan instalment from the Goals page:
 * match by name in the notification, mark it paid for the month and take the bill's category.
 */
async function matchCommitment(
  text: string,
  amount: number,
  accountId: string,
  occurredAt: string,
): Promise<{ kind: 'bill' | 'loan'; id: string; name: string; category_id: string } | null> {
  const hay = squash(text)
  const month = new Date(new Date(occurredAt).getTime() + 8 * 3600_000).toISOString().slice(0, 7)
  const named = (name: string) => {
    const k = squash(name)
    return k.length >= 3 && hay.includes(k)
  }
  const bills = await db<{ id: string; name: string; amount: number | null; account_id: string | null; category_id: string }[]>(
    `bills?user_id=eq.${USER_ID}&active=eq.true&select=id,name,amount,account_id,category_id`,
  ).catch(() => [])
  const bill = bills.find(
    (b) =>
      named(b.name) &&
      (!b.account_id || b.account_id === accountId) &&
      // Fixed-price bills: allow a price change of up to 30%.
      (b.amount == null || Math.abs(amount - Number(b.amount)) <= Number(b.amount) * 0.3),
  )
  if (bill) {
    const paid = await db<{ id: string }[]>(`bill_payments?bill_id=eq.${bill.id}&month=eq.${month}&select=id`)
    if (paid.length) return null
    return { kind: 'bill', id: bill.id, name: bill.name, category_id: bill.category_id }
  }
  const loans = await db<{ id: string; name: string; monthly_payment: number; account_id: string | null }[]>(
    `loans?user_id=eq.${USER_ID}&closed=eq.false&select=id,name,monthly_payment,account_id`,
  ).catch(() => [])
  const loan = loans.find(
    (l) => named(l.name) && (!l.account_id || l.account_id === accountId) && (!Number(l.monthly_payment) || Math.abs(amount - Number(l.monthly_payment)) <= Number(l.monthly_payment) * 0.3),
  )
  if (loan) {
    const paid = await db<{ id: string }[]>(`loan_payments?loan_id=eq.${loan.id}&month=eq.${month}&select=id`)
    if (paid.length) return null
    return { kind: 'loan', id: loan.id, name: loan.name, category_id: 'bnpl' }
  }
  return null
}

async function markPaid(m: { kind: 'bill' | 'loan'; id: string }, amount: number, occurredAt: string, txId: string) {
  const month = new Date(new Date(occurredAt).getTime() + 8 * 3600_000).toISOString().slice(0, 7)
  if (m.kind === 'bill') {
    await db('bill_payments', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: USER_ID, bill_id: m.id, month, amount, occurred_at: occurredAt, transaction_id: txId }),
    })
    return
  }
  await db('loan_payments', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ user_id: USER_ID, loan_id: m.id, amount, month, occurred_at: occurredAt, transaction_id: txId }),
  })
  const [l] = await db<{ tenure_months: number | null; paid_count: number; running_balance: number | null }[]>(
    `loans?id=eq.${m.id}&select=tenure_months,paid_count,running_balance`,
  )
  if (!l) return
  const patch =
    l.tenure_months != null
      ? { paid_count: l.paid_count + 1, closed: l.paid_count + 1 >= l.tenure_months }
      : { running_balance: Math.max(0, Math.round((Number(l.running_balance ?? 0) - amount) * 100) / 100) }
  await db(`loans?id=eq.${m.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) })
}

/** Push a short note about this entry to the user's devices. Never blocks the ingest for long or fails it. */
type PushMessage = { title: string; body: string; url: string; tag: string }
async function notify(message: PushMessage | ((lang: Lang) => PushMessage)): Promise<void> {
  if (!VAPID.publicKey || !VAPID.privateKey) return
  const work = (async () => {
    type Sub = { id: string; endpoint: string; p256dh: string; auth: string; lang?: string | null }
    // lang arrives with migration 013; without it every device gets English.
    const subs = await db<Sub[]>(`push_subscriptions?user_id=eq.${USER_ID}&select=id,endpoint,p256dh,auth,lang`).catch(() =>
      db<Sub[]>(`push_subscriptions?user_id=eq.${USER_ID}&select=id,endpoint,p256dh,auth`),
    )
    await Promise.all(
      subs.map(async (s) => {
        const msg = typeof message === 'function' ? message(asLang(s.lang)) : message
        const status = await sendPush(s, msg, VAPID).catch(() => 0)
        if (status === 404 || status === 410)
          await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {})
      }),
    )
  })().catch(() => {})
  await Promise.race([work, new Promise((r) => setTimeout(r, 4000))])
}
const DUPLICATE_WINDOW_MIN = 3
const TNG_TWIN_WINDOW_MIN = 2
const WALLET_TWIN_WINDOW_MIN = 5
const TNG_APP = /\btng\b|touch\s*'?n\s*go/i
const AEON_APP = /aeon/i
const AEON_TWIN_WINDOW_MIN = 2
function isGenericNote(note: string | null | undefined): boolean {
  const n = (note ?? '').trim()
  return !n || GENERIC_NAME.test(n) || /^(payment|your payment is successful!?)$/i.test(n)
}
// Without the owner's name we still pair two sides when they are close in time,
// the amount matches exactly, only one candidate fits, and one side reads like a transfer.
const QUICK_MATCH_WINDOW_MIN = 5
// Both sides of a transfer between own banks usually arrive within seconds; an exact same amount that
// close together is matched even when neither alert says "transfer" (AEON "performed a transaction" +
// CIMB "You've received RM90.00").
const TIGHT_MATCH_WINDOW_MIN = 2
// A payment to ASNB as banks write it (myASNB, ASNB, Amanah Saham Nasional / Bumiputera).
const ASNB_TEXT = /\b(?:my)?asnb\b|amanah\s+saham\s+(?:nasional|bumiputera)/i

// "Top up then pay": transfer into a silent account and spend the same amount on its card.
const FUNDING_WINDOW_MIN = 3

/** Turn an unnamed expense into a transfer into the silent account it funded. */
async function fundingTransfer(txId: string, fromAccount: string, toAccount: string) {
  const [old] = await db<{ amount: number; occurred_at: string }[]>(`transactions?id=eq.${txId}&select=amount,occurred_at`)
  if (!old) return
  const [transfer] = await db<{ id: string }[]>('transfers', {
    method: 'POST',
    body: JSON.stringify({
      user_id: USER_ID,
      from_account_id: fromAccount,
      to_account_id: toAccount,
      amount: old.amount,
      occurred_at: old.occurred_at,
      note: 'Auto: tambah duit sebelum bayar',
      source: 'auto',
    }),
  })
  await db(`ingest_log?transaction_id=eq.${txId}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'transfer', transfer_id: transfer.id, reason: 'Tambah duit sebelum bayar' }),
  })
  await db(`transactions?id=eq.${txId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
}
const FOREIGN_RE =
  /\b(USD|SGD|EUR|GBP|AUD|CNY|RMB|JPY|THB|IDR|HKD|KRW|TWD|SAR|AED|INR|CHF|CAD|NZD|PHP|VND|BND)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i

/** Today's rate for 1 unit of a currency in MYR, or null (3 s timeout). */
async function myrRate(currency: string): Promise<number | null> {
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${currency}`, { signal: AbortSignal.timeout(3000) })
    const data = (await res.json()) as { rates?: Record<string, number> }
    const r = data.rates?.MYR
    return typeof r === 'number' && r > 0 ? r : null
  } catch {
    return null
  }
}
const TRANSFER_HINT =
  /\b(duitnow|transfer(?:red)?|pindahan|ibg|ibft|fund transfer|instant transfer|received money|received a duitnow|sent money|top ?up|topped up|reload(?:ed)?|cash ?out)\b|received money|you['’]ve received money/i

type Status = 'saved' | 'transfer' | 'review' | 'skipped' | 'duplicate' | 'error'

async function db<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      // New-style keys (sb_secret_…) go only in the apikey header; legacy JWT keys also need Authorization.
      ...(SERVICE_KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers ?? {}),
    },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 300)}`)
  return (text ? JSON.parse(text) : null) as T
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function safeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function minutesAgo(iso: string, min: number): string {
  return new Date(new Date(iso).getTime() - min * 60_000).toISOString()
}

export function GET(): Response {
  return json({ ok: true, service: 'Sidecash ingest', configured: Boolean(SUPABASE_URL && SERVICE_KEY && USER_ID && INGEST_TOKEN) })
}

export async function POST(request: Request): Promise<Response> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!INGEST_TOKEN || !safeEqual(token, INGEST_TOKEN)) return json({ error: 'unauthorized' }, 401)
  if (!SUPABASE_URL || !SERVICE_KEY || !USER_ID) return json({ error: 'server not configured' }, 500)

  let payload: Record<string, unknown>
  try {
    payload = (await request.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }

  const isWallet = payload.source === 'wallet'
  const app = String(isWallet ? (payload.card ?? 'Apple Pay') : (payload.app ?? '')).slice(0, 80)
  const title = String(isWallet ? 'Apple Pay' : (payload.title ?? '')).slice(0, 300)
  const body = String(isWallet ? `Paid ${payload.amount ?? ''} at ${payload.merchant ?? ''}` : (payload.body ?? '')).slice(0, 1000)
  const occurredAt = (() => {
    const t = typeof payload.time === 'string' ? new Date(payload.time) : null
    return t && !Number.isNaN(t.getTime()) ? t.toISOString() : new Date().toISOString()
  })()

  const log = async (status: Status, reason: string, extra: Record<string, unknown> = {}) => {
    await db('ingest_log', {
      method: 'POST',
      body: JSON.stringify({ user_id: USER_ID, app, title, body, status, reason, ...extra }),
      headers: { Prefer: 'return=minimal' },
    })
    return json({ status, message: reason })
  }

  try {
    const [accounts, rules] = await Promise.all([
      db<AccountLite[]>(`accounts?user_id=eq.${USER_ID}&select=*`),
      db<Rule[]>(`rules?user_id=eq.${USER_ID}&enabled=eq.true&select=*`),
    ])

    const parsed = isWallet
      ? {
          amount: normalizeAmount(payload.amount),
          direction: 'expense' as Direction,
          counterparty: String(payload.merchant ?? '').trim() || null,
          text: `${title} ${body}`,
        }
      : parseAlert(title, body)

    const skip = findSkipRule(rules, app, parsed.text)
    if (skip) return await log('skipped', `Peraturan: ${skip.name || 'skip'}`, { parsed })

    // Marketing pushes ("use code TELE8 … RM20 cashback") mention RM amounts but are not transactions.
    const PROMO_RE = /\b(use (?:the )?code|promo ?code|kod promo|voucher code|gets you rm|stand a chance|limited time|%\s*off|enjoy up to|claim (?:your|now))\b/i
    // A real bank alert reports something that already happened ("paid", "received", "successful", "charged").
    // Adverts ("deposit RM200 and get 15% ROI") only invite you to do something, so they never have these words.
    const TX_RE =
      /\b(success(?:ful(?:ly)?)?|berjaya|received|diterima|paid|dibayar|spent|transferred|sent|credited|dikreditkan|debited|didebitkan|deducted|charged|refunded|reloaded|completed|performed a transaction|has been|duitnow to (?:acct|account|mobile|mykad|proxy|id)|fpx payment\b.{0,80}\baccepted)\b/i
    // A failed attempt moves no money ("Uh oh! Reload unsuccessful", "Transaction failed", "tidak berjaya").
    const FAILED_RE = /\b(?:unsuccessful(?:ly)?|failed|failure|declined|rejected|ditolak|gagal|(?:tidak|tak) berjaya|could not be (?:processed|completed)|was not (?:successful|completed))\b/i
    if (FAILED_RE.test(parsed.text)) return await log('skipped', 'Transaksi gagal, tiada duit bergerak', { parsed })
    if (PROMO_RE.test(parsed.text) && !TX_RE.test(parsed.text)) return await log('skipped', 'Promosi, bukan transaksi', { parsed })
    // Sales pitches that happen to use a transaction word ("hear when you're paid! RM69 for the first 2,000 units").
    const HARD_PROMO_RE = /first come,? first serve[d]?|for the first [\d,]+ (?:units|users|customers|pax)|while stocks? last|is here! 🚀|grab (?:yours|it) now|get yours now|pre-?order now/i
    if (HARD_PROMO_RE.test(parsed.text)) return await log('skipped', 'Promosi, bukan transaksi', { parsed })
    if (!isWallet && !TX_RE.test(parsed.text)) return await log('skipped', 'Bukan transaksi (iklan / tiada tanda transaksi selesai)', { parsed })
    // TNG GO+ cash-in / cash-out moves money inside TNG (eWallet <-> GO+): not spending or income.
    if (/\bcash(?:ed)?[ -]?(?:in|out)\b.{0,60}?\bgo\+|\bgo\+.{0,60}?\b(?:cash(?:ed)?[ -]?(?:in|out)|withdraw(?:n|al)?)\b/i.test(parsed.text))
      return await log('skipped', 'Pindahan dalam TNG (GO+), bukan transaksi', { parsed })

    // Card spend in another currency ("spent USD 20.00 at ANTHROPIC"): estimate the RM amount with today's
    // rate and keep the original. The bank's real RM figure can differ a little; the push says so.
    let foreign: { currency: string; amount: number } | null = null
    if (!parsed.amount && !isWallet) {
      const fx = parsed.text.match(FOREIGN_RE)
      const currency = fx ? (fx[1].toUpperCase() === 'RMB' ? 'CNY' : fx[1].toUpperCase()) : ''
      const amt = fx ? normalizeAmount(fx[2]) : null
      const rate = amt ? await myrRate(currency) : null
      if (amt && rate) {
        foreign = { currency, amount: amt }
        parsed.amount = Math.round(amt * rate * 100) / 100
      }
    }

    if (!parsed.amount) return await log('skipped', 'Bukan transaksi (tiada amaun RM)', { parsed })

    // Same alert delivered twice (MAE and AEON often do). Checked on the log, so it also catches a repeat
    // of an alert that was already turned into a transfer (its transaction no longer exists).
    if (!isWallet && body) {
      const seen = await db<{ id: string }[]>(
        `ingest_log?user_id=eq.${USER_ID}&app=eq.${encodeURIComponent(app)}&body=eq.${encodeURIComponent(body)}` +
          `&status=in.(saved,transfer,review)&received_at=gte.${encodeURIComponent(minutesAgo(new Date().toISOString(), DUPLICATE_WINDOW_MIN))}` +
          `&select=id&limit=1`,
      )
      if (seen.length) return await log('duplicate', 'Notification sama diterima dua kali', { parsed })
    }

    const account = matchAccount(app, accounts)
    const needsReview = (reason: string) =>
      notify((lang) => ({
        title: `${lang === 'ms' ? 'Perlu semak' : 'Needs review'} · ${rm(parsed.amount!)}`,
        body: `${app}: ${body.slice(0, 120)}`,
        url: '/semak',
        tag: `rv-${Date.now()}-${reason}`,
      }))
    if (!account) {
      await needsReview('account')
      return await log('review', `Akaun tak dikenali untuk app "${app}"`, { parsed })
    }
    if (!parsed.direction) {
      await needsReview('direction')
      return await log('review', 'Tak pasti duit masuk atau keluar', { parsed })
    }

    const rule = findCategoryRule(rules, app, parsed.direction, parsed.text)
    const categoryId = rule?.category_id ?? 'other'
    const subcategoryId = rule?.subcategory_id ?? null

    // 1) Duplicate guard (some apps fire the same notification twice).
    const dupes = await db<{ id: string }[]>(
      `transactions?user_id=eq.${USER_ID}&account_id=eq.${account.id}&type=eq.${parsed.direction}` +
        `&amount=eq.${parsed.amount}&source=eq.auto&raw=eq.${encodeURIComponent(parsed.text)}` +
        `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, DUPLICATE_WINDOW_MIN))}&select=id`,
    )
    if (dupes.length) return await log('duplicate', 'Notification sama diterima dua kali', { parsed, transaction_id: dupes[0].id })

    // 1-bis) One card payment, two sources: the Apple Pay automation and the bank's own alert (Maybank "SALE DEBIT …
    //     LIDAH MANJA-CYBERJAYA"). Same account, same amount, a few minutes apart: keep the first, skip the other.
    if (parsed.direction === 'expense') {
      const since = encodeURIComponent(minutesAgo(occurredAt, WALLET_TWIN_WINDOW_MIN))
      const other = isWallet ? `&raw=not.like.${encodeURIComponent('Apple Pay*')}` : `&raw=like.${encodeURIComponent('Apple Pay*')}`
      const twin = await db<{ id: string }[]>(
        `transactions?user_id=eq.${USER_ID}&account_id=eq.${account.id}&type=eq.expense&amount=eq.${parsed.amount}&source=eq.auto` +
          `${other}&occurred_at=gte.${since}&select=id&limit=1`,
      )
      if (twin.length)
        return await log('duplicate', isWallet ? 'Bank dah hantar notification untuk bayaran Apple Pay ni' : 'Bayaran ni dah direkod dari Apple Pay', {
          parsed,
          transaction_id: twin[0].id,
        })
    }

    // 1a) TNG sends two different alerts for one payment ("You have paid RM50.00 for Touch 'n Go Sdn. Bhd." and
    //     "Travel Pass: … My50 Pass"). A second TNG spend of the exact same amount within 2 minutes is the same
    //     payment: keep one entry, and take the shop name from whichever alert has one.
    if (parsed.direction === 'expense' && TNG_APP.test(app)) {
      const twin = await db<{ id: string; note: string | null; counterparty: string | null }[]>(
        `transactions?user_id=eq.${USER_ID}&account_id=eq.${account.id}&type=eq.expense&amount=eq.${parsed.amount}&source=eq.auto` +
          `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, TNG_TWIN_WINDOW_MIN))}&select=id,note,counterparty&order=occurred_at.desc&limit=1`,
      )
      if (twin.length) {
        const better = parsed.counterparty
        if (better && !TNG_APP.test(better) && (!twin[0].counterparty || isGenericNote(twin[0].note) || TNG_APP.test(twin[0].counterparty))) {
          await db(`transactions?id=eq.${twin[0].id}`, {
            method: 'PATCH',
            body: JSON.stringify({ note: better, counterparty: better }),
          }).catch(() => {})
        }
        return await log('duplicate', 'TNG hantar dua notification untuk satu bayaran', { parsed, transaction_id: twin[0].id })
      }
    }

    // 1-ter) This side of a move between own accounts is already a transfer (AEON sends a second alert,
    //     "AEON QR", after the move was matched from the TNG / CIMB side). Same account, same amount,
    //     a few minutes apart: don't add it again as spending or income.
    {
      const side = parsed.direction === 'expense' ? 'from_account_id' : 'to_account_id'
      const moved = await db<{ id: string }[]>(
        `transfers?user_id=eq.${USER_ID}&${side}=eq.${account.id}&amount=eq.${parsed.amount}&source=eq.auto` +
          `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, WALLET_TWIN_WINDOW_MIN))}&select=id&limit=1`,
      )
      if (moved.length) return await log('duplicate', 'Dah direkod sebagai transfer antara akaun sendiri', { parsed, transfer_id: moved[0].id })
    }

    // 1-quater) AEON sometimes fires two alerts for one QR payment (different wording, same minute): a second AEON
    //     spend of the exact same amount within 2 minutes is the same payment.
    if (parsed.direction === 'expense' && AEON_APP.test(app)) {
      const twin = await db<{ id: string }[]>(
        `transactions?user_id=eq.${USER_ID}&account_id=eq.${account.id}&type=eq.expense&amount=eq.${parsed.amount}&source=eq.auto` +
          `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, AEON_TWIN_WINDOW_MIN))}&select=id&limit=1`,
      )
      if (twin.length) return await log('duplicate', 'AEON hantar dua notification untuk satu bayaran', { parsed, transaction_id: twin[0].id })
    }

    // 1b) Money put into ASNB (ASB): ASNB has no alerts here, so the bank's own alert is the only sign of it.
    //     Record it as a transfer into that account, which also ticks the month's saving plan.
    if (parsed.direction === 'expense' && ASNB_TEXT.test(`${parsed.counterparty ?? ''} ${parsed.text}`)) {
      const asnb = accounts.filter((a) => !a.archived && a.id !== account.id && /asnb|\basb\b/i.test(a.name))
      if (asnb.length === 1) {
        const [transfer] = await db<{ id: string }[]>('transfers', {
          method: 'POST',
          body: JSON.stringify({
            user_id: USER_ID,
            from_account_id: account.id,
            to_account_id: asnb[0].id,
            amount: parsed.amount,
            occurred_at: occurredAt,
            note: `Auto: ke ${asnb[0].name}`,
            source: 'auto',
          }),
        })
        await notify({ title: `Transfer ${rm(parsed.amount)}`, body: `${account.name} → ${asnb[0].name}`, url: '/tx', tag: `tr-${transfer.id}` })
        return await log('transfer', `Transfer RM${parsed.amount.toFixed(2)} ke ${asnb[0].name}`, { parsed, transfer_id: transfer.id })
      }
    }

    // 2) Own-account transfer: the other side arrived recently from a different account,
    //    and one side names the owner as sender/recipient (e.g. "from MUHAMAD AIMAN").
    // Merchant rules (e.g. MYTEKSI = Grab) mean real income/spending, never a transfer.
    if (!(rule && !rule.app)) {
      const opposite: Direction = parsed.direction === 'income' ? 'expense' : 'income'
      const candidates = await db<{ id: string; account_id: string; counterparty: string | null; raw: string | null; occurred_at: string }[]>(
        `transactions?user_id=eq.${USER_ID}&type=eq.${opposite}&amount=eq.${parsed.amount}` +
          `&source=eq.auto&account_id=neq.${account.id}` +
          `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, MATCH_WINDOW_MIN))}` +
          `&order=occurred_at.desc&limit=5&select=id,account_id,counterparty,raw,occurred_at`,
      )
      // a) One side names the owner (e.g. "to MUHAMAD AIMAN"): match within 20 minutes.
      const selfHere = OWNER_NAMES.length > 0 && mentionsOwner(`${parsed.counterparty ?? ''} ${parsed.text}`, OWNER_NAMES)
      let other = candidates.find(
        (c) => selfHere || (OWNER_NAMES.length > 0 && mentionsOwner(`${c.counterparty ?? ''} ${c.raw ?? ''}`, OWNER_NAMES)),
      )
      // Several candidates on the same account are one bank sending two alerts for the same move:
      // count them as one, and remove the extra copies once the transfer is made.
      let extras: string[] = []
      const single = (list: typeof candidates) => (list.length > 0 && list.every((c) => c.account_id === list[0].account_id) ? list : null)
      // b) No name: exactly one opposite entry within 5 minutes, and either side reads like a transfer.
      if (!other) {
        const quickFrom = new Date(minutesAgo(occurredAt, QUICK_MATCH_WINDOW_MIN)).getTime()
        const close = single(candidates.filter((c) => new Date(c.occurred_at).getTime() >= quickFrom))
        if (close && (TRANSFER_HINT.test(parsed.text) || close.some((c) => TRANSFER_HINT.test(c.raw ?? '')))) {
          other = close[0]
          extras = close.slice(1).map((c) => c.id)
        }
      }
      // b2) No name and no transfer words, but the exact amount came out of one own account and into
      //     another within 2 minutes, and nothing else fits.
      if (!other) {
        const tightFrom = new Date(minutesAgo(occurredAt, TIGHT_MATCH_WINDOW_MIN)).getTime()
        const tight = single(candidates.filter((c) => new Date(c.occurred_at).getTime() >= tightFrom))
        if (tight) {
          other = tight[0]
          extras = tight.slice(1).map((c) => c.id)
        }
      }
      if (other) {
        const from = parsed.direction === 'income' ? other.account_id : account.id
        const to = parsed.direction === 'income' ? account.id : other.account_id
        const [transfer] = await db<{ id: string }[]>('transfers', {
          method: 'POST',
          body: JSON.stringify({
            user_id: USER_ID,
            from_account_id: from,
            to_account_id: to,
            amount: parsed.amount,
            occurred_at: occurredAt,
            note: 'Auto: transfer antara akaun sendiri',
            source: 'auto',
          }),
        })
        await db(`ingest_log?transaction_id=eq.${other.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'transfer', transfer_id: transfer.id, reason: 'Dipadankan sebagai transfer' }),
          headers: { Prefer: 'return=minimal' },
        })
        await db(`transactions?id=eq.${other.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
        for (const id of extras) {
          await db(`ingest_log?transaction_id=eq.${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'duplicate', transfer_id: transfer.id, reason: 'Notification berganda untuk transfer yang sama' }),
            headers: { Prefer: 'return=minimal' },
          }).catch(() => {})
          await db(`transactions?id=eq.${id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {})
        }
        const name = (id: string) => accounts.find((a) => a.id === id)?.name ?? '?'
        await notify({ title: `Transfer ${rm(parsed.amount)}`, body: `${name(from)} → ${name(to)}`, url: '/tx', tag: `tr-${transfer.id}` })
        return await log('transfer', `Transfer RM${parsed.amount.toFixed(2)} dipadankan`, { parsed, transfer_id: transfer.id })
      }

      const silent = accounts.filter((a) => a.no_incoming_alerts && !a.archived && a.id !== account.id)

      // c) Money in, but an earlier own-transfer was assumed to go to a silent account (e.g. Maybank):
      //    it actually landed here, so point that transfer at this account instead of adding income.
      if (parsed.direction === 'income' && silent.length) {
        const [assumed] = await db<{ id: string; from_account_id: string }[]>(
          `transfers?user_id=eq.${USER_ID}&source=eq.auto&amount=eq.${parsed.amount}&note=like.Auto*tiada%20notification*` +
            `&to_account_id=in.(${silent.map((a) => a.id).join(',')})&from_account_id=neq.${account.id}` +
            `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, MATCH_WINDOW_MIN))}&order=occurred_at.desc&limit=1&select=id,from_account_id`,
        )
        if (assumed) {
          await db(`transfers?id=eq.${assumed.id}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ to_account_id: account.id, note: 'Auto: transfer antara akaun sendiri' }),
          })
          return await log('transfer', `Transfer RM${parsed.amount.toFixed(2)} dipadankan (dibetulkan ke ${account.name})`, { parsed, transfer_id: assumed.id })
        }
      }

      // d) Money out to the owner's own name, nothing to pair with, and exactly one account never
      //    notifies money in (MAE): it went there. Record the transfer straight away.
      if (parsed.direction === 'expense' && selfHere && silent.length === 1) {
        const to = silent[0]
        const [transfer] = await db<{ id: string }[]>('transfers', {
          method: 'POST',
          body: JSON.stringify({
            user_id: USER_ID,
            from_account_id: account.id,
            to_account_id: to.id,
            amount: parsed.amount,
            occurred_at: occurredAt,
            note: `Auto: ke ${to.name} (tiada notification duit masuk)`,
            source: 'auto',
          }),
        })
        await notify({ title: `Transfer ${rm(parsed.amount)}`, body: `${account.name} → ${to.name}`, url: '/tx', tag: `tr-${transfer.id}` })
        return await log('transfer', `Transfer RM${parsed.amount.toFixed(2)} ke ${to.name} (diandaikan)`, { parsed, transfer_id: transfer.id })
      }
    }

    // e) Top up, then pay: money goes from one own account (alert names no one, e.g. AEON "performed a
    //    transaction") into an account that never notifies money in (MAE), and the same amount is spent on
    //    that account's card within a few minutes. The first one is a transfer, not spending.
    if (parsed.direction === 'expense') {
      const silentIds = accounts.filter((a) => a.no_incoming_alerts && !a.archived).map((a) => a.id)
      const since = encodeURIComponent(minutesAgo(occurredAt, FUNDING_WINDOW_MIN))
      const here = accounts.find((a) => a.id === account.id)
      if (here?.no_incoming_alerts) {
        // Spending on the silent account: was it just topped up by an unnamed payment elsewhere?
        const [fund] = await db<{ id: string; account_id: string }[]>(
          `transactions?user_id=eq.${USER_ID}&type=eq.expense&amount=eq.${parsed.amount}&source=eq.auto&counterparty=is.null` +
            `&account_id=not.in.(${silentIds.join(',')})&occurred_at=gte.${since}&order=occurred_at.desc&limit=1&select=id,account_id`,
        )
        if (fund) await fundingTransfer(fund.id, fund.account_id, account.id)
      } else if (!parsed.counterparty && silentIds.length) {
        // Unnamed payment here, and the same amount was just spent on the silent account's card.
        const [spend] = await db<{ id: string; account_id: string }[]>(
          `transactions?user_id=eq.${USER_ID}&type=eq.expense&amount=eq.${parsed.amount}&source=eq.auto` +
            `&account_id=in.(${silentIds.join(',')})&occurred_at=gte.${since}&order=occurred_at.desc&limit=1&select=id,account_id`,
        )
        if (spend) {
          const to = accounts.find((a) => a.id === spend.account_id)
          const [transfer] = await db<{ id: string }[]>('transfers', {
            method: 'POST',
            body: JSON.stringify({
              user_id: USER_ID,
              from_account_id: account.id,
              to_account_id: spend.account_id,
              amount: parsed.amount,
              occurred_at: occurredAt,
              note: `Auto: tambah duit ke ${to?.name ?? 'akaun'} sebelum bayar`,
              source: 'auto',
            }),
          })
          return await log('transfer', `Transfer RM${parsed.amount.toFixed(2)} ke ${to?.name ?? '?'} (tambah duit sebelum bayar)`, { parsed, transfer_id: transfer.id })
        }
      }
    }

    // 3) Normal entry. An expense that names a bill / loan (e.g. "NETFLIX.COM") pays it.
    const commitment =
      parsed.direction === 'expense' ? await matchCommitment(`${parsed.text} ${parsed.counterparty ?? ''}`, parsed.amount, account.id, occurredAt).catch(() => null) : null
    const finalCategory = rule?.category_id ? categoryId : (commitment?.category_id ?? categoryId)
    const finalSub = rule?.category_id ? subcategoryId : commitment ? null : subcategoryId
    const viaQr = /\bqr\b|scan|merchant/i.test(parsed.text)
    // No shop name in the alert: say where it came from ("AEON QR", "TNG") rather than "Your payment is successful!".
    const fallback = () => {
      const short = account.name.replace(/\s+bank$/i, '').trim() || app
      if (TNG_APP.test(app) && parsed.direction === 'expense' && /\breload/i.test(parsed.text)) return 'Reload kad TNG (tol)'
      if (/\btoll?\b/i.test(parsed.text) && !/\bpass\b/i.test(parsed.text)) return 'Bayaran tol'
      if (title && !isGenericNote(title) && !/^(?:tng|touch|aeon|maybank|mae|cimb|grab|bolt)/i.test(title)) return title
      return viaQr || /aeon/i.test(app) ? `${short} QR` : short
    }
    const note = parsed.counterparty ?? (isWallet ? String(payload.merchant ?? 'Apple Pay') : fallback())
    const [tx] = await db<{ id: string }[]>('transactions', {
      method: 'POST',
      body: JSON.stringify({
        user_id: USER_ID,
        type: parsed.direction,
        amount: parsed.amount,
        account_id: account.id,
        category_id: finalCategory,
        subcategory_id: finalSub,
        note,
        counterparty: parsed.counterparty,
        occurred_at: occurredAt,
        source: 'auto',
        raw: parsed.text,
        original_currency: foreign?.currency ?? null,
        original_amount: foreign?.amount ?? null,
        payment_method: isWallet
          ? 'card'
          : /duitnow|transfer|ibg|instant/i.test(parsed.text)
            ? 'transfer'
            : viaQr
              ? 'qr'
              : /\bcard\b|kad|debit|visa|mastercard/i.test(parsed.text)
                ? 'card'
                : null,
      }),
    })
    // Two copies of the same alert can arrive a fraction of a second apart (AEON does this), so both pass the
    // duplicate checks above before either is saved. Now that this one is saved, look again: if an earlier copy
    // (same account, type and amount, same wording or AEON, within 2 minutes) exists, this one is the extra.
    {
      // Apple Pay and the bank both report one card payment (wording differs), also often at the same instant.
      const applePay = (r: string | null) => /^Apple Pay\*/.test(r ?? '')
      const near = await db<{ id: string; raw: string | null }[]>(
        `transactions?user_id=eq.${USER_ID}&account_id=eq.${account.id}&type=eq.${parsed.direction}&amount=eq.${parsed.amount}&source=eq.auto` +
          `&occurred_at=gte.${encodeURIComponent(minutesAgo(occurredAt, WALLET_TWIN_WINDOW_MIN))}&order=created_at.asc,id.asc&select=id,raw&limit=5`,
      ).catch(() => [] as { id: string; raw: string | null }[])
      const mine = applePay(parsed.text)
      const twins = near.filter(
        (r) =>
          r.id === tx.id ||
          r.raw === parsed.text ||
          (AEON_APP.test(app) && parsed.direction === 'expense') ||
          (parsed.direction === 'expense' && applePay(r.raw) !== mine),
      )
      if (twins.length > 1 && twins[0].id !== tx.id) {
        await db(`transactions?id=eq.${tx.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }).catch(() => {})
        return await log('duplicate', 'Notification sama sampai serentak (disimpan sekali)', { parsed, transaction_id: twins[0].id })
      }
    }
    if (commitment) await markPaid(commitment, parsed.amount, occurredAt, tx.id).catch(() => {})
    const label = parsed.direction === 'income' ? 'Masuk' : 'Keluar'
    const [cat] = await db<{ name: string }[]>(`categories?user_id=eq.${USER_ID}&id=eq.${finalSub ?? finalCategory}&select=name`).catch(() => [])
    // No shop name in the alert (AEON QR): ask for it; tapping opens the entry with the note ready.
    const askName =
      !isWallet && !parsed.counterparty && !commitment && parsed.direction === 'expense' && (/\bQR$/.test(note) || note === account.name.replace(/\s+bank$/i, '').trim())
    await notify((lang) => {
      const ms = lang === 'ms'
      const shown = noteIn(lang, note)
      const catName = catIn(lang, finalSub ?? finalCategory, cat?.name)
      return {
        title: askName
          ? `${shown} ${rm(parsed.amount!)} · ${ms ? 'kedai apa?' : 'which shop?'}`
          : `${parsed.direction === 'income' ? (ms ? 'Masuk' : 'Received') : ms ? 'Keluar' : 'Spent'} ${rm(parsed.amount!)} · ${account.name}`,
        body: commitment
          ? `${commitment.name} ✓ ${commitment.kind === 'bill' ? (ms ? 'ditanda dah bayar' : 'marked paid') : ms ? 'ansuran dibayar' : 'instalment paid'}`
          : foreign
            ? ms
              ? `${foreign.currency} ${foreign.amount.toFixed(2)} ≈ ${rm(parsed.amount!)} (anggaran) · ${shown || catName} · tekan untuk betulkan jumlah`
              : `${foreign.currency} ${foreign.amount.toFixed(2)} ≈ ${rm(parsed.amount!)} (estimate) · ${shown || catName} · tap to fix the amount`
            : askName
              ? ms
                ? 'Tekan untuk taip nama kedai'
                : 'Tap to type the shop name'
              : `${catName}${shown ? ` · ${shown}` : ''}`,
        url: askName ? `/tx?edit=${tx.id}` : '/tx',
        tag: `tx-${tx.id}`,
      }
    })
    return await log('saved', `${label} RM${parsed.amount.toFixed(2)} · ${account.name} · ${finalCategory}${commitment ? ` · ${commitment.name} dibayar` : ''}`, {
      parsed,
      transaction_id: tx.id,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    try {
      await log('error', message)
    } catch {
      /* ignore logging failure */
    }
    return json({ status: 'error', message }, 500)
  }
}
