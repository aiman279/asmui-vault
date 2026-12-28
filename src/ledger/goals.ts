// Goals data: budgets, bills & subscriptions, savings goals, loans & BNPL, who owes who.
import { useCallback, useEffect, useState } from 'react'
import { getSession, rest } from '../lib/sb'
import { localParts, monthKeyNow, monthRange, nowParts, shiftMonth, toIso } from './time'
import { useLedger } from './useLedger'

export interface Budget {
  id: string
  name: string
  category_id: string
  amount: number
}
export interface Goal {
  id: string
  name: string
  target: number
  deadline: string | null
  note: string
  closed: boolean
  account_id?: string | null
}
export interface GoalEntry {
  id: string
  goal_id: string
  amount: number
  occurred_at: string
  note: string
}
export interface Loan {
  id: string
  name: string
  kind: 'loan' | 'bnpl'
  monthly_payment: number
  tenure_months: number | null
  paid_count: number
  running_balance: number | null
  due_day: number | null
  first_due: string | null
  account_id: string | null
  note: string
  closed: boolean
  logo_url?: string | null
}
export interface LoanPayment {
  id: string
  loan_id: string
  amount: number
  month: string
}
export interface Bill {
  id: string
  name: string
  kind: 'bill' | 'subscription'
  amount: number | null
  cycle: 'monthly' | 'yearly'
  due_day: number
  due_month: number | null
  category_id: string
  account_id: string | null
  active: boolean
}
export interface BillPayment {
  id: string
  bill_id: string
  month: string
  amount: number
}
export interface Person {
  id: string
  name: string
}
export interface Iou {
  id: string
  person_id: string
  direction: 'owed_to_me' | 'i_owe'
  amount: number
  amount_left: number
  description: string
  occurred_on: string
  due_on: string | null
}

/** A monthly saving plan, e.g. "ASB"; its months hold the target and what was really put in. */
export interface SavingPlan {
  id: string
  name: string
  account_id: string | null
  /** Saves into an account kept out of the total (e.g. myASNB): transfers into it tick the month. */
  auto: boolean
}
export interface SavingMonth {
  id: string
  plan_id: string
  month: string
  target: number
  /** null = not ticked yet. A tick made by hand wins over what the transfers add up to. */
  saved: number | null
  /** `saved` comes from the transfers, not from a tick made by hand. */
  auto: boolean
}
/** One line of this month's entries (income and expenses), used for budgets and the month plan. */
export interface MonthLine {
  type: 'income' | 'expense'
  category_id: string
  subcategory_id: string | null
  amount: number
  account_id: string | null
  refund_of: string | null
}

interface Data {
  budgets: Budget[]
  goals: Goal[]
  goalEntries: GoalEntry[]
  loans: Loan[]
  loanPayments: LoanPayment[]
  bills: Bill[]
  billPayments: BillPayment[]
  people: Person[]
  ious: Iou[]
  /** This month's spending lines; refunds come in with a negative amount. */
  monthSpend: { category_id: string; subcategory_id: string | null; amount: number }[]
  monthLines: MonthLine[]
  savingPlans: SavingPlan[]
  savingMonths: SavingMonth[]
  /** migration_011 not run yet: saving plans are unavailable. */
  savingMissing: boolean
}

const EMPTY: Data = {
  budgets: [],
  goals: [],
  goalEntries: [],
  loans: [],
  loanPayments: [],
  bills: [],
  billPayments: [],
  people: [],
  ious: [],
  monthSpend: [],
  monthLines: [],
  savingPlans: [],
  savingMonths: [],
  savingMissing: false,
}
const missingTable = (e: unknown) => /relation|does not exist|schema cache|Could not find the table/i.test(e instanceof Error ? e.message : String(e))
const num = <T extends object>(rows: T[], keys: (keyof T)[]): T[] =>
  rows.map((r) => {
    const o = { ...r } as Record<string, unknown>
    for (const k of keys) if (o[k as string] != null) o[k as string] = Number(o[k as string])
    return o as T
  })
const body = (x: unknown) => JSON.stringify(x)
const r2 = (n: number) => Math.round(n * 100) / 100

// ───────────── derived values ─────────────

