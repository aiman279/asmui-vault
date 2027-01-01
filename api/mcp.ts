// /api/mcp — Sidecash connector (MCP server over Streamable HTTP, JSON responses).
// Lets Claude read and update Sidecash: accounts, entries, transfers, trips, review queue.
//
// Connector URL in Claude:  https://<your-app>/api/mcp?key=<MCP_TOKEN>
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INGEST_USER_ID (the Supabase user id), MCP_TOKEN

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const USER_ID = process.env.INGEST_USER_ID ?? ''
const MCP_TOKEN = process.env.MCP_TOKEN ?? ''

const SERVER_INFO = { name: 'sidecash', version: '1.0.0' }
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05']
const TZ_OFFSET = '+08:00' // Malaysia time

const INSTRUCTIONS = `Sidecash is the user's own money tracker (Malaysia, RM). Dates are Malaysia time, YYYY-MM-DD.
Before add_transaction call list_categories to pick a real category id (and subcategory when one fits) and get_accounts for the account.
Never invent ids. When amount, category or account is unclear, ask the user first. When a tool answers with needs_confirmation, ask the user and only then call again with allow_duplicate or confirm set — never set them on your own.
Moves between the user's own accounts are transfers (add_transfer), not income/expense. delete_* tools remove an entry permanently: confirm with the user first.`

// ───────────────────────── helpers ─────────────────────────

type Row = Record<string, unknown>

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

const uid = () => `user_id=eq.${USER_ID}`
const enc = encodeURIComponent
const r2 = (n: number) => Math.round(n * 100) / 100
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
const isTime = (s: unknown): s is string => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s)

function myDateTime(iso: string): { date: string; time: string } {
  const d = new Date(new Date(iso).getTime() + 8 * 3600_000)
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) }
}
function todayMY(): string {
  return myDateTime(new Date().toISOString()).date
}
function toIso(date?: unknown, time?: unknown): string {
  const d = isDate(date) ? date : todayMY()
  const t = isTime(time) ? time : isDate(date) ? '12:00' : myDateTime(new Date().toISOString()).time
  return new Date(`${d}T${t}:00${TZ_OFFSET}`).toISOString()
}
function dayStart(date: string) {
  return new Date(`${date}T00:00:00${TZ_OFFSET}`).toISOString()
}
function dayEnd(date: string) {
  return new Date(new Date(`${date}T00:00:00${TZ_OFFSET}`).getTime() + 86400_000).toISOString()
}

interface Account {
  id: string
  name: string
  type: string
  opening_balance: number
  archived: boolean
  in_total: boolean
  note?: string
}
interface Category {
  id: string
  name: string
  kind: string
  parent_id: string | null
}

async function accounts(): Promise<Account[]> {
  return db<Account[]>(`accounts?select=id,name,type,opening_balance,archived,in_total,note&${uid()}&order=sort.asc`)
}
// Travel subcategories, so a trip's bookings show as flight / hotel / train in the trip breakdown.
const TRAVEL_SUBS = [
  { id: 'travel_flight', name: 'Tiket flight', sort: 131 },
  { id: 'travel_hotel', name: 'Hotel', sort: 132 },
  { id: 'travel_transport', name: 'Train & pengangkutan', sort: 133 },
  { id: 'travel_activity', name: 'Aktiviti & tiket masuk', sort: 134 },
]
async function categories(): Promise<Category[]> {
  const list = await db<Category[]>(`categories?select=id,name,kind,parent_id&${uid()}&order=sort.asc`)
  const missing = list.some((c) => c.id === 'travel') ? TRAVEL_SUBS.filter((x) => !list.some((c) => c.id === x.id)) : []
  if (!missing.length) return list
  await db('categories', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(missing.map((x) => ({ user_id: USER_ID, id: x.id, name: x.name, kind: 'expense', parent_id: 'travel', sort: x.sort }))),
  })
  return db<Category[]>(`categories?select=id,name,kind,parent_id&${uid()}&order=sort.asc`)
}

/** Resolve an account from an id or a (partial) name. */
async function resolveAccount(ref: unknown): Promise<Account> {
  if (typeof ref !== 'string' || !ref.trim()) throw new Error('account is required')
  const all = await accounts()
  const q = ref.trim().toLowerCase()
  const hit =
    all.find((a) => a.id === ref) ??
    all.find((a) => a.name.toLowerCase() === q) ??
    all.filter((a) => a.name.toLowerCase().includes(q)).at(0)
  if (!hit) throw new Error(`No account matches "${ref}". Accounts: ${all.map((a) => a.name).join(', ')}`)
  return hit
}

async function resolveCategory(cat: unknown, sub: unknown): Promise<{ category_id: string; subcategory_id: string | null }> {
  const all = await categories()
  const find = (ref: unknown) => {
    if (typeof ref !== 'string' || !ref.trim()) return undefined
    const q = ref.trim().toLowerCase()
    return all.find((c) => c.id === ref) ?? all.find((c) => c.name.toLowerCase() === q)
  }
  let c = find(cat)
  let s = find(sub)
  if (!c && !s) throw new Error('Unknown category. Call list_categories and pass a category id.')
  if (c?.parent_id) {
    // A subcategory was passed as the category: use its parent.
    s = c
    c = all.find((x) => x.id === s!.parent_id)
  }
  if (!c && s?.parent_id) c = all.find((x) => x.id === s!.parent_id)
  if (s && s.parent_id !== c!.id) throw new Error(`Subcategory "${s.id}" is not under "${c!.id}".`)
  return { category_id: c!.id, subcategory_id: s?.id ?? null }
}

async function balances(): Promise<Map<string, number>> {
  try {
    const rows = await db<{ id: string; balance: number }[]>(`account_balances?select=id,balance&${uid()}`)
    return new Map(rows.map((r) => [r.id, Number(r.balance)]))
  } catch {
    // Fallback when the view is not readable with the service key.
    const [acc, tx, tr] = await Promise.all([
      accounts(),
      db<{ account_id: string | null; type: string; amount: number }[]>(`transactions?select=account_id,type,amount&${uid()}`),
      db<{ from_account_id: string; to_account_id: string; amount: number }[]>(
        `transfers?select=from_account_id,to_account_id,amount&${uid()}`,
      ),
    ])
    const m = new Map(acc.map((a) => [a.id, Number(a.opening_balance)]))
    for (const t of tx) if (t.account_id && m.has(t.account_id)) m.set(t.account_id, m.get(t.account_id)! + (t.type === 'income' ? 1 : -1) * Number(t.amount))
    for (const t of tr) {
      if (m.has(t.from_account_id)) m.set(t.from_account_id, m.get(t.from_account_id)! - Number(t.amount))
      if (m.has(t.to_account_id)) m.set(t.to_account_id, m.get(t.to_account_id)! + Number(t.amount))
    }
    return m
  }
}

async function shapeTx(rows: Row[]) {
  const [acc, cat] = await Promise.all([accounts(), categories()])
  const an = new Map(acc.map((a) => [a.id, a.name]))
  const cn = new Map(cat.map((c) => [c.id, c.name]))
  return rows.map((t) => {
    const { date, time } = myDateTime(String(t.occurred_at))
    return {
      id: t.id,
      date,
      time,
      type: t.type,
      amount: Number(t.amount),
      account_id: t.account_id,
      account: t.account_id ? an.get(String(t.account_id)) ?? null : null,
      category_id: t.category_id,
      category: cn.get(String(t.category_id)) ?? t.category_id,
      subcategory_id: t.subcategory_id ?? null,
      subcategory: t.subcategory_id ? cn.get(String(t.subcategory_id)) ?? t.subcategory_id : null,
      note: t.note,
      source: t.source,
      excluded: t.exclude_from_reports,
      ...(t.payment_method ? { payment_method: t.payment_method } : {}),
      ...(t.refund_of ? { refund_of: t.refund_of } : {}),
      trip_id: t.trip_id ?? null,
      ...(t.original_currency ? { original_currency: t.original_currency, original_amount: Number(t.original_amount) } : {}),
    }
  })
}

