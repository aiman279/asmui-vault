// GET /api/cron — run daily at 9am Malaysia time by Vercel Cron (see vercel.json).
// 1) Posts due recurring entries (e.g. caruman KWSP).  2) Sends a push reminder for bills / instalments due soon.
// 3) Sundays: a push asking the user to check every account's balance against the bank apps (/baki).
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET (Vercel sends it as "Authorization: Bearer <CRON_SECRET>"),
//      VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (optional VAPID_SUBJECT) for push.
import { addDays, dueSoon } from './_lib/due.js'
import { sendPush } from './_lib/webpush.js'
import { asLang, type Lang } from './_lib/lang.js'

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const CRON_SECRET = process.env.CRON_SECRET ?? ''

interface Recurring {
  id: string
  user_id: string
  name: string
  type: 'income' | 'expense'
  amount: number
  account_id: string
  category_id: string
  subcategory_id: string | null
  note: string
  day_of_month: number
  last_run_month: string | null
}

async function db<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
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

const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY ?? ''
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY ?? ''
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:sidecash@example.com'
const REMIND_DAYS = 3

function fmtDay(d: string, today: string, lang: Lang): string {
  const ms = lang === 'ms'
  if (d < today) return ms ? 'Lewat' : 'Overdue'
  if (d === today) return ms ? 'Hari ni' : 'Today'
  if (d === addDays(today, 1)) return ms ? 'Esok' : 'Tomorrow'
  return new Date(`${d}T00:00:00Z`).toLocaleDateString(ms ? 'ms-MY' : 'en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; lang?: string | null }
/** Push subscriptions with each device's language (column from migration 013; English without it). */
function loadSubs(): Promise<Sub[]> {
  return db<Sub[]>('push_subscriptions?select=id,user_id,endpoint,p256dh,auth,lang')
    .catch(() => db<Sub[]>('push_subscriptions?select=id,user_id,endpoint,p256dh,auth'))
    .catch(() => [])
}

async function remind(today: string): Promise<{ users: number; sent: number; items: number }> {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return { users: 0, sent: 0, items: 0 }
  const subs = await loadSubs()
  const month = today.slice(0, 7)
  let sent = 0
  let items = 0
  const users = [...new Set(subs.map((s) => s.user_id))]
  for (const uid of users) {
    const [bills, billPays, loans, loanPays] = await Promise.all([
      db<Record<string, unknown>[]>(`bills?user_id=eq.${uid}&active=eq.true&select=*`).catch(() => []),
      db<{ bill_id: string }[]>(`bill_payments?user_id=eq.${uid}&month=eq.${month}&select=bill_id`).catch(() => []),
      db<Record<string, unknown>[]>(`loans?user_id=eq.${uid}&closed=eq.false&select=*`).catch(() => []),
      db<{ loan_id: string }[]>(`loan_payments?user_id=eq.${uid}&month=eq.${month}&select=loan_id`).catch(() => []),
    ])
    const due = dueSoon(today, REMIND_DAYS, bills, new Set(billPays.map((p) => p.bill_id)), loans, new Set(loanPays.map((p) => p.loan_id)))
    if (!due.length) continue
    items += due.length
    const total = due.reduce((s, d) => s + (d.amount ?? 0), 0)
    const messageFor = (lang: Lang) => ({
      title:
        lang === 'ms'
          ? due.length === 1 ? `Bil due: ${due[0].name}` : `${due.length} bil due · RM${total.toFixed(2)}`
          : due.length === 1 ? `Bill due: ${due[0].name}` : `${due.length} bills due · RM${total.toFixed(2)}`,
      body: due.map((d) => `${fmtDay(d.due, today, lang)}: ${d.name}${d.amount != null ? ` RM${d.amount.toFixed(2)}` : ''}`).join(' · '),
      url: '/goals',
      tag: `due-${today}`,
    })
    for (const s of subs.filter((x) => x.user_id === uid)) {
      try {
        const status = await sendPush(s, messageFor(asLang(s.lang)), { publicKey: VAPID_PUBLIC, privateKey: VAPID_PRIVATE, subject: VAPID_SUBJECT })
        if (status === 404 || status === 410) await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
        else if (status < 300) sent++
      } catch {
        /* one bad subscription should not stop the rest */
      }
    }
  }
  return { users: users.length, sent, items }
}

/** Sundays: list each account's balance and ask the user to compare with the bank apps (opens /baki). */
async function balanceCheck(today: string): Promise<{ sent: number } | { skipped: string }> {
  if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 0) return { skipped: 'not Sunday' }
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return { skipped: 'no VAPID keys' }
  const subs = await loadSubs()
  let sent = 0
  for (const uid of [...new Set(subs.map((s) => s.user_id))]) {
    const accs = await db<{ name: string; balance: number }[]>(
      `account_balances?user_id=eq.${uid}&archived=eq.false&in_total=eq.true&select=name,balance&order=sort.asc`,
    ).catch(() => [])
    if (!accs.length) continue
    const list = accs.map((a) => `${a.name} RM${Number(a.balance).toFixed(2)}`).join(' · ')
    const messageFor = (lang: Lang) => ({
      title: lang === 'ms' ? 'Semak baki minggu ni' : "This week's balance check",
      body: lang === 'ms' ? `${list}. Sama dengan app bank?` : `${list}. Same as your bank apps?`,
      url: '/baki',
      tag: `bal-${today}`,
    })
    for (const s of subs.filter((x) => x.user_id === uid)) {
      try {
        const status = await sendPush(s, messageFor(asLang(s.lang)), { publicKey: VAPID_PUBLIC, privateKey: VAPID_PRIVATE, subject: VAPID_SUBJECT })
        if (status === 404 || status === 410) await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
        else if (status < 300) sent++
      } catch {
        /* one bad subscription should not stop the rest */
      }
    }
  }
  return { sent }
}

function myt(): { month: string; day: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  )
  return { month: `${p.year}-${p.month}`, day: Number(p.day) }
}

export async function GET(request: Request): Promise<Response> {
  if (!CRON_SECRET || request.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return new Response('unauthorized', { status: 401 })
  }
  const { month, day } = myt()
  const due = await db<Recurring[]>(`recurring?active=eq.true&day_of_month=lte.${day}&select=*`)
  const posted: string[] = []
  for (const r of due) {
    if (r.last_run_month && r.last_run_month >= month) continue
    const occurred = new Date(`${month}-${String(r.day_of_month).padStart(2, '0')}T09:00:00+08:00`).toISOString()
    await db('transactions', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: r.user_id,
        type: r.type,
        amount: r.amount,
        account_id: r.account_id,
        category_id: r.category_id,
        subcategory_id: r.subcategory_id,
        note: r.note || r.name,
        occurred_at: occurred,
        source: 'auto',
      }),
    })
    await db(`recurring?id=eq.${r.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_run_month: month }),
    })
    posted.push(`${r.name} RM${Number(r.amount).toFixed(2)}`)
  }
  const today = `${month}-${String(day).padStart(2, '0')}`
  const reminders = await remind(today).catch((e: Error) => ({ error: e.message }))
  const balances = await balanceCheck(today).catch((e: Error) => ({ error: e.message }))
  return new Response(JSON.stringify({ ok: true, month, posted, reminders, balances }), { headers: { 'Content-Type': 'application/json' } })
}
