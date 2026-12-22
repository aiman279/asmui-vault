import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  getNetState,
  getSession,
  isNetworkError,
  onNetChange,
  peek,
  onSessionChange,
  rest,
  sbConfigured,
  type Session,
} from '../lib/sb'
import { newId, readOutbox, writeOutbox, type OutboxItem } from './outbox'
import { catLabel, t } from './i18n'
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
  /** No network right now: data shown is the copy saved on the phone. */
  offline: boolean
  /** When that saved copy was taken (ms), while offline. */
  cachedAt: number | null
  /** New entries waiting to be sent. */
  pendingCount: number
  /** Of those, how many the server refused (need fixing or deleting). */
  failedCount: number
}

const LedgerContext = createContext<LedgerValue | null>(null)

const json = (body: unknown) => JSON.stringify(body)
const OFFLINE_EDIT_MSG = 'Tiada internet. Perubahan ni tak disimpan — masa offline hanya rekod baru boleh ditambah.'
/** Month entries are optional offline: a month never opened before just shows empty. */
const orEmpty = <T,>(e: unknown): T[] => {
  if (isNetworkError(e)) return []
  throw e
}

function pendingTx(item: OutboxItem): Transaction {
  const b = item.body as Partial<Transaction>
  return {
    counterparty: null,
    subcategory_id: null,
    exclude_from_reports: false,
    raw: null,
    note: '',
    account_id: null,
    category_id: 'other',
    ...b,
    id: item.id,
    type: b.type ?? 'expense',
    amount: Number(b.amount ?? 0),
    occurred_at: b.occurred_at ?? item.queued_at,
    source: 'manual',
    pending: item.error ? 'error' : 'queued',
  }
}

function pendingTransfer(item: OutboxItem): Transfer {
  const b = item.body as Partial<Transfer>
  return {
    from_account_id: '',
    to_account_id: '',
    note: '',
    ...b,
    id: item.id,
    amount: Number(b.amount ?? 0),
    occurred_at: b.occurred_at ?? item.queued_at,
    source: 'manual',
    pending: item.error ? 'error' : 'queued',
  }
}