export function loanOwed(l: Loan): number {
  if (l.tenure_months != null) return r2(l.monthly_payment * Math.max(0, l.tenure_months - l.paid_count))
  return r2(l.running_balance ?? 0)
}
export function loanLeft(l: Loan): number | null {
  return l.tenure_months != null ? Math.max(0, l.tenure_months - l.paid_count) : null
}
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}
function dueThisCycle(day: number, month = monthKeyNow()): string {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
}
export function loanNextDue(l: Loan, paidThisMonth: boolean): string | null {
  if (l.tenure_months != null && l.first_due) {
    if (l.paid_count >= l.tenure_months) return null
    return addMonths(l.first_due, l.paid_count)
  }
  if (!l.due_day) return null
  const due = dueThisCycle(l.due_day)
  return paidThisMonth ? addMonths(due, 1) : due
}
/** Instalments of a fixed-tenure loan around now: paid (counted), overdue (due date passed, not paid) or upcoming. */
export function loanSchedule(l: Loan, today = nowParts().date): { due: string; state: 'paid' | 'overdue' | 'upcoming' }[] | null {
  if (l.tenure_months == null || !l.first_due) return null
  return Array.from({ length: l.tenure_months }, (_, i) => {
    const due = addMonths(l.first_due!, i)
    return { due, state: i < l.paid_count ? 'paid' : due < today ? 'overdue' : 'upcoming' }
  })
}

export function billDue(b: Bill): string {
  if (b.cycle === 'yearly' && b.due_month) {
    const y = Number(monthKeyNow().slice(0, 4))
    const d = `${y}-${String(b.due_month).padStart(2, '0')}-${String(b.due_day).padStart(2, '0')}`
    return d >= nowParts().date ? d : `${y + 1}${d.slice(4)}`
  }
  return dueThisCycle(b.due_day)
}
export function billMonthly(b: Bill): number {
  if (b.amount == null) return 0
  return b.cycle === 'yearly' ? r2(b.amount / 12) : b.amount
}

/** Mark auto plans and fill their unticked months with the transfers that came in that month (Malaysia time). */
function withTransfers(
  plans: Omit<SavingPlan, 'auto'>[],
  months: Omit<SavingMonth, 'auto'>[],
  offTotal: Set<string>,
  moves: { to_account_id: string; amount: number; occurred_at: string }[],
): { savingPlans: SavingPlan[]; savingMonths: SavingMonth[] } {
  const sums = new Map<string, number>()
  for (const x of moves) {
    const k = `${x.to_account_id} ${localParts(x.occurred_at).date.slice(0, 7)}`
    sums.set(k, r2((sums.get(k) ?? 0) + x.amount))
  }
  const savingPlans = plans.map((p) => ({ ...p, auto: p.account_id != null && offTotal.has(p.account_id) }))
  const savingMonths = months.map((m) => {
    const plan = savingPlans.find((p) => p.id === m.plan_id)
    const sum = plan?.auto ? sums.get(`${plan.account_id} ${m.month}`) : undefined
    return m.saved == null && sum ? { ...m, saved: sum, auto: true } : { ...m, auto: false }
  })
  return { savingPlans, savingMonths }
}

export type SavingState = 'done' | 'partial' | 'missed' | 'now' | 'later'
export function savingState(x: SavingMonth, month = monthKeyNow()): SavingState {
  if (x.saved != null) return x.saved >= x.target ? 'done' : 'partial'
  return x.month < month ? 'missed' : x.month === month ? 'now' : 'later'
}
/** Every month from `from` to `to`, both included (at most 10 years). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = from; m <= to && out.length < 120; m = shiftMonth(m, 1)) out.push(m)
  return out
}

export interface PlanItem {
  kind: 'bill' | 'loan'
  name: string
  amount: number
  due: string
}

/**
 * "Still yours this month": money that came in this month, minus what was spent, minus bills and
 * instalments still to pay this month. Accounts kept out of the total (KWSP, ASNB) are left out.
 */
