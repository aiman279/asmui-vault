import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { getSession, onSessionChange, rest, sbConfigured, type Session } from '../lib/sb'
import { catLabel } from './i18n'
import { monthKeyNow, monthRange } from './time'
import type {
  Account,
  AccountBalance,
  Category,
  FeedItem,
  IngestLog,
  Rule,
  Transaction,
  Transfer,
  Trip,
} from './types'

type TxInput = Omit<Transaction, 'id' | 'raw' | 'counterparty' | 'source'> & {
  counterparty?: string | null
}
type TransferInput = Omit<Transfer, 'id' | 'source'>
type AccountInput = Omit<Account, 'id'> & { id?: string }
type RuleInput = Omit<Rule, 'id'> & { id?: string }
type TripInput = Omit<Trip, 'id'> & { id?: string }

interface LedgerValue {
  configured: boolean
  session: Session | null
  loading: boolean
  error: string | null
  month: string
  setMonth: (m: string) => void
  accounts: Account[]
  balances: AccountBalance[]
  categories: Category[]
  rules: Rule[]
  transactions: Transaction[]
  /** Transactions that count in reports: not excluded, and not in accounts kept out of the total (e.g. KWSP). */
  reportTransactions: Transaction[]
  transfers: Transfer[]
  feed: FeedItem[]
  reviewCount: number
  refresh: () => Promise<unknown>
  accountName: (id: string | null) => string
  categoryName: (id: string | null) => string
  /** Returns the entry id (new or edited). */
  saveTransaction: (data: TxInput, id?: string) => Promise<string | null>
  deleteTransaction: (id: string) => Promise<unknown>
  saveTransfer: (data: TransferInput, id?: string) => Promise<unknown>
  deleteTransfer: (id: string) => Promise<unknown>
  convertToTransfer: (tx: Transaction, otherAccountId: string) => Promise<unknown>
  saveAccount: (data: AccountInput) => Promise<unknown>
  saveRule: (data: RuleInput) => Promise<unknown>
  deleteRule: (id: string) => Promise<unknown>
  trips: Trip[]
  saveTrip: (data: TripInput) => Promise<unknown>
  deleteTrip: (id: string) => Promise<unknown>
  /** All entries of one trip, any month. */
  loadTripTransactions: (tripId: string) => Promise<Transaction[]>
  /** Link (or unlink with null) existing entries to a trip. */
  linkToTrip: (ids: string[], tripId: string | null) => Promise<unknown>
  loadLog: (limit?: number) => Promise<IngestLog[]>
  resolveLog: (id: string, patch?: Partial<IngestLog>) => Promise<unknown>
}

const LedgerContext = createContext<LedgerValue | null>(null)

const json = (body: unknown) => JSON.stringify(body)