async function shapeTransfers(rows: Row[]) {
  const an = new Map((await accounts()).map((a) => [a.id, a.name]))
  return rows.map((t) => ({
    id: t.id,
    ...myDateTime(String(t.occurred_at)),
    from_account_id: t.from_account_id,
    from: an.get(String(t.from_account_id)),
    to_account_id: t.to_account_id,
    to: an.get(String(t.to_account_id)),
    amount: Number(t.amount),
    note: t.note,
    source: t.source,
  }))
}

function dateFilter(a: Row): string {
  const parts: string[] = []
  if (isDate(a.start_date)) parts.push(`occurred_at=gte.${enc(dayStart(a.start_date))}`)
  if (isDate(a.end_date)) parts.push(`occurred_at=lt.${enc(dayEnd(a.end_date))}`)
  return parts.join('&')
}

// ───────────────────────── tools ─────────────────────────

const S = {
  date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  time: { type: 'string', pattern: '^\\d{2}:\\d{2}$', description: '24h, Malaysia time' },
}

const TOOLS = [
  {
    name: 'get_accounts',
    description: 'Accounts with current balances, total balance (accounts counted in the total) and this month income/spending per account.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_categories',
    description: 'Categories and subcategories (id, name, kind income/expense/both, parent_id). Use the ids in add_transaction.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_transactions',
    description: 'Income and expense entries, newest first, filtered by dates, type, category, account, words in the note, amount range or trip.',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: S.date,
        end_date: S.date,
        type: { type: 'string', enum: ['income', 'expense'] },
        category: { type: 'string', description: 'category or subcategory id' },
        account: { type: 'string', description: 'account id or name' },
        search: { type: 'string', description: 'words in the note' },
        min_amount: { type: 'number' },
        max_amount: { type: 'number' },
        trip_id: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'default 30' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'find_transfers',
    description: "Transfers between the user's own accounts, newest first.",
    inputSchema: {
      type: 'object',
      properties: { start_date: S.date, end_date: S.date, account: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_spending_summary',
    description: 'Totals for a month (or date range): income, spending and net, plus spending and income by category. Excluded entries and accounts kept out of the total (e.g. KWSP) are left out.',
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', pattern: '^\\d{4}-\\d{2}$', description: 'YYYY-MM, default this month' }, start_date: S.date, end_date: S.date },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_transaction',
    description: 'Add an income or expense entry. Checks for a likely duplicate (same type, amount and account within 3 hours) and asks first.',
    inputSchema: {
      type: 'object',
      required: ['type', 'amount', 'account', 'category'],
      properties: {
        type: { type: 'string', enum: ['income', 'expense'] },
        amount: { type: 'number', exclusiveMinimum: 0, description: 'RM' },
        account: { type: 'string', description: 'account id or name' },
        category: { type: 'string', description: 'category id from list_categories' },
        subcategory: { type: 'string' },
        note: { type: 'string', description: 'merchant / sender name, kept as the user gave it' },
        date: S.date,
        time: S.time,
        trip_id: { type: 'string' },
        exclude_from_reports: { type: 'boolean' },
        refund_of: { type: 'string', description: 'for income that refunds an earlier expense: that expense id (counted off spending, not as income)' },
        payment_method: { type: 'string', enum: ['cash', 'qr', 'card', 'transfer'] },
        allow_duplicate: { type: 'boolean', description: 'only after the user confirms a flagged duplicate' },
      },
    },
  },
  {
    name: 'update_transaction',
    description: 'Change an entry: amount, account, category, subcategory, note, date/time, type, trip or excluded flag. Pass only what changes.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        type: { type: 'string', enum: ['income', 'expense'] },
        amount: { type: 'number', exclusiveMinimum: 0 },
        account: { type: 'string' },
        category: { type: 'string' },
        subcategory: { type: 'string', description: 'empty string clears it' },
        note: { type: 'string' },
        date: S.date,
        time: S.time,
        trip_id: { type: 'string', description: 'empty string unlinks the trip' },
        exclude_from_reports: { type: 'boolean' },
        refund_of: { type: 'string', description: 'expense id this income refunds; empty string clears it' },
      },
    },
  },
  {
    name: 'delete_transaction',
    description: 'Permanently delete an entry. Ask the user first, then call with confirm true.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, confirm: { type: 'boolean' } } },
    annotations: { destructiveHint: true },
  },
  {
    name: 'add_transfer',
    description: "Record money moving between two of the user's own accounts (e.g. TNG → AEON). Checks for a likely duplicate first.",
    inputSchema: {
      type: 'object',
      required: ['from_account', 'to_account', 'amount'],
      properties: {
        from_account: { type: 'string' },
        to_account: { type: 'string' },
        amount: { type: 'number', exclusiveMinimum: 0 },
        note: { type: 'string' },
        date: S.date,
        time: S.time,
        allow_duplicate: { type: 'boolean' },
      },
    },
  },
  {
    name: 'delete_transfer',
    description: 'Permanently delete a transfer. Ask the user first, then call with confirm true.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, confirm: { type: 'boolean' } } },
    annotations: { destructiveHint: true },
  },
  {
    name: 'convert_to_transfer',
    description: "Turn an income/expense entry that was really a move between the user's own accounts into a transfer (deletes the entry, adds the transfer).",
    inputSchema: {
      type: 'object',
      required: ['id', 'other_account'],
      properties: { id: { type: 'string' }, other_account: { type: 'string', description: 'the other side of the move' } },
    },
  },
  {
    name: 'get_trips',
    description: 'Trips with dates, budget, currency, rate and net cost (expenses minus money paid back).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_review_queue',
    description: 'Bank notifications the auto-logger could not file on its own (status review), plus the latest log lines.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'resolve_review',
    description: 'Mark a review-queue notification as handled (after recording it with add_transaction / add_transfer, or to ignore it).',
    inputSchema: {
      type: 'object',
      required: ['log_id'],
      properties: { log_id: { type: 'string' }, ignore: { type: 'boolean', description: 'true = ignored, not recorded' } },
    },
  },
  {
    name: 'get_goals',
    description: 'Goals page: monthly budgets (limit, spent this month, left), bills & subscriptions (due day, paid this month), savings goals (target, saved), loans & BNPL (owed, instalments, next due) and who owes who.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'adjust_balance',
    description: "Set an account to the balance the user sees in their bank app: adds one adjustment entry for the difference, kept out of reports. Prefer finding the missing entries first; ask before using this.",
    inputSchema: { type: 'object', required: ['account', 'actual_balance'], properties: { account: { type: 'string' }, actual_balance: { type: 'number' } } },
  },
  {
    name: 'update_bill',
    description: 'Change a bill or subscription on the Goals page: due day, amount (null = varies), name, account, category, or stop it (active false).',
    inputSchema: {
      type: 'object',
      required: ['bill'],
      properties: {
        bill: { type: 'string', description: 'bill name or id' },
        due_day: { type: 'integer', minimum: 1, maximum: 31 },
        amount: { type: ['number', 'null'] },
        name: { type: 'string' },
        account: { type: 'string' },
        category: { type: 'string' },
        active: { type: 'boolean' },
        paid_amount: { type: 'number', exclusiveMinimum: 0, description: "correct the amount recorded as paid for a month (fixes the Goals 'paid' figure; moves no money)" },
        paid_month: { type: 'string', pattern: '^\\d{4}-\\d{2}$', description: 'month for paid_amount, YYYY-MM (default this month)' },
      },
    },
  },
  {
    name: 'add_bill',
    description: 'Add a bill or subscription to the Goals page so each month shows whether it is paid. Moves no money; use pay_bill (already_recorded true) to tick a month already paid.',
    inputSchema: {
      type: 'object',
      required: ['name', 'due_day'],
      properties: {
        name: { type: 'string' },
        kind: { type: 'string', enum: ['bill', 'subscription'] },
        amount: { type: ['number', 'null'], description: 'monthly amount; null = varies' },
        due_day: { type: 'integer', minimum: 1, maximum: 31 },
        account: { type: 'string' },
        category: { type: 'string', description: 'category id (default bills / subscription)' },
      },
    },
  },
  {
    name: 'update_loan',
    description: 'Change a loan / BNPL on the Goals page: monthly payment, due day, first due date, tenure (months), paid count, or close it. Moves no money.',
    inputSchema: {
      type: 'object',
      required: ['loan'],
      properties: {
        loan: { type: 'string', description: 'loan name or id' },
        monthly_payment: { type: 'number', minimum: 0 },
        due_day: { type: 'integer', minimum: 1, maximum: 31 },
        first_due: S.date,
        tenure_months: { type: ['integer', 'null'], minimum: 1 },
        paid_count: { type: 'integer', minimum: 0 },
        closed: { type: 'boolean' },
      },
    },
  },
  {
    name: 'pay_bill',
    description: 'Pay a bill or subscription from the Goals page: records the expense from an account and marks the bill paid for that month. Get the bill name from get_goals.',
    inputSchema: {
      type: 'object',
      required: ['bill'],
      properties: {
        bill: { type: 'string', description: 'bill name or id' },
        amount: { type: 'number', exclusiveMinimum: 0, description: 'defaults to the bill amount' },
        account: { type: 'string', description: 'account it was paid from; defaults to the bill account' },
        date: S.date,
        already_recorded: { type: 'boolean', description: 'true = only mark paid, the expense entry already exists' },
        allow_duplicate: { type: 'boolean', description: 'only after the user confirms paying a bill already marked paid this month' },
      },
    },
  },
  {
    name: 'pay_loan',
    description:
      "Pay a loan / BNPL instalment: marks one instalment paid (or lowers a running balance). If that month already has an expense of the same amount naming the loan, it is linked instead of adding another; otherwise the expense is recorded.",
    inputSchema: {
      type: 'object',
      required: ['loan'],
      properties: {
        loan: { type: 'string', description: 'loan name or id' },
        amount: { type: 'number', exclusiveMinimum: 0, description: 'defaults to the monthly payment' },
        account: { type: 'string' },
        date: S.date,
        already_recorded: { type: 'boolean', description: 'true = only mark paid, never add an expense; false = always add a new expense' },
        allow_duplicate: { type: 'boolean', description: 'only after the user confirms paying again in a month already marked paid' },
      },
    },
  },
  {
    name: 'add_to_goal',
    description: 'Put money into (positive) or take it out of (negative) a savings goal. Goals that follow an account balance change through transfers instead.',
    inputSchema: { type: 'object', required: ['goal', 'amount'], properties: { goal: { type: 'string' }, amount: { type: 'number' }, note: { type: 'string' } } },
  },
  {
    name: 'add_iou',
    description: 'Record who owes who. direction owed_to_me = they owe the user; i_owe = the user owes them. Pass account only when money actually moved now (balance changes, kept out of reports).',
    inputSchema: {
      type: 'object',
      required: ['person', 'direction', 'amount'],
      properties: {
        person: { type: 'string' },
        direction: { type: 'string', enum: ['owed_to_me', 'i_owe'] },
        amount: { type: 'number', exclusiveMinimum: 0 },
        description: { type: 'string' },
        account: { type: 'string' },
      },
    },
  },
  {
    name: 'get_saving_plans',
    description: 'Monthly saving plans on the Goals page (e.g. ASB, Bank): each month with its target, what was saved (null = not ticked) and whether it is done, part, missed or upcoming.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_saving_months',
    description:
      'Add months to a saving plan or change their targets. Each entry: month YYYY-MM and target in RM; a month the plan already has gets the new target (its tick is kept). target 0 removes the month from the plan; a plan left with no months is removed. Optional saved (RM, or null) corrects or clears what was saved that month.',
    inputSchema: {
      type: 'object',
      required: ['plan', 'months'],
      properties: {
        plan: { type: 'string', description: 'plan name or id' },
        months: {
          type: 'array',
          minItems: 1,
          maxItems: 36,
          items: { type: 'object', required: ['month', 'target'], properties: { month: { type: 'string', pattern: '^\\d{4}-\\d{2}$' }, target: { type: 'number', minimum: 0 } } },
        },
      },
    },
  },
  {
    name: 'settle_iou',
    description: "Settle part or all of what is open with a person (oldest first). Pass account when money moved, so the balance stays right (kept out of reports).",
    inputSchema: {
      type: 'object',
      required: ['person', 'direction', 'amount'],
      properties: {
        person: { type: 'string' },
        direction: { type: 'string', enum: ['owed_to_me', 'i_owe'] },
        amount: { type: 'number', exclusiveMinimum: 0 },
        account: { type: 'string' },
      },
    },
  },
]