export function LedgerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => getSession())
  const [month, setMonth] = useState(monthKeyNow)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [serverBalances, setBalances] = useState<AccountBalance[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [serverTx, setTransactions] = useState<Transaction[]>([])
  const [serverTransfers, setTransfers] = useState<Transfer[]>([])
  const [reviewCount, setReviewCount] = useState(0)
  const [trips, setTrips] = useState<Trip[]>([])

  const [net, setNet] = useState(getNetState)
  const [outbox, setOutboxState] = useState<OutboxItem[]>(() => readOutbox(getSession()?.user.id))
  const outboxRef = useRef(outbox)
  const flushing = useRef<Promise<void> | null>(null)

  useEffect(() => onSessionChange(setSession), [])
  useEffect(() => onNetChange(setNet), [])

  const setOutbox = useCallback((items: OutboxItem[]) => {
    outboxRef.current = items
    writeOutbox(getSession()?.user.id, items)
    setOutboxState(items)
  }, [])

  // Another account (or a new login) has its own outbox.
  useEffect(() => {
    const items = readOutbox(session?.user.id)
    outboxRef.current = items
    setOutboxState(items)
  }, [session?.user.id])

  /** Send queued entries in order. Stops at the first network error; keeps server errors on the item. */
  const flush = useCallback(async () => {
    if (!outboxRef.current.length) return
    flushing.current ??= (async () => {
      for (const item of [...outboxRef.current]) {
        try {
          await rest(`${item.kind === 'tx' ? 'transactions' : 'transfers'}?on_conflict=id`, {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: json({ ...item.body, id: item.id }),
          })
          setOutbox(outboxRef.current.filter((x) => x.id !== item.id))
        } catch (e) {
          if (isNetworkError(e)) break
          const msg = e instanceof Error ? e.message : String(e)
          setOutbox(outboxRef.current.map((x) => (x.id === item.id ? { ...x, error: msg } : x)))
        }
      }
    })().finally(() => {
      flushing.current = null
    })
    await flushing.current
  }, [setOutbox])

  const enqueue = useCallback(
    (kind: OutboxItem['kind'], id: string, body: Record<string, unknown>) =>
      setOutbox([...outboxRef.current, { id, kind, body: { ...body, source: 'manual' }, queued_at: new Date().toISOString() }]),
    [setOutbox],
  )

  const shown = useRef(new Set<string>()) // months already on screen (from the saved copy or the network)

  const refresh = useCallback(async () => {
    if (!sbConfigured || !getSession()) return
    setLoading(true)
    setError(null)
    const { from, to } = monthRange(month)
    const range = `occurred_at=gte.${encodeURIComponent(from)}&occurred_at=lt.${encodeURIComponent(to)}`
    const P = {
      acc: 'accounts?select=*&order=sort.asc,name.asc',
      bal: 'account_balances?select=*&order=sort.asc',
      cat: 'categories?select=id,name,kind,parent_id,sort&order=sort.asc',
      rul: 'rules?select=*&order=priority.asc',
      tx: `transactions?select=*&${range}&order=occurred_at.desc`,
      tr: `transfers?select=*&${range}&order=occurred_at.desc`,
      rev: 'ingest_log?select=id&status=eq.review&resolved=eq.false',
      trp: 'trips?select=*&order=start_date.desc',
    }
    const apply = (
      acc: Account[],
      bal: AccountBalance[],
      cat: Category[],
      rul: Rule[],
      tx: Transaction[],
      tr: Transfer[],
      rev: { id: string }[],
      trp: Trip[],
    ) => {
      setAccounts(acc)
      setBalances(bal.map((b) => ({ ...b, balance: Number(b.balance) })))
      setCategories(cat)
      setRules(rul)
      setTransactions(tx.map((t) => ({ ...t, amount: Number(t.amount) })))
      setTransfers(tr.map((t) => ({ ...t, amount: Number(t.amount) })))
      setReviewCount(rev.length)
      setTrips(trp.map((x) => ({ ...x, budget: x.budget == null ? null : Number(x.budget), rate: x.rate == null ? null : Number(x.rate) })))
    }
    // Show the last saved copy at once, so balances appear instantly when the app opens; the network
    // answer replaces it a moment later.
    if (!shown.current.has(month)) {
      const acc = peek<Account[]>(P.acc)
      const bal = peek<AccountBalance[]>(P.bal)
      if (acc && bal) {
        apply(
          acc,
          bal,
          peek<Category[]>(P.cat) ?? [],
          peek<Rule[]>(P.rul) ?? [],
          peek<Transaction[]>(P.tx) ?? [],
          peek<Transfer[]>(P.tr) ?? [],
          peek<{ id: string }[]>(P.rev) ?? [],
          peek<Trip[]>(P.trp) ?? [],
        )
        shown.current.add(month)
      }
    }
    try {
      await flush()
      const [acc, bal, cat, rul, tx, tr, rev, trp] = await Promise.all([
        rest<Account[]>(P.acc),
        rest<AccountBalance[]>(P.bal),
        rest<Category[]>(P.cat),
        rest<Rule[]>(P.rul),
        rest<Transaction[]>(P.tx).catch(orEmpty<Transaction>),
        rest<Transfer[]>(P.tr).catch(orEmpty<Transfer>),
        rest<{ id: string }[]>(P.rev),
        // trips table comes with migration 004; before that, just show no trips.
        rest<Trip[]>(P.trp).catch(() => [] as Trip[]),
      ])
      apply(acc, bal, cat, rul, tx, tr, rev, trp)
      shown.current.add(month)
    } catch (e) {
      setError(isNetworkError(e) ? t('Tiada internet, dan data ni belum pernah disimpan dalam phone.') : e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [month, flush])

  useEffect(() => {
    if (session) void refresh()
  }, [session, refresh])

  // Pick up auto-logged entries when the app comes back to the foreground.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && getSession()) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [refresh])

  // While offline, check every 30s whether the connection is back.
  useEffect(() => {
    if (!net.offline && !outbox.length) return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && getSession()) void refresh()
    }, 30_000)
    return () => window.clearInterval(id)
  }, [net.offline, outbox.length, refresh])

  // Server data plus entries still waiting in the outbox.
  const transactions = useMemo(() => {
    const { from, to } = monthRange(month)
    const lo = Date.parse(from)
    const hi = Date.parse(to)
    const have = new Set(serverTx.map((x) => x.id))
    const extra = outbox
      .filter((i) => i.kind === 'tx' && !have.has(i.id))
      .map(pendingTx)
      .filter((x) => {
        const at = Date.parse(x.occurred_at)
        return at >= lo && at < hi
      })
    if (!extra.length) return serverTx
    return [...extra, ...serverTx].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
  }, [serverTx, outbox, month])

  const transfers = useMemo(() => {
    const { from, to } = monthRange(month)
    const lo = Date.parse(from)
    const hi = Date.parse(to)
    const have = new Set(serverTransfers.map((x) => x.id))
    const extra = outbox
      .filter((i) => i.kind === 'transfer' && !have.has(i.id))
      .map(pendingTransfer)
      .filter((x) => {
        const at = Date.parse(x.occurred_at)
        return at >= lo && at < hi
      })
    if (!extra.length) return serverTransfers
    return [...extra, ...serverTransfers].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
  }, [serverTransfers, outbox, month])

  // Balances move with queued entries right away (any month).
  const balances = useMemo(() => {
    if (!outbox.length) return serverBalances
    const delta = new Map<string, number>()
    const add = (id: string | null | undefined, v: number) => {
      if (id) delta.set(id, (delta.get(id) ?? 0) + v)
    }
    for (const item of outbox) {
      if (item.kind === 'tx') {
        const x = pendingTx(item)
        add(x.account_id, x.type === 'income' ? x.amount : -x.amount)
      } else {
        const x = pendingTransfer(item)
        add(x.from_account_id, -x.amount)
        add(x.to_account_id, x.amount)
      }
    }
    return serverBalances.map((b) =>
      delta.has(b.id) ? { ...b, balance: Math.round((b.balance + delta.get(b.id)!) * 100) / 100 } : b,
    )
  }, [serverBalances, outbox])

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
        const msg = isNetworkError(e) ? t(OFFLINE_EDIT_MSG) : e instanceof Error ? e.message : String(e)
        setError(msg)
        throw e
      }
      await refresh()
      return out
    },
    [refresh],
  )

  /** Edit an entry still in the outbox (no network needed). */
  const editQueued = useCallback(
    (id: string, data: Record<string, unknown>) => {
      setOutbox(outboxRef.current.map((x) => (x.id === id ? { ...x, body: { ...x.body, ...data }, error: undefined } : x)))
      void refresh()
    },
    [setOutbox, refresh],
  )

  const dropQueued = useCallback(
    (id: string) => {
      setOutbox(outboxRef.current.filter((x) => x.id !== id))
      return Promise.resolve()
    },
    [setOutbox],
  )

  const isQueued = (id?: string) => Boolean(id && outboxRef.current.some((x) => x.id === id))

  const saveTransaction = useCallback(
    (data: TxInput, id?: string): Promise<string | null> => {
      if (id && isQueued(id)) {
        editQueued(id, data)
        return Promise.resolve(id)
      }
      return run(async () => {
        if (id) {
          const rows = await rest<{ id: string }[]>(`transactions?id=eq.${id}`, { method: 'PATCH', body: json(data) })
          // A bill payment linked to this entry keeps the same amount (Goals shows it as "paid").
          if (typeof data.amount === 'number') {
            await rest(`bill_payments?transaction_id=eq.${id}`, { method: 'PATCH', body: json({ amount: data.amount }) }).catch(() => {})
          }
          return rows?.[0]?.id ?? id
        }
        // New entry: give it its id now, so it can be queued and sent later without duplicates.
        const nid = newId()
        if (getNetState().offline || navigator.onLine === false) {
          enqueue('tx', nid, data)
          return nid
        }
        try {
          await rest('transactions', { method: 'POST', body: json({ ...data, id: nid, source: 'manual' }) })
        } catch (e) {
          if (!isNetworkError(e)) throw e
          enqueue('tx', nid, data)
        }
        return nid
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, editQueued, enqueue],
  )

  const deleteTransaction = useCallback(
    (id: string) => (isQueued(id) ? dropQueued(id) : run(() => rest(`transactions?id=eq.${id}`, { method: 'DELETE' }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, dropQueued],
  )

  const saveTransfer = useCallback(
    (data: TransferInput, id?: string): Promise<unknown> => {
      if (id && isQueued(id)) {
        editQueued(id, data)
        return Promise.resolve(id)
      }
      return run(async () => {
        if (id) return rest(`transfers?id=eq.${id}`, { method: 'PATCH', body: json(data) })
        const nid = newId()
        if (getNetState().offline || navigator.onLine === false) return enqueue('transfer', nid, data)
        try {
          await rest('transfers', { method: 'POST', body: json({ ...data, id: nid, source: 'manual' }) })
        } catch (e) {
          if (!isNetworkError(e)) throw e
          enqueue('transfer', nid, data)
        }
        return nid
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, editQueued, enqueue],
  )

  const deleteTransfer = useCallback(
    (id: string) => (isQueued(id) ? dropQueued(id) : run(() => rest(`transfers?id=eq.${id}`, { method: 'DELETE' }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, dropQueued],
  )

  const convertToTransfer = useCallback(
    (tx: Transaction, otherAccountId: string) =>
      run(async () => {
        if (!tx.account_id) throw new Error('Rekod ni tiada akaun')
        if (tx.pending === 'queued') throw new Error(t('Tunggu rekod ni dihantar dulu.'))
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
        if (isQueued(tx.id)) await dropQueued(tx.id)
        else await rest(`transactions?id=eq.${tx.id}`, { method: 'DELETE' })
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run, dropQueued],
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
    offline: net.offline,
    cachedAt: net.cachedAt,
    pendingCount: outbox.length,
    failedCount: outbox.filter((x) => x.error).length,
  }

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLedger(): LedgerValue {
  const ctx = useContext(LedgerContext)
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider')
  return ctx
}
