// POST /api/statement — reads a bank / e-wallet statement (PDF, photo or CSV text) with Claude
// and returns the transactions in it, so the app can import the ones Sidecash missed.
//
// Body:   { "data": "<base64>", "media_type": "application/pdf" | "image/jpeg" | "image/png" } or { "text": "<csv or pasted text>" }
// Header: Authorization: Bearer <Supabase access token of the logged-in user>
// Env:    ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional STATEMENT_MODEL

export const maxDuration = 60

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY ?? ''
const MODEL = process.env.STATEMENT_MODEL || process.env.SCAN_MODEL || 'claude-haiku-5-5'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

const PROMPT = `This is a Malaysian bank, card or e-wallet statement (CIMB, Maybank, AEON Bank, Touch 'n Go, etc.).
List EVERY transaction in it. Return ONLY one JSON object, no prose:
{
  "bank": string | null,                 // e.g. "CIMB"
  "period": string | null,               // e.g. "1-31 Dec 2026"
  "closing_balance": number | null,
  "transactions": [
    {
      "date": "YYYY-MM-DD",
      "time": "HH:MM" | null,
      "description": string,             // merchant / sender / recipient as printed, short
      "amount": number,                  // always positive, RM
      "direction": "income" | "expense", // money in = income, money out = expense
      "category": string                 // one id: food, groceries, transport, fuel, toll, parking, shopping, bills, rent, bnpl, subscription, health, entertainment, education, gift, travel, salary, bolt, grab, freelance, dividend, other
    }
  ]
}
Rules: skip opening/closing balance lines and totals. Grab payouts = grab, Bolt payouts = bolt, petrol stations = fuel, PLUS/Touch n Go toll = toll.
Transfers to/from the account holder's own other accounts still go in the list (category "other").`

async function verifyUser(token: string): Promise<boolean> {
  if (!token) return false
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } })
  return res.ok
}

export async function POST(request: Request): Promise<Response> {
  if (!ANTHROPIC_KEY) return json({ error: 'ANTHROPIC_API_KEY belum diset di Vercel' }, 500)
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!(await verifyUser(token))) return json({ error: 'unauthorized' }, 401)

  let body: { data?: string; media_type?: string; text?: string }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ error: 'bad json' }, 400)
  }

  let source: Record<string, unknown>
  if (body.text) {
    if (body.text.length > 400_000) return json({ error: 'fail terlalu besar' }, 400)
    source = { type: 'text', text: `Statement:\n${body.text}` }
  } else if (body.data) {
    const data = body.data.replace(/^data:[^,]+,/, '')
    if (data.length > 6_000_000) return json({ error: 'fail terlalu besar (maks ~4MB)' }, 400)
    const mt = body.media_type ?? ''
    if (mt === 'application/pdf') source = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    else if (['image/jpeg', 'image/png', 'image/webp'].includes(mt)) source = { type: 'image', source: { type: 'base64', media_type: mt, data } }
    else return json({ error: 'jenis fail tak disokong' }, 400)
  } else return json({ error: 'tiada fail' }, 400)

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 16000, messages: [{ role: 'user', content: [source, { type: 'text', text: PROMPT }] }] }),
  })
  const data = (await res.json().catch(() => ({}))) as { content?: { text?: string }[]; error?: { message?: string } }
  if (!res.ok) return json({ error: data.error?.message ?? `AI ralat ${res.status}` }, 502)
  const text = (data.content ?? []).map((c) => c.text ?? '').join('')
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return json({ error: 'AI tak dapat baca penyata' }, 422)
  try {
    const out = JSON.parse(match[0]) as { transactions?: unknown[] }
    if (!Array.isArray(out.transactions)) throw new Error('no list')
    return json({ ok: true, result: out })
  } catch {
    return json({ error: 'AI tak dapat baca penyata' }, 422)
  }
}
