export type AccountType = 'bank' | 'ewallet' | 'cash' | 'credit' | 'investment'
export type TxType = 'income' | 'expense'
export type TxSource = 'manual' | 'auto' | 'import' | 'ai'

export interface Account {
  id: string
  name: string
  type: AccountType
  opening_balance: number
  notify_apps: string[]
  sort: number
  archived: boolean
  in_total: boolean
  note: string
  logo_url?: string | null
  no_incoming_alerts?: boolean
}

export interface AccountBalance {
  id: string
  name: string
  type: AccountType
  sort: number
  archived: boolean
  in_total: boolean
  logo_url?: string | null
  balance: number
}

export interface Category {
  id: string
  name: string
  kind: 'income' | 'expense' | 'both'
  parent_id: string | null
  sort: number
}

export interface Transaction {
  id: string
  type: TxType
  amount: number
  account_id: string | null
  category_id: string
  subcategory_id: string | null
  note: string
  counterparty: string | null
  occurred_at: string
  exclude_from_reports: boolean
  source: TxSource
  raw: string | null
  trip_id?: string | null
  original_currency?: string | null
  original_amount?: number | null
  /** This income pays back that expense (a refund): counted off spending, not as income. */
  refund_of?: string | null
  payment_method?: PaymentMethod | null
  /** Added offline and not sent yet ('error': the server refused it). Never stored. */
  pending?: 'queued' | 'error'
}

export type PaymentMethod = 'cash' | 'qr' | 'card' | 'transfer'

export interface Trip {
  id: string
  name: string
  destination: string
  start_date: string
  end_date: string
  budget: number | null
  currency: string
  rate: number | null
  note: string
  archived: boolean
  cover_url?: string | null
}

export interface Transfer {
  id: string
  from_account_id: string
  to_account_id: string
  amount: number
  occurred_at: string
  note: string
  source: TxSource
  pending?: 'queued' | 'error'
}

export interface Rule {
  id: string
  priority: number
  name: string
  app: string | null
  direction: TxType | null
  pattern: string | null
  action: 'categorize' | 'skip'
  category_id: string | null
  subcategory_id: string | null
  enabled: boolean
}

export type IngestStatus = 'saved' | 'transfer' | 'review' | 'skipped' | 'duplicate' | 'error'

export interface IngestLog {
  id: string
  received_at: string
  app: string | null
  title: string | null
  body: string | null
  status: IngestStatus
  reason: string | null
  parsed: { amount: number | null; direction: TxType | null; counterparty: string | null } | null
  transaction_id: string | null
  transfer_id: string | null
  resolved: boolean
}

/** One row in the transaction list: either an income/expense or a transfer. */
export type FeedItem =
  | { kind: 'tx'; at: string; tx: Transaction }
  | { kind: 'transfer'; at: string; transfer: Transfer }