export function monthPlan(
  d: Pick<Data, 'bills' | 'billPayments' | 'loans' | 'loanPayments' | 'monthLines'>,
  offTotal: Set<string>,
  month = monthKeyNow(),
) {
  let received = 0
  let spent = 0
  for (const l of d.monthLines) {
    if (l.account_id && offTotal.has(l.account_id)) continue
    if (l.type === 'income' && l.refund_of) spent -= l.amount
    else if (l.type === 'income') received += l.amount
    else spent += l.amount
  }
  const items: PlanItem[] = []
  let variable = 0
  for (const b of d.bills) {
    if (!b.active) continue
    const due = billDue(b)
    if (due.slice(0, 7) !== month) continue // yearly bill not due this month
    if (d.billPayments.some((p) => p.bill_id === b.id && p.month === month)) continue
    if (b.amount == null) {
      variable++
      continue
    }
    items.push({ kind: 'bill', name: b.name, amount: b.amount, due })
  }
  for (const l of d.loans) {
    if (l.closed || !l.monthly_payment) continue
    if (d.loanPayments.some((p) => p.loan_id === l.id && p.month === month)) continue
    const due = loanNextDue(l, false)
    if (!due || due.slice(0, 7) !== month) continue
    items.push({ kind: 'loan', name: l.name, amount: l.monthly_payment, due })
  }
  items.sort((a, b) => a.due.localeCompare(b.due))
  const planned = r2(items.reduce((s, x) => s + x.amount, 0))
  const still = r2(received - spent - planned)
  return {
    received: r2(received),
    spent: r2(spent),
    planned,
    items,
    variable,
    still,
    /** Share of the money in that is already spent or set aside (0–100+). */
    usedPct: received > 0 ? Math.round(((spent + planned) / received) * 100) : null,
  }
}
export type MonthPlan = ReturnType<typeof monthPlan>

// ───────────── hook ─────────────

