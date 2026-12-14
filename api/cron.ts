// GET /api/cron — run daily by Vercel Cron (see vercel.json). Posts due recurring entries (e.g. caruman KWSP).
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET (Vercel sends it as "Authorization: Bearer <CRON_SECRET>").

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
  return new Response(JSON.stringify({ ok: true, month, posted }), { headers: { 'Content-Type': 'application/json' } })
}