async function monthIncomeSpending(): Promise<Map<string, { income: number; spending: number }>> {
  const now = todayMY()
  const from = dayStart(`${now.slice(0, 7)}-01`)
  const [y, mo] = now.slice(0, 7).split('-').map(Number)
  const to = dayStart(mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`)
  // Upper bound too: an entry dated next month (an instalment paid early) is next month's.
  const rows = await db<{ account_id: string | null; type: string; amount: number; exclude_from_reports: boolean }[]>(
    `transactions?select=account_id,type,amount,exclude_from_reports&${uid()}&occurred_at=gte.${enc(from)}&occurred_at=lt.${enc(to)}`,
  )
  const m = new Map<string, { income: number; spending: number }>()
  for (const r of rows) {
    if (!r.account_id || r.exclude_from_reports) continue
    const v = m.get(r.account_id) ?? { income: 0, spending: 0 }
    if (r.type === 'income') v.income += Number(r.amount)
    else v.spending += Number(r.amount)
    m.set(r.account_id, v)
  }
  return m
}

async function callTool(name: string, a: Row): Promise<unknown> {
  switch (name) {
    case 'get_accounts': {
      const [acc, bal, mon] = await Promise.all([accounts(), balances(), monthIncomeSpending()])
      const list = acc
        .filter((x) => !x.archived)
        .map((x) => ({
          id: x.id,
          name: x.name,
          type: x.type,
          balance: r2(bal.get(x.id) ?? 0),
          in_total: x.in_total !== false,
          this_month_income: r2(mon.get(x.id)?.income ?? 0),
          this_month_spending: r2(mon.get(x.id)?.spending ?? 0),
          ...(x.note ? { note: x.note } : {}),
        }))
      return { currency: 'MYR', total_balance: r2(list.filter((x) => x.in_total).reduce((s, x) => s + x.balance, 0)), accounts: list }
    }

    case 'list_categories': {
      return { categories: await categories() }
    }

    case 'find_transactions': {
      const limit = Math.min(Number(a.limit) || 30, 200)
      const q = [`select=*`, uid(), dateFilter(a), `order=occurred_at.desc`, `limit=${limit + 1}`]
      if (a.type === 'income' || a.type === 'expense') q.push(`type=eq.${a.type}`)
      if (typeof a.category === 'string' && a.category) q.push(`or=(category_id.eq.${enc(a.category)},subcategory_id.eq.${enc(a.category)})`)
      if (a.account) q.push(`account_id=eq.${(await resolveAccount(a.account)).id}`)
      if (typeof a.search === 'string' && a.search.trim()) q.push(`note=ilike.${enc(`*${a.search.trim()}*`)}`)
      if (typeof a.min_amount === 'number') q.push(`amount=gte.${a.min_amount}`)
      if (typeof a.max_amount === 'number') q.push(`amount=lte.${a.max_amount}`)
      if (typeof a.trip_id === 'string' && a.trip_id) q.push(`trip_id=eq.${enc(a.trip_id)}`)
      const rows = await db<Row[]>(`transactions?${q.filter(Boolean).join('&')}`)
      return { currency: 'MYR', count: Math.min(rows.length, limit), has_more: rows.length > limit, transactions: await shapeTx(rows.slice(0, limit)) }
    }

    case 'find_transfers': {
      const limit = Math.min(Number(a.limit) || 30, 200)
      const q = [`select=*`, uid(), dateFilter(a), `order=occurred_at.desc`, `limit=${limit + 1}`]
      if (a.account) {
        const id = (await resolveAccount(a.account)).id
        q.push(`or=(from_account_id.eq.${id},to_account_id.eq.${id})`)
      }
      const rows = await db<Row[]>(`transfers?${q.filter(Boolean).join('&')}`)
      return { count: Math.min(rows.length, limit), has_more: rows.length > limit, transfers: await shapeTransfers(rows.slice(0, limit)) }
    }

    case 'get_spending_summary': {
      let start = isDate(a.start_date) ? a.start_date : undefined
      let end = isDate(a.end_date) ? a.end_date : undefined
      if (!start) {
        const m = typeof a.month === 'string' && /^\d{4}-\d{2}$/.test(a.month) ? a.month : todayMY().slice(0, 7)
        start = `${m}-01`
        const [y, mo] = m.split('-').map(Number)
        end = end ?? new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
      }
      end = end ?? todayMY()
      const [rows, acc, cat] = await Promise.all([
        db<Row[]>(`transactions?select=type,amount,account_id,category_id,subcategory_id,exclude_from_reports&${uid()}&${dateFilter({ start_date: start, end_date: end })}`),
        accounts(),
        categories(),
      ])
      const off = new Set(acc.filter((x) => x.in_total === false).map((x) => x.id))
      const cn = new Map(cat.map((c) => [c.id, c.name]))
      let income = 0
      let spending = 0
      const byCat = { expense: new Map<string, number>(), income: new Map<string, number>() }
      for (const t of rows) {
        if (t.exclude_from_reports || (t.account_id && off.has(String(t.account_id)))) continue
        const amt = Number(t.amount)
        const key = String(t.subcategory_id ?? t.category_id)
        if (t.type === 'income') income += amt
        else spending += amt
        const m = byCat[t.type === 'income' ? 'income' : 'expense']
        m.set(key, (m.get(key) ?? 0) + amt)
      }
      const list = (m: Map<string, number>) =>
        [...m.entries()].map(([id, v]) => ({ id, name: cn.get(id) ?? id, amount: r2(v) })).sort((x, y) => y.amount - x.amount)
      return { currency: 'MYR', start_date: start, end_date: end, income: r2(income), spending: r2(spending), net: r2(income - spending), spending_by_category: list(byCat.expense), income_by_category: list(byCat.income) }
    }

    case 'add_transaction': {
      if (a.type !== 'income' && a.type !== 'expense') throw new Error('type must be income or expense')
      const amount = r2(Number(a.amount))
      if (!(amount > 0)) throw new Error('amount must be more than 0')
      const account = await resolveAccount(a.account)
      const { category_id, subcategory_id } = await resolveCategory(a.category, a.subcategory)
      const occurred_at = toIso(a.date, a.time)
      if (!a.allow_duplicate) {
        const t = new Date(occurred_at).getTime()
        const dup = await db<Row[]>(
          `transactions?select=*&${uid()}&type=eq.${a.type}&amount=eq.${amount}&account_id=eq.${account.id}` +
            `&occurred_at=gte.${enc(new Date(t - 3 * 3600_000).toISOString())}&occurred_at=lte.${enc(new Date(t + 3 * 3600_000).toISOString())}&limit=3`,
        )
        if (dup.length)
          return {
            needs_confirmation: `Looks like a duplicate: ${a.type} RM${amount} in ${account.name} is already recorded near that time. Ask the user; if it really is a second one, call again with allow_duplicate true.`,
            existing: await shapeTx(dup),
          }
      }
      const [row] = await db<Row[]>('transactions', {
        method: 'POST',
        body: JSON.stringify({
          user_id: USER_ID,
          type: a.type,
          amount,
          account_id: account.id,
          category_id,
          subcategory_id,
          note: typeof a.note === 'string' ? a.note.trim() : '',
          occurred_at,
          exclude_from_reports: a.exclude_from_reports === true,
          source: 'ai',
          ...(typeof a.trip_id === 'string' && a.trip_id ? { trip_id: a.trip_id } : {}),
          ...(a.type === 'income' && typeof a.refund_of === 'string' && a.refund_of ? { refund_of: a.refund_of } : {}),
          ...(['cash', 'qr', 'card', 'transfer'].includes(String(a.payment_method)) ? { payment_method: a.payment_method } : {}),
        }),
      })
      const bal = await balances()
      return { saved: (await shapeTx([row]))[0], account_balance_now: r2(bal.get(account.id) ?? 0) }
    }

    case 'update_transaction': {
      if (typeof a.id !== 'string') throw new Error('id is required')
      const [cur] = await db<Row[]>(`transactions?select=*&${uid()}&id=eq.${enc(a.id)}`)
      if (!cur) throw new Error('Entry not found')
      const patch: Row = {}
      if (a.type === 'income' || a.type === 'expense') patch.type = a.type
      if (typeof a.amount === 'number') patch.amount = r2(a.amount)
      if (a.account) patch.account_id = (await resolveAccount(a.account)).id
      if (a.category || typeof a.subcategory === 'string') {
        if (a.subcategory === '') {
          patch.category_id = a.category ? (await resolveCategory(a.category, undefined)).category_id : cur.category_id
          patch.subcategory_id = null
        } else Object.assign(patch, await resolveCategory(a.category ?? cur.category_id, a.subcategory))
      }
      if (typeof a.note === 'string') patch.note = a.note
      if (isDate(a.date) || isTime(a.time)) {
        const now = myDateTime(String(cur.occurred_at))
        patch.occurred_at = toIso(isDate(a.date) ? a.date : now.date, isTime(a.time) ? a.time : now.time)
      }
      if (typeof a.trip_id === 'string') patch.trip_id = a.trip_id || null
      if (typeof a.exclude_from_reports === 'boolean') patch.exclude_from_reports = a.exclude_from_reports
      if (typeof a.refund_of === 'string') patch.refund_of = a.refund_of || null
      if (!Object.keys(patch).length) throw new Error('Nothing to change')
      const [row] = await db<Row[]>(`transactions?${uid()}&id=eq.${enc(a.id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
      // Moved to another month (an instalment paid early, dated for the month it covers): the linked payment follows.
      if (patch.occurred_at !== undefined) {
        const month = myDateTime(String(row.occurred_at)).date.slice(0, 7)
        for (const table of ['bill_payments', 'loan_payments'])
          await db(`${table}?${uid()}&transaction_id=eq.${enc(a.id)}`, { method: 'PATCH', body: JSON.stringify({ month }) }).catch(() => null)
      }
      // A bill payment linked to this entry keeps the same amount (Goals shows it as "paid").
      if (patch.amount !== undefined && Number(patch.amount) !== Number(cur.amount)) {
        const linked = await db<Row[]>(`bill_payments?${uid()}&transaction_id=eq.${enc(a.id)}`, { method: 'PATCH', body: JSON.stringify({ amount: patch.amount }) }).catch(() => [] as Row[])
        // Imported entries carry the bill in their note ("Bill: Progress interest (2026-12)") but no link: link them now.
        const m = !linked.length ? String(row.note ?? '').match(/Bill:\s*(.+?)\s*\((\d{4}-\d{2})\)/) : null
        if (m) {
          const [bill] = await db<Row[]>(`bills?select=id&${uid()}&name=eq.${enc(m[1])}`).catch(() => [] as Row[])
          if (bill) {
            await db(`bill_payments?${uid()}&bill_id=eq.${bill.id}&month=eq.${m[2]}&transaction_id=is.null`, {
              method: 'PATCH',
              body: JSON.stringify({ amount: patch.amount, transaction_id: row.id }),
            }).catch(() => null)
          }
        }
      }
      return { updated: (await shapeTx([row]))[0], before: (await shapeTx([cur]))[0] }
    }

    case 'delete_transaction':
    case 'delete_transfer': {
      const table = name === 'delete_transaction' ? 'transactions' : 'transfers'
      if (typeof a.id !== 'string') throw new Error('id is required')
      const [cur] = await db<Row[]>(`${table}?select=*&${uid()}&id=eq.${enc(a.id)}`)
      if (!cur) throw new Error('Not found')
      const shaped = table === 'transactions' ? (await shapeTx([cur]))[0] : (await shapeTransfers([cur]))[0]
      if (a.confirm !== true) return { needs_confirmation: 'This permanently deletes the record below. Ask the user, then call again with confirm true.', record: shaped }
      await db(`${table}?${uid()}&id=eq.${enc(a.id)}`, { method: 'DELETE' })
      return { deleted: shaped }
    }

    case 'add_transfer': {
      const from = await resolveAccount(a.from_account)
      const to = await resolveAccount(a.to_account)
      if (from.id === to.id) throw new Error('from_account and to_account must be different')
      const amount = r2(Number(a.amount))
      if (!(amount > 0)) throw new Error('amount must be more than 0')
      const occurred_at = toIso(a.date, a.time)
      if (!a.allow_duplicate) {
        const t = new Date(occurred_at).getTime()
        const dup = await db<Row[]>(
          `transfers?select=*&${uid()}&amount=eq.${amount}&from_account_id=eq.${from.id}&to_account_id=eq.${to.id}` +
            `&occurred_at=gte.${enc(new Date(t - 3 * 3600_000).toISOString())}&occurred_at=lte.${enc(new Date(t + 3 * 3600_000).toISOString())}&limit=3`,
        )
        if (dup.length)
          return { needs_confirmation: `A transfer of RM${amount} ${from.name} → ${to.name} is already recorded near that time. Ask the user before adding another (allow_duplicate true).`, existing: await shapeTransfers(dup) }
      }
      const [row] = await db<Row[]>('transfers', {
        method: 'POST',
        body: JSON.stringify({ user_id: USER_ID, from_account_id: from.id, to_account_id: to.id, amount, occurred_at, note: typeof a.note === 'string' ? a.note.trim() : '', source: 'ai' }),
      })
      const bal = await balances()
      return { saved: (await shapeTransfers([row]))[0], balances_now: { [from.name]: r2(bal.get(from.id) ?? 0), [to.name]: r2(bal.get(to.id) ?? 0) } }
    }

    case 'convert_to_transfer': {
      if (typeof a.id !== 'string') throw new Error('id is required')
      const [tx] = await db<Row[]>(`transactions?select=*&${uid()}&id=eq.${enc(a.id)}`)
      if (!tx) throw new Error('Entry not found')
      if (!tx.account_id) throw new Error('This entry has no account')
      const other = await resolveAccount(a.other_account)
      const fromId = tx.type === 'expense' ? String(tx.account_id) : other.id
      const toId = tx.type === 'expense' ? other.id : String(tx.account_id)
      if (fromId === toId) throw new Error('The other account must be different')
      const [row] = await db<Row[]>('transfers', {
        method: 'POST',
        body: JSON.stringify({ user_id: USER_ID, from_account_id: fromId, to_account_id: toId, amount: tx.amount, occurred_at: tx.occurred_at, note: tx.note, source: 'ai' }),
      })
      await db(`transactions?${uid()}&id=eq.${enc(a.id)}`, { method: 'DELETE' })
      return { transfer: (await shapeTransfers([row]))[0], removed_entry: (await shapeTx([tx]))[0] }
    }

    case 'get_trips': {
      const trips = await db<Row[]>(`trips?select=*&${uid()}&order=start_date.desc`).catch(() => [] as Row[])
      const out = []
      for (const t of trips) {
        const txs = await db<{ type: string; amount: number; exclude_from_reports: boolean }[]>(
          `transactions?select=type,amount,exclude_from_reports&${uid()}&trip_id=eq.${t.id}`,
        )
        let spent = 0
        let back = 0
        for (const x of txs) if (!x.exclude_from_reports) x.type === 'income' ? (back += Number(x.amount)) : (spent += Number(x.amount))
        out.push({ ...t, budget: t.budget == null ? null : Number(t.budget), rate: t.rate == null ? null : Number(t.rate), spent: r2(spent), paid_back: r2(back), net_cost: r2(spent - back), entries: txs.length })
      }
      return { trips: out }
    }

    case 'get_goals': {
      const month = todayMY().slice(0, 7)
      const from = dayStart(`${month}-01`)
      const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d)
      const [budgets, spend, bills, billPays, goals, entries, loans, people, ious, cat] = await Promise.all([
        safe(db<Row[]>(`budgets?select=*&${uid()}`), []),
        db<Row[]>(`transactions?select=category_id,subcategory_id,amount&${uid()}&type=eq.expense&exclude_from_reports=eq.false&occurred_at=gte.${enc(from)}`),
        safe(db<Row[]>(`bills?select=*&${uid()}&active=eq.true&order=due_day.asc`), []),
        safe(db<Row[]>(`bill_payments?select=bill_id,amount&${uid()}&month=eq.${month}`), []),
        safe(db<Row[]>(`goals?select=*&${uid()}&closed=eq.false`), []),
        safe(db<Row[]>(`goal_entries?select=goal_id,amount&${uid()}`), []),
        safe(db<Row[]>(`loans?select=*&${uid()}&closed=eq.false`), []),
        safe(db<Row[]>(`people?select=id,name&${uid()}`), []),
        safe(db<Row[]>(`ious?select=*&${uid()}&amount_left=gt.0`), []),
        categories(),
      ])
      const cn = new Map(cat.map((c) => [c.id, c.name]))
      const spentOn = (c: string) => r2(spend.filter((x) => x.category_id === c || x.subcategory_id === c).reduce((s2, x) => s2 + Number(x.amount), 0))
      const pn = new Map(people.map((p) => [String(p.id), String(p.name)]))
      return {
        month,
        budgets: budgets.map((b) => ({ name: b.name, category: cn.get(String(b.category_id)) ?? b.category_id, limit: Number(b.amount), spent: spentOn(String(b.category_id)), left: r2(Number(b.amount) - spentOn(String(b.category_id))) })),
        bills: bills.map((b) => ({ name: b.name, kind: b.kind, amount: b.amount == null ? null : Number(b.amount), cycle: b.cycle, due_day: b.due_day, paid_this_month: billPays.find((p) => p.bill_id === b.id)?.amount ?? null })),
        savings_goals: goals.map((g) => ({ name: g.name, target: Number(g.target), saved: r2(entries.filter((e) => e.goal_id === g.id).reduce((s2, e) => s2 + Number(e.amount), 0)), deadline: g.deadline })),
        loans: loans.map((l) => ({
          name: l.name,
          kind: l.kind,
          owed: l.tenure_months != null ? r2(Number(l.monthly_payment) * Math.max(0, Number(l.tenure_months) - Number(l.paid_count))) : Number(l.running_balance ?? 0),
          monthly_payment: Number(l.monthly_payment),
          instalments: l.tenure_months != null ? `${l.paid_count} of ${l.tenure_months} paid` : 'running balance',
          due_day: l.due_day,
        })),
        who_owes_who: ious.map((r) => ({ person: pn.get(String(r.person_id)), direction: r.direction, left: Number(r.amount_left), description: r.description, date: r.occurred_on })),
      }
    }

    case 'adjust_balance': {
      const acc = await resolveAccount(a.account)
      const actual = Number(a.actual_balance)
      if (!Number.isFinite(actual)) throw new Error('actual_balance is required')
      const before = r2((await balances()).get(acc.id) ?? 0)
      const diff = r2(actual - before)
      if (!diff) return { account: acc.name, balance: before, adjusted: 0 }
      await db('transactions', {
        method: 'POST',
        body: JSON.stringify({ user_id: USER_ID, type: diff > 0 ? 'income' : 'expense', amount: Math.abs(diff), account_id: acc.id, category_id: 'other', note: 'Pelarasan baki', occurred_at: new Date().toISOString(), exclude_from_reports: true, source: 'ai' }),
      })
      return { account: acc.name, before, after: actual, adjusted: diff }
    }

    case 'add_bill': {
      const name = String(a.name ?? '').trim()
      if (!name) throw new Error('name is required')
      const existing = await db<Row[]>(`bills?select=id,name&${uid()}`)
      if (existing.some((x) => String(x.name).toLowerCase() === name.toLowerCase())) throw new Error(`${name} is already a bill. Use update_bill.`)
      const kind = a.kind === 'subscription' ? 'subscription' : 'bill'
      const row: Row = {
        user_id: USER_ID,
        name,
        kind,
        amount: typeof a.amount === 'number' ? r2(a.amount) : null,
        due_day: Number(a.due_day),
        category_id: a.category ? (await resolveCategory(String(a.category), undefined)).category_id : kind === 'subscription' ? 'subscription' : 'bills',
      }
      if (a.account) row.account_id = (await resolveAccount(a.account)).id
      const [bill] = await db<Row[]>('bills', { method: 'POST', body: JSON.stringify(row) })
      return { added: bill.name, kind: bill.kind, amount: bill.amount == null ? null : Number(bill.amount), due_day: bill.due_day }
    }

    case 'update_loan': {
      const ref = String(a.loan ?? '').trim().toLowerCase()
      const list = await db<Row[]>(`loans?select=*&${uid()}`)
      const loan = list.find((x) => x.id === a.loan) ?? list.find((x) => String(x.name).toLowerCase() === ref) ?? list.find((x) => String(x.name).toLowerCase().includes(ref))
      if (!loan) throw new Error(`Loan not found. Loans: ${list.map((x) => x.name).join(', ')}`)
      const patch: Row = {}
      if (typeof a.monthly_payment === 'number') patch.monthly_payment = r2(a.monthly_payment)
      if (Number.isInteger(a.due_day)) patch.due_day = a.due_day
      if (typeof a.first_due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.first_due)) patch.first_due = a.first_due
      if (a.tenure_months === null || Number.isInteger(a.tenure_months)) patch.tenure_months = a.tenure_months
      if (Number.isInteger(a.paid_count)) patch.paid_count = a.paid_count
      if (typeof a.closed === 'boolean') patch.closed = a.closed
      if (!Object.keys(patch).length) throw new Error('Nothing to change')
      const [row] = await db<Row[]>(`loans?id=eq.${loan.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
      return {
        updated: row.name,
        monthly_payment: Number(row.monthly_payment),
        due_day: row.due_day,
        first_due: row.first_due,
        tenure_months: row.tenure_months,
        paid_count: row.paid_count,
      }
    }

    case 'update_bill': {
      const ref = String(a.bill ?? '').trim().toLowerCase()
      const list = await db<Row[]>(`bills?select=*&${uid()}`)
      const bill = list.find((x) => x.id === a.bill) ?? list.find((x) => String(x.name).toLowerCase() === ref) ?? list.find((x) => String(x.name).toLowerCase().includes(ref))
      if (!bill) throw new Error(`Bill not found. Bills: ${list.map((x) => x.name).join(', ')}`)
      const patch: Row = {}
      if (Number.isInteger(a.due_day)) patch.due_day = a.due_day
      if (a.amount === null || typeof a.amount === 'number') patch.amount = a.amount === null ? null : r2(Number(a.amount))
      if (typeof a.name === 'string' && a.name.trim()) patch.name = a.name.trim()
      if (a.account) patch.account_id = (await resolveAccount(a.account)).id
      if (typeof a.category === 'string' && a.category) patch.category_id = (await resolveCategory(a.category, undefined)).category_id
      if (typeof a.active === 'boolean') patch.active = a.active
      let paid: Row | null = null
      if (typeof a.paid_amount === 'number' && a.paid_amount > 0) {
        const month = typeof a.paid_month === 'string' && /^\d{4}-\d{2}$/.test(a.paid_month) ? a.paid_month : todayMY().slice(0, 7)
        const rows = await db<Row[]>(`bill_payments?${uid()}&bill_id=eq.${bill.id}&month=eq.${month}`, {
          method: 'PATCH',
          body: JSON.stringify({ amount: r2(a.paid_amount) }),
        })
        if (!rows.length) throw new Error(`${bill.name} has no payment recorded for ${month}. Use pay_bill to record one.`)
        paid = { month, amount: Number(rows[0].amount) }
      }
      if (!Object.keys(patch).length && !paid) throw new Error('Nothing to change')
      const [row] = Object.keys(patch).length
        ? await db<Row[]>(`bills?id=eq.${bill.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
        : [bill]
      return { updated: row.name, due_day: row.due_day, amount: row.amount == null ? null : Number(row.amount), active: row.active, ...(paid ? { paid } : {}) }
    }

    case 'pay_bill':
    case 'pay_loan': {
      const isBill = name === 'pay_bill'
      const ref = String((isBill ? a.bill : a.loan) ?? '').trim()
      if (!ref) throw new Error(isBill ? 'bill is required' : 'loan is required')
      const table = isBill ? 'bills' : 'loans'
      const list = await db<Row[]>(`${table}?select=*&${uid()}&${isBill ? 'active=eq.true' : 'closed=eq.false'}`)
      const item = list.find((x) => x.id === ref) ?? list.find((x) => String(x.name).toLowerCase() === ref.toLowerCase()) ?? list.find((x) => String(x.name).toLowerCase().includes(ref.toLowerCase()))
      if (!item) throw new Error(`Not found. Options: ${list.map((x) => x.name).join(', ')}`)
      const amount = r2(Number(a.amount ?? (isBill ? item.amount : item.monthly_payment)))
      if (!(amount > 0)) throw new Error('amount is required (this one varies)')
      const month = (isDate(a.date) ? a.date : todayMY()).slice(0, 7)
      const already = await db<Row[]>(`${isBill ? 'bill_payments' : 'loan_payments'}?select=id&${uid()}&${isBill ? 'bill_id' : 'loan_id'}=eq.${item.id}&month=eq.${month}`)
      if (already.length && !a.allow_duplicate) return { needs_confirmation: `${item.name} is already marked paid for ${month}. Ask the user before paying again.` }
      let txId: string | null = null
      let createdTx = false
      let accountName: string | null = null
      // The month's payment may already be an entry (imported, or typed in the app): link it instead of adding another.
      if (!isBill && a.already_recorded !== false) {
        const [y, mo] = month.split('-').map(Number)
        const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
        const found = await db<Row[]>(
          `transactions?select=id,note,account_id&${uid()}&type=eq.expense&amount=eq.${amount}` +
            `&occurred_at=gte.${enc(dayStart(`${month}-01`))}&occurred_at=lt.${enc(dayStart(`${next}-01`))}`,
        )
        const taken = new Set((await db<Row[]>(`loan_payments?select=transaction_id&${uid()}&transaction_id=not.is.null`)).map((r) => r.transaction_id))
        const hit = found.find((x) => !taken.has(x.id) && String(x.note ?? '').toLowerCase().includes(String(item.name).toLowerCase()))
        if (hit) {
          txId = String(hit.id)
          accountName = (await accounts()).find((x) => x.id === hit.account_id)?.name ?? null
        }
      }
      if (!txId && !(a.already_recorded === true)) {
        const acc = a.account ? await resolveAccount(a.account) : item.account_id ? (await accounts()).find((x) => x.id === item.account_id) : undefined
        accountName = acc?.name ?? null
        const [tx] = await db<Row[]>('transactions', {
          method: 'POST',
          body: JSON.stringify({ user_id: USER_ID, type: 'expense', amount, account_id: acc?.id ?? null, category_id: isBill ? item.category_id : 'bnpl', note: item.name, occurred_at: toIso(a.date), source: 'ai' }),
        })
        txId = String(tx.id)
        createdTx = true
      }
      if (isBill) {
        await db('bill_payments', { method: 'POST', body: JSON.stringify({ user_id: USER_ID, bill_id: item.id, month, amount, transaction_id: txId }) })
        return { paid: item.name, amount, month, account: accountName, expense_recorded: createdTx }
      }
      await db('loan_payments', { method: 'POST', body: JSON.stringify({ user_id: USER_ID, loan_id: item.id, amount, month, transaction_id: txId }) })
      const patch =
        item.tenure_months != null
          ? { paid_count: Number(item.paid_count) + 1, closed: Number(item.paid_count) + 1 >= Number(item.tenure_months) }
          : { running_balance: r2(Math.max(0, Number(item.running_balance ?? 0) - amount)) }
      await db(`loans?id=eq.${item.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
      const owed = item.tenure_months != null ? r2(Number(item.monthly_payment) * Math.max(0, Number(item.tenure_months) - Number(item.paid_count) - 1)) : (patch as { running_balance: number }).running_balance
      return { paid: item.name, amount, account: accountName, owed_now: owed, linked_existing_entry: txId != null && !createdTx, ...('paid_count' in patch ? { instalments: `${patch.paid_count} of ${item.tenure_months}` } : {}) }
    }

    case 'add_to_goal': {
      const ref = String(a.goal ?? '').trim().toLowerCase()
      const goals = await db<Row[]>(`goals?select=*&${uid()}&closed=eq.false`)
      const goal = goals.find((x) => x.id === a.goal) ?? goals.find((x) => String(x.name).toLowerCase().includes(ref))
      if (!goal) throw new Error(`Goal not found. Goals: ${goals.map((x) => x.name).join(', ')}`)
      if (goal.account_id) throw new Error(`${goal.name} follows an account balance. Record a transfer into that account instead (add_transfer).`)
      const amount = r2(Number(a.amount))
      if (!amount) throw new Error('amount is required')
      await db('goal_entries', { method: 'POST', body: JSON.stringify({ user_id: USER_ID, goal_id: goal.id, amount, note: typeof a.note === 'string' ? a.note : '' }) })
      const entries = await db<{ amount: number }[]>(`goal_entries?select=amount&${uid()}&goal_id=eq.${goal.id}`)
      return { goal: goal.name, added: amount, saved_now: r2(entries.reduce((s2, e) => s2 + Number(e.amount), 0)), target: Number(goal.target) }
    }

    case 'get_saving_plans': {
      const [plans, months] = await Promise.all([
        db<Row[]>(`saving_plans?select=id,name,account_id&${uid()}&order=created_at.asc`),
        db<Row[]>(`saving_months?select=plan_id,month,target,saved&${uid()}&order=month.asc`),
      ])
      const now = todayMY().slice(0, 7)
      const acc = await accounts()
      return { plans: plans.map((p) => {
        const rows = months.filter((m) => m.plan_id === p.id)
        const a0 = acc.find((x) => x.id === p.account_id)
        return {
          plan: p.name,
          id: p.id,
          account: a0?.name ?? null,
          // Ticks itself from transfers into its account when that account is kept out of the total (myASNB, a savings pot).
          auto_tick: Boolean(a0 && a0.in_total === false),
          months: rows.map((m) => {
            const target = Number(m.target)
            const saved = m.saved == null ? null : Number(m.saved)
            const state = saved != null ? (saved >= target ? 'done' : 'part') : String(m.month) < now ? 'missed' : String(m.month) === now ? 'this_month' : 'upcoming'
            return { month: m.month, target, saved, state }
          }),
          target_total: r2(rows.reduce((t, m) => t + Number(m.target), 0)),
          saved_total: r2(rows.reduce((t, m) => t + Number(m.saved ?? 0), 0)),
        }
      }) }
    }

    case 'set_saving_months': {
      const plans = await db<Row[]>(`saving_plans?select=id,name&${uid()}`)
      const ref = String(a.plan ?? '').trim().toLowerCase()
      const plan = plans.find((p) => p.id === a.plan) ?? plans.find((p) => String(p.name).toLowerCase() === ref)
      if (!plan) throw new Error(`Saving plan not found. Plans: ${plans.map((p) => p.name).join(', ') || 'none'}`)
      const list = Array.isArray(a.months) ? (a.months as Row[]) : []
      if (!list.length) throw new Error('months is required')
      const have = await db<Row[]>(`saving_months?select=id,month&plan_id=eq.${plan.id}`)
      const out: Row[] = []
      for (const x of list) {
        const month = String(x.month ?? '')
        const target = r2(Number(x.target))
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !Number.isFinite(target) || target < 0) throw new Error(`Bad entry: ${JSON.stringify(x)}`)
        const row = have.find((h) => h.month === month)
        if (target === 0) {
          if (row) await db(`saving_months?id=eq.${row.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
          out.push({ month, action: row ? 'removed' : 'not in plan' })
        } else if (row) {
          // saved: correct what was put in that month (number), or null to clear a manual tick.
          const patch: Row = { target }
          if ('saved' in x) patch.saved = x.saved == null ? null : r2(Number(x.saved))
          await db(`saving_months?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify(patch) })
          out.push({ month, target, ...('saved' in x ? { saved: patch.saved } : {}), action: 'updated' })
        } else {
          await db('saving_months', { method: 'POST', body: JSON.stringify({ user_id: USER_ID, plan_id: plan.id, month, target }) })
          out.push({ month, target, action: 'added' })
        }
      }
      // A plan left with no months is an empty card on the Goals page: remove the plan itself.
      const left = await db<Row[]>(`saving_months?select=id&plan_id=eq.${plan.id}&limit=1`)
      if (!left.length) {
        await db(`saving_plans?id=eq.${plan.id}&${uid()}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
        return { plan: plan.name, changes: out, plan_removed: true }
      }
      return { plan: plan.name, changes: out }
    }

    case 'add_iou':
    case 'settle_iou': {
      const person = String(a.person ?? '').trim()
      if (!person) throw new Error('person is required')
      if (a.direction !== 'owed_to_me' && a.direction !== 'i_owe') throw new Error('direction must be owed_to_me or i_owe')
      const amount = r2(Number(a.amount))
      if (!(amount > 0)) throw new Error('amount must be more than 0')
      const people = await db<Row[]>(`people?select=*&${uid()}`)
      let p = people.find((x) => String(x.name).toLowerCase() === person.toLowerCase())
      if (name === 'settle_iou') {
        if (!p) throw new Error(`No open records with ${person}. People: ${people.map((x) => x.name).join(', ')}`)
        let left = amount
        const open = await db<Row[]>(`ious?select=*&${uid()}&person_id=eq.${p.id}&direction=eq.${a.direction}&amount_left=gt.0&order=occurred_on.asc`)
        for (const r of open) {
          if (left <= 0) break
          const take = Math.min(left, Number(r.amount_left))
          left = r2(left - take)
          await db(`ious?id=eq.${r.id}`, { method: 'PATCH', body: JSON.stringify({ amount_left: r2(Number(r.amount_left) - take) }) })
        }
      } else {
        if (!p) [p] = await db<Row[]>('people', { method: 'POST', body: JSON.stringify({ user_id: USER_ID, name: person }) })
        await db('ious', {
          method: 'POST',
          body: JSON.stringify({ user_id: USER_ID, person_id: p.id, direction: a.direction, amount, amount_left: amount, description: typeof a.description === 'string' ? a.description : '', occurred_on: todayMY() }),
        })
      }
      if (a.account) {
        const acc = await resolveAccount(a.account)
        const incoming = name === 'settle_iou' ? a.direction === 'owed_to_me' : a.direction === 'i_owe'
        await db('transactions', {
          method: 'POST',
          body: JSON.stringify({
            user_id: USER_ID,
            type: incoming ? 'income' : 'expense',
            amount,
            account_id: acc.id,
            category_id: 'other',
            note: `${name === 'settle_iou' ? (incoming ? 'Bayaran balik dari' : 'Bayar balik') : incoming ? 'Pinjam dari' : 'Pinjamkan'} ${p.name}`,
            occurred_at: new Date().toISOString(),
            exclude_from_reports: true,
            source: 'ai',
          }),
        })
      }
      const all = await db<Row[]>(`ious?select=direction,amount_left&${uid()}&person_id=eq.${p.id}&amount_left=gt.0`)
      const owes = r2(all.filter((r) => r.direction === 'owed_to_me').reduce((s2, r) => s2 + Number(r.amount_left), 0))
      const owe = r2(all.filter((r) => r.direction === 'i_owe').reduce((s2, r) => s2 + Number(r.amount_left), 0))
      return { person: p.name, owes_you_now: owes, you_owe_now: owe }
    }

    case 'get_review_queue': {
      const limit = Math.min(Number(a.limit) || 20, 100)
      const [review, recent] = await Promise.all([
        db<Row[]>(`ingest_log?select=*&${uid()}&status=eq.review&resolved=eq.false&order=received_at.desc&limit=50`),
        db<Row[]>(`ingest_log?select=id,received_at,app,status,reason,body,parsed&${uid()}&order=received_at.desc&limit=${limit}`),
      ])
      const shape = (r: Row) => ({ ...r, received: myDateTime(String(r.received_at)) })
      return { needs_review: review.map(shape), recent_log: recent.map(shape) }
    }

    case 'resolve_review': {
      if (typeof a.log_id !== 'string') throw new Error('log_id is required')
      const patch: Row = { resolved: true }
      if (a.ignore === true) Object.assign(patch, { status: 'skipped', reason: 'Diabaikan (Claude)' })
      const [row] = await db<Row[]>(`ingest_log?${uid()}&id=eq.${enc(a.log_id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
      if (!row) throw new Error('Log not found')
      return { resolved: row.id, status: row.status }
    }
  }
  throw new Error(`Unknown tool: ${name}`)
}

// ───────────────────────── JSON-RPC / HTTP ─────────────────────────

interface RpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Row
}

function rpcResult(id: RpcRequest['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result }
}
function rpcError(id: RpcRequest['id'], code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }
}

async function handle(msg: RpcRequest): Promise<unknown | null> {
  const isNotification = msg.id === undefined || msg.id === null
  try {
    switch (msg.method) {
      case 'initialize': {
        const asked = String(msg.params?.protocolVersion ?? '')
        return rpcResult(msg.id, {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        })
      }
      case 'ping':
        return rpcResult(msg.id, {})
      case 'tools/list':
        return rpcResult(msg.id, { tools: TOOLS })
      case 'tools/call': {
        const name = String(msg.params?.name ?? '')
        const args = (msg.params?.arguments ?? {}) as Row
        try {
          const out = await callTool(name, args)
          // structuredContent must be an object: wrap lists (get_saving_plans returned one and clients rejected it).
          const structured = Array.isArray(out) ? { items: out } : out
          return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured })
        } catch (e) {
          return rpcResult(msg.id, { content: [{ type: 'text', text: (e as Error).message }], isError: true })
        }
      }
      case 'resources/list':
        return rpcResult(msg.id, { resources: [] })
      case 'prompts/list':
        return rpcResult(msg.id, { prompts: [] })
      default:
        if (isNotification) return null // notifications/initialized etc.
        return rpcError(msg.id, -32601, `Method not found: ${msg.method}`)
    }
  } catch (e) {
    return isNotification ? null : rpcError(msg.id, -32603, (e as Error).message)
  }
}

function authorized(request: Request): boolean {
  if (!MCP_TOKEN) return false
  const url = new URL(request.url)
  const given = url.searchParams.get('key') ?? (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (given.length !== MCP_TOKEN.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ MCP_TOKEN.charCodeAt(i)
  return diff === 0
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export function GET(request: Request): Response {
  if (!authorized(request)) return jsonResponse({ error: 'unauthorized' }, 401)
  // No server-initiated stream; clients fall back to plain POST requests.
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

export function DELETE(): Response {
  return new Response(null, { status: 204 })
}

export async function POST(request: Request): Promise<Response> {
  if (!authorized(request)) return jsonResponse({ error: 'unauthorized' }, 401)
  if (!SUPABASE_URL || !SERVICE_KEY || !USER_ID) return jsonResponse(rpcError(null, -32603, 'Server not configured'), 500)
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse(rpcError(null, -32700, 'Parse error'), 400)
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m as RpcRequest)))).filter((x) => x !== null)
    return out.length ? jsonResponse(out) : new Response(null, { status: 202 })
  }
  const res = await handle(body as RpcRequest)
  return res === null ? new Response(null, { status: 202 }) : jsonResponse(res)
}