export function useGoals() {
  const { refresh: refreshLedger, transactions, transfers } = useLedger()
  const month0 = monthKeyNow()
  const snapKey = `sidecash-goals:${getSession()?.user.id ?? 'anon'}:${month0}`
  // Start from the last saved copy so the Home cards show at once; the network replaces it.
  const [data, setData] = useState<Data>(() => {
    try {
      const raw = localStorage.getItem(snapKey)
      return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Data>) } : EMPTY
    } catch {
      return EMPTY
    }
  })
  const [loading, setLoading] = useState(data === EMPTY)
  const [error, setError] = useState<string | null>(null)
  const month = monthKeyNow()

  const load = useCallback(async () => {
    setError(null)
    try {
      const { from, to } = monthRange(month)
      let savingMissing = false
      const optional = <T,>(p: Promise<T[]>, onMissing: () => void) =>
        p.catch((e) => {
          if (!missingTable(e)) throw e
          onMissing()
          return [] as T[]
        })
      const noSaving = () => void (savingMissing = true)
      const [budgets, goals, goalEntries, loans, loanPayments, bills, billPayments, people, ious, monthLines, savingPlans, savingMonths] = await Promise.all([
        rest<Budget[]>('budgets?select=*&order=created_at.asc'),
        rest<Goal[]>('goals?select=*&closed=eq.false&order=created_at.asc'),
        rest<GoalEntry[]>('goal_entries?select=*&order=occurred_at.desc'),
        rest<Loan[]>('loans?select=*&closed=eq.false&order=created_at.asc'),
        rest<LoanPayment[]>('loan_payments?select=id,loan_id,amount,month&order=occurred_at.desc&limit=500'),
        rest<Bill[]>('bills?select=*&active=eq.true&order=due_day.asc'),
        rest<BillPayment[]>(`bill_payments?select=id,bill_id,month,amount&month=eq.${month}`),
        rest<Person[]>('people?select=*&order=name.asc'),
        rest<Iou[]>('ious?select=*&order=occurred_on.asc'),
        rest<MonthLine[]>(
          `transactions?select=type,category_id,subcategory_id,amount,account_id,refund_of&exclude_from_reports=eq.false` +
            `&occurred_at=gte.${encodeURIComponent(from)}&occurred_at=lt.${encodeURIComponent(to)}`,
        ),
        optional(rest<Omit<SavingPlan, 'auto'>[]>('saving_plans?select=id,name,account_id&order=created_at.asc'), noSaving),
        optional(rest<Omit<SavingMonth, 'auto'>[]>('saving_months?select=id,plan_id,month,target,saved&order=month.asc'), noSaving),
      ])
      const planAccounts = savingPlans.flatMap((p) => p.account_id ?? [])
      const offTotal = planAccounts.length
        ? (await rest<{ id: string }[]>(`accounts?select=id&in_total=eq.false&id=in.(${planAccounts.join(',')})`)).map((a) => a.id)
        : []
      const moves = offTotal.length
        ? await rest<{ to_account_id: string; amount: number; occurred_at: string }[]>(
            `transfers?select=to_account_id,amount,occurred_at&to_account_id=in.(${offTotal.join(',')})&order=occurred_at.desc`,
          )
        : []
      const lines = num(monthLines, ['amount'])
      // Budgets count expenses, with refunds taking spending back off.
      const monthSpend = lines
        .filter((x) => x.type === 'expense' || x.refund_of)
        .map((x) => ({ category_id: x.category_id, subcategory_id: x.subcategory_id, amount: x.type === 'income' ? -x.amount : x.amount }))
      const next: Data = {
        budgets: num(budgets, ['amount']),
        goals: num(goals, ['target']),
        goalEntries: num(goalEntries, ['amount']),
        loans: num(loans, ['monthly_payment', 'running_balance']),
        loanPayments: num(loanPayments, ['amount']),
        bills: num(bills, ['amount']),
        billPayments: num(billPayments, ['amount']),
        people,
        ious: num(ious, ['amount', 'amount_left']),
        monthSpend,
        monthLines: lines,
        ...withTransfers(savingPlans, num(savingMonths, ['target', 'saved']), new Set(offTotal), num(moves, ['amount'])),
        savingMissing,
      }
      setData(next)
      try {
        localStorage.setItem(snapKey, JSON.stringify(next))
      } catch {
        /* storage full: skip the saved copy */
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(/relation|does not exist|schema cache/i.test(msg) ? 'migration' : msg)
    } finally {
      setLoading(false)
    }
  }, [month, snapKey])

  // Reload when ledger entries change (e.g. a new expense counts toward a budget).
  useEffect(() => {
    void load()
  }, [load, transactions, transfers])

  const run = useCallback(
    async (fn: () => Promise<unknown>, alsoLedger = false) => {
      setError(null)
      try {
        await fn()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        throw e
      }
      if (alsoLedger) await refreshLedger()
      else await load()
    },
    [load, refreshLedger],
  )

  const save = (table: string, row: { id?: string } & Record<string, unknown>) => {
    const { id, ...rest_ } = row
    return id ? rest(`${table}?id=eq.${id}`, { method: 'PATCH', body: body(rest_) }) : rest(table, { method: 'POST', body: body(rest_) })
  }
  const remove = (table: string, id: string) => rest(`${table}?id=eq.${id}`, { method: 'DELETE' })

  /** Record an expense entry and return its id. */
  async function expense(amount: number, accountId: string | null, category: string, note: string, date?: string, exclude = false, type: 'expense' | 'income' = 'expense') {
    const [tx] = await rest<{ id: string }[]>('transactions', {
      method: 'POST',
      body: body({
        type,
        amount: r2(amount),
        account_id: accountId,
        category_id: category,
        note,
        occurred_at: toIso(date ?? nowParts().date, date ? '12:00' : nowParts().time),
        exclude_from_reports: exclude,
        source: 'manual',
      }),
    })
    return tx.id
  }

  return {
    ...data,
    month,
    loading,
    error,
    reload: load,
    saveBudget: (b: Partial<Budget> & { id?: string }) => run(() => save('budgets', b)),
    deleteBudget: (id: string) => run(() => remove('budgets', id)),
    saveGoal: (g: Partial<Goal> & { id?: string }) => run(() => save('goals', g)),
    deleteGoal: (id: string) => run(() => remove('goals', id)),
    addGoalEntry: (goalId: string, amount: number, note: string) =>
      run(() => rest('goal_entries', { method: 'POST', body: body({ goal_id: goalId, amount: r2(amount), note }) })),
    saveLoan: (l: Partial<Loan> & { id?: string }) => run(() => save('loans', l)),
    deleteLoan: (id: string) => run(() => remove('loans', id)),
    payLoan: (l: Loan, amount: number, accountId: string | null, date?: string) =>
      run(async () => {
        const txId = await expense(amount, accountId, 'bnpl', l.name, date)
        await rest('loan_payments', {
          method: 'POST',
          body: body({ loan_id: l.id, amount: r2(amount), month: (date ?? nowParts().date).slice(0, 7), transaction_id: txId }),
        })
        const patch =
          l.tenure_months != null
            ? { paid_count: l.paid_count + 1, closed: l.paid_count + 1 >= l.tenure_months }
            : { running_balance: r2(Math.max(0, (l.running_balance ?? 0) - amount)) }
        await rest(`loans?id=eq.${l.id}`, { method: 'PATCH', body: body(patch) })
      }, true),
    saveBill: (b: Partial<Bill> & { id?: string }) => run(() => save('bills', b)),
    deleteBill: (id: string) => run(() => remove('bills', id)),
    payBill: (b: Bill, amount: number, accountId: string | null, date?: string) =>
      run(async () => {
        const txId = await expense(amount, accountId, b.category_id, b.name, date)
        await rest('bill_payments', {
          method: 'POST',
          body: body({ bill_id: b.id, month: (date ?? nowParts().date).slice(0, 7), amount: r2(amount), transaction_id: txId }),
        })
      }, true),
    /** Mark a bill as paid this month without recording a new entry (already in the ledger). */
    markBillPaid: (b: Bill, amount: number) =>
      run(() => rest('bill_payments', { method: 'POST', body: body({ bill_id: b.id, month, amount: r2(amount) }) })),
    /** Create or rename a saving plan, and add months to it (months it already has are left alone). */
    saveSavingPlan: (p: { id?: string; name: string; account_id: string | null }, months: string[], target: number) =>
      run(async () => {
        const row = { name: p.name, account_id: p.account_id }
        let id = p.id
        if (id) await rest(`saving_plans?id=eq.${id}`, { method: 'PATCH', body: body(row) })
        else id = (await rest<SavingPlan[]>('saving_plans', { method: 'POST', body: body(row) }))[0].id
        const have = new Set(data.savingMonths.filter((x) => x.plan_id === id).map((x) => x.month))
        const add = months.filter((m) => !have.has(m)).map((m) => ({ plan_id: id, month: m, target: r2(target) }))
        if (add.length) await rest('saving_months', { method: 'POST', body: body(add) })
      }),
    deleteSavingPlan: (id: string) => run(() => remove('saving_plans', id)),
    /** Tick a month with the amount put in; null takes the tick off. */
    tickSaving: (x: SavingMonth, saved: number | null) =>
      run(() =>
        rest(`saving_months?id=eq.${x.id}`, {
          method: 'PATCH',
          body: body({ saved: saved == null ? null : r2(saved), saved_at: saved == null ? null : new Date().toISOString() }),
        }),
      ),
    /** Change a month's target, and optionally that of every unticked month after it. */
    setSavingTarget: (x: SavingMonth, target: number, following: boolean) =>
      run(async () => {
        await rest(`saving_months?id=eq.${x.id}`, { method: 'PATCH', body: body({ target: r2(target) }) })
        if (following)
          await rest(`saving_months?plan_id=eq.${x.plan_id}&month=gt.${x.month}&saved=is.null`, { method: 'PATCH', body: body({ target: r2(target) }) })
      }),
    deleteSavingMonth: (id: string) => run(() => remove('saving_months', id)),
    addIou: (personName: string, direction: Iou['direction'], amount: number, description: string, accountId: string | null) =>
      run(async () => {
        const name = personName.trim()
        let person = data.people.find((p) => p.name.toLowerCase() === name.toLowerCase())
        if (!person) [person] = await rest<Person[]>('people', { method: 'POST', body: body({ name }) })
        await rest('ious', {
          method: 'POST',
          body: body({ person_id: person.id, direction, amount: r2(amount), amount_left: r2(amount), description, occurred_on: nowParts().date }),
        })
        // Money actually moved now (e.g. lent from an account): keep the balance right, out of reports.
        if (accountId)
          await expense(amount, accountId, 'other', `${direction === 'owed_to_me' ? 'Pinjamkan' : 'Pinjam dari'} ${name}`, undefined, true, direction === 'owed_to_me' ? 'expense' : 'income')
      }, Boolean(accountId)),
    /** Settle part or all of what is open with a person in one direction, oldest first. */
    settleIou: (person: Person, direction: Iou['direction'], amount: number, accountId: string | null) =>
      run(async () => {
        let left = r2(amount)
        for (const r of data.ious.filter((x) => x.person_id === person.id && x.direction === direction && x.amount_left > 0)) {
          if (left <= 0) break
          const take = Math.min(left, r.amount_left)
          left = r2(left - take)
          await rest(`ious?id=eq.${r.id}`, { method: 'PATCH', body: body({ amount_left: r2(r.amount_left - take) }) })
        }
        if (accountId)
          await expense(amount, accountId, 'other', `${direction === 'owed_to_me' ? 'Bayaran balik dari' : 'Bayar balik'} ${person.name}`, undefined, true, direction === 'owed_to_me' ? 'income' : 'expense')
      }, Boolean(accountId)),
  }
}

export type GoalsApi = ReturnType<typeof useGoals>