export function LedgerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => getSession())
  const [month, setMonth] = useState(monthKeyNow)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [balances, setBalances] = useState<AccountBalance[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [reviewCount, setReviewCount] = useState(0)
  const [trips, setTrips] = useState<Trip[]>([])

  useEffect(() => onSessionChange(setSession), [])

  const refresh = useCallback(async () => {
    if (!sbConfigured || !getSession()) return
    setLoading(true)
    setError(null)
    try {
      const { from, to } = monthRange(month)
      const range = `occurred_at=gte.${encodeURIComponent(from)}&occurred_at=lt.${encodeURIComponent(to)}`
      const [acc, bal, cat, rul, tx, tr, rev, trp] = await Promise.all([
        rest<Account[]>('accounts?select=*&order=sort.asc,name.asc'),
        rest<AccountBalance[]>('account_balances?select=*&order=sort.asc'),
        rest<Category[]>('categories?select=id,name,kind,parent_id,sort&order=sort.asc'),
        rest<Rule[]>('rules?select=*&order=priority.asc'),
        rest<Transaction[]>(`transactions?select=*&${range}&order=occurred_at.desc`),
        rest<Transfer[]>(`transfers?select=*&${range}&order=occurred_at.desc`),
        rest<{ id: string }[]>('ingest_log?select=id&status=eq.review&resolved=eq.false'),
        // trips table comes with migration 004; before that, just show no trips.
        rest<Trip[]>('trips?select=*&order=start_date.desc').catch(() => [] as Trip[]),
      ])
      setAccounts(acc)
      setBalances(bal.map((b) => ({ ...b, balance: Number(b.balance) })))
      setCategories(cat)
      setRules(rul)
      setTransactions(tx.map((t) => ({ ...t, amount: Number(t.amount) })))
      setTransfers(tr.map((t) => ({ ...t, amount: Number(t.amount) })))
      setReviewCount(rev.length)
      setTrips(trp.map((x) => ({ ...x, budget: x.budget == null ? null : Number(x.budget), rate: x.rate == null ? null : Number(x.rate) })))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    if (session) void refresh()
  }, [session, refresh])

  // Pick up auto-logged entries when the app comes back to the foreground.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && getSession()) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const feed = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [
      ...transactions.map((tx) => ({ kind: 'tx' as const, at: tx.occurred_at, tx })),
      ...transfers.map((transfer) => ({ kind: 'transfer' as const, at: transfer.occurred_at, transfer })),
    ]
    return items.sort((a, b) => b.at.localeCompare(a.at))
  }, [transactions, transfers])

  const reportTransactions = useMemo(() => {
    const off = new Set(accounts.filter((a) => a.in_total === false).map((a) => a.id))
    return transactions.filter((t) => !t.exclude_from_reports && !(t.account_id && off.has(t.account_id)))
  }, [transactions, accounts])

  const accountName = useCallback(
    (id: string | null) => accounts.find((a) => a.id === id)?.name ?? '—',
    [accounts],
  )
  const categoryName = useCallback(
    (id: string | null) => (id ? catLabel(id, categories.find((c) => c.id === id)?.name ?? id) : ''),
    [categories],
  )

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      setError(null)
      let out: T
      try {
        out = await fn()
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        setError(msg)
        throw e
      }
      await refresh()
      return out
    },
    [refresh],
  )

  const saveTransaction = useCallback(
    (data: TxInput, id?: string) =>
      run(async () => {
        const rows = id
          ? await rest<{ id: string }[]>(`transactions?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          : await rest<{ id: string }[]>('transactions', { method: 'POST', body: json({ ...data, source: 'manual' }) })
        return rows?.[0]?.id ?? id ?? null
      }),
    [run],
  )

  const deleteTransaction = useCallback(
    (id: string) => run(() => rest(`transactions?id=eq.${id}`, { method: 'DELETE' })),
    [run],
  )

  const saveTransfer = useCallback(
    (data: TransferInput, id?: string) =>
      run(() =>
        id
          ? rest(`transfers?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          : rest('transfers', { method: 'POST', body: json({ ...data, source: 'manual' }) }),
      ),
    [run],
  )

  const deleteTransfer = useCallback(
    (id: string) => run(() => rest(`transfers?id=eq.${id}`, { method: 'DELETE' })),
    [run],
  )

  const convertToTransfer = useCallback(
    (tx: Transaction, otherAccountId: string) =>
      run(async () => {
        if (!tx.account_id) throw new Error('Rekod ni tiada akaun')
        const from = tx.type === 'expense' ? tx.account_id : otherAccountId
        const to = tx.type === 'expense' ? otherAccountId : tx.account_id
        await rest('transfers', {
          method: 'POST',
          body: json({
            from_account_id: from,
            to_account_id: to,
            amount: tx.amount,
            occurred_at: tx.occurred_at,
            note: tx.note,
            source: 'manual',
          }),
        })
        await rest(`transactions?id=eq.${tx.id}`, { method: 'DELETE' })
      }),
    [run],
  )

  const saveAccount = useCallback(
    ({ id, ...data }: AccountInput) =>
      run(() =>
        id
          ? rest(`accounts?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          : rest('accounts', { method: 'POST', body: json(data) }),
      ),
    [run],
  )

  const saveRule = useCallback(
    ({ id, ...data }: RuleInput) =>
      run(() =>
        id
          ? rest(`rules?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          : rest('rules', { method: 'POST', body: json(data) }),
      ),
    [run],
  )

  const deleteRule = useCallback(
    (id: string) => run(() => rest(`rules?id=eq.${id}`, { method: 'DELETE' })),
    [run],
  )

  const saveTrip = useCallback(
    ({ id, ...data }: TripInput) =>
      run(() =>
        id
          ? rest(`trips?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          : rest('trips', { method: 'POST', body: json(data) }),
      ),
    [run],
  )

  const deleteTrip = useCallback((id: string) => run(() => rest(`trips?id=eq.${id}`, { method: 'DELETE' })), [run])

  const loadTripTransactions = useCallback(
    async (tripId: string) =>
      (await rest<Transaction[]>(`transactions?select=*&trip_id=eq.${tripId}&order=occurred_at.desc`)).map((t) => ({
        ...t,
        amount: Number(t.amount),
      })),
    [],
  )

  const linkToTrip = useCallback(
    (ids: string[], tripId: string | null) =>
      run(() => rest(`transactions?id=in.(${ids.join(',')})`, { method: 'PATCH', body: json({ trip_id: tripId }) })),
    [run],
  )

  const loadLog = useCallback(
    (limit = 50) => rest<IngestLog[]>(`ingest_log?select=*&order=received_at.desc&limit=${limit}`),
    [],
  )

  const resolveLog = useCallback(
    (id: string, patch: Partial<IngestLog> = {}) =>
      run(() => rest(`ingest_log?id=eq.${id}`, { method: 'PATCH', body: json({ resolved: true, ...patch }) })),
    [run],
  )

  const value: LedgerValue = {
    configured: sbConfigured,
    session,
    loading,
    error,
    month,
    setMonth,
    accounts,
    balances,
    categories,
    rules,
    transactions,
    reportTransactions,
    transfers,
    feed,
    reviewCount,
    refresh,
    accountName,
    categoryName,
    saveTransaction,
    deleteTransaction,
    saveTransfer,
    deleteTransfer,
    convertToTransfer,
    saveAccount,
    saveRule,
    deleteRule,
    trips,
    saveTrip,
    deleteTrip,
    loadTripTransactions,
    linkToTrip,
    loadLog,
    resolveLog,
  }

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLedger(): LedgerValue {
  const ctx = useContext(LedgerContext)
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider')
  return ctx
}
