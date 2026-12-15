// Row types for the finance schema (supabase/migrations/0002_finance.sql and later), as PostgREST
// returns them: snake_case columns, bigint cents as number, dates as 'YYYY-MM-DD' strings.
// The value lists below mirror the database check constraints (types.test.ts keeps them in sync).

/** First day of a month, 'YYYY-MM-DD' (see src/domain/month.ts). */
export type MonthStart = string
/** Calendar date, 'YYYY-MM-DD'. */
export type DateString = string
/** Timestamp with time zone, ISO 8601. */
export type Timestamp = string
/** Integer cents (ADR-005). */
export type Cents = number

/** 'business' = the Conta PJ, at most one per household (0007, ADR-031). */
export const ACCOUNT_TYPES = ['checking', 'savings', 'card', 'business'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const ITEM_KINDS = ['business_revenue', 'business_cost', 'personal_income', 'fixed', 'other_outflow'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export const ENTRY_STATUSES = ['pending', 'done'] as const
/** done = paid (outflows) or received (income). */
export type EntryStatus = (typeof ENTRY_STATUSES)[number]

export const TRANSACTION_TYPES = [
  'income',
  'expense',
  'transfer',
  'yield',
  'withdrawal',
  'adjustment',
  'preloaded_statement',
] as const
export type TransactionType = (typeof TRANSACTION_TYPES)[number]

// Percentage-based items (0005, ADR-026).
export const AMOUNT_TYPES = ['fixed', 'percent'] as const
export type AmountType = (typeof AMOUNT_TYPES)[number]

export const PERCENT_BASES = ['gross_revenue', 'net_profit', 'personal_income'] as const
export type PercentBase = (typeof PERCENT_BASES)[number]

// Budget groups (0006, ADR-030).
export const BUDGET_GROUP_KINDS = ['cards', 'daily', 'savings', 'items'] as const
export type BudgetGroupKind = (typeof BUDGET_GROUP_KINDS)[number]

/** A budget value: percent of the month's base (basis points) or a fixed amount (cents). */
export const BUDGET_VALUE_TYPES = ['percent', 'amount'] as const
export type BudgetValueType = (typeof BUDGET_VALUE_TYPES)[number]

/** Basis points: 1000 = 10%. */
export type BasisPoints = number

export type AccountRow = {
  id: string
  household_id: string
  type: AccountType
  name: string
  bank: string | null
  opening_balance_cents: Cents
  opening_date: DateString
  /** Savings boxes only. */
  goal_cents: Cents | null
  /** Cards only. */
  closing_day: number | null
  /** Cards only. */
  due_day: number | null
  /** A name from the account palette (ADR-041); null = the type's default. */
  color: string | null
  /** Savings boxes only, at most one per household (0018, ADR-056). */
  is_emergency_fund?: boolean
  follow_suggestion?: boolean
  no_yield?: boolean
  /** Cards only: false = out of use (0022, ADR-061). */
  in_use?: boolean
  archived: boolean
  created_at: Timestamp
}

export type CategoryRow = {
  id: string
  household_id: string
  name: string
  icon: string | null
  archived: boolean
  /** Migration 0021. */
  necessity: 'essential' | 'superfluous' | 'unclassified'
  created_at: Timestamp
}

export type RecurringItemRow = {
  id: string
  household_id: string
  kind: ItemKind
  name: string
  default_amount_cents: Cents
  start_month: MonthStart
  /** Last month the item appears in (inclusive); null = no end. */
  end_month: MonthStart | null
  /** Only on business_cost items. */
  is_owner_salary: boolean
  /** Only on personal_income items: a salary counts in renda pessoal (0015, ADR-050). */
  is_salary?: boolean
  category_id: string | null
  /** 0005: fixed = default_amount_cents; percent = percent of base, computed per month. */
  amount_type: AmountType
  /** Percent items only. */
  percent: BasisPoints | null
  /** Percent items only. */
  base: PercentBase | null
  /** Outflows only; null = the kind's default group (0006). */
  budget_group_id: string | null
  /** Outflows only: paying the item records a payment on this debt (0008). */
  debt_id: string | null
  /** Outflows only: day of the month it is due, 1–31; null = no due day (0010). */
  due_day?: number | null
  /** Who entered it (0020); stamped by the database. */
  created_by?: string | null
  created_at: Timestamp
}

/** Exactly one of amount_cents (fixed items) and percent (percent items) is set (0005). */
export type RecurringAmountRow = {
  id: string
  household_id: string
  recurring_item_id: string
  from_month: MonthStart
  amount_cents: Cents | null
  percent: BasisPoints | null
  /** Who entered it (0020); stamped by the database. */
  created_by?: string | null
  created_at: Timestamp
}

export type MonthEntryRow = {
  id: string
  household_id: string
  month: MonthStart
  /** Null = one-off item. */
  recurring_item_id: string | null
  kind: ItemKind
  /** Null on a recurring item's entry = use the item's name. */
  name: string | null
  /** Null on a recurring item's entry = use the current amount. */
  amount_cents: Cents | null
  status: EntryStatus
  transaction_id: string | null
  /** One-off outflows only; null = the kind's default group (0006). */
  budget_group_id: string | null
  /** One-off outflows only: paying it records a payment on this debt (0008). */
  debt_id: string | null
  /** One-off outflows only: day of the month it is due, 1–31 (0010). */
  due_day?: number | null
  /** Who entered it (0020); stamped by the database. */
  created_by?: string | null
  created_at: Timestamp
}

export type TransactionRow = {
  id: string
  household_id: string
  account_id: string
  date: DateString
  competence_month: MonthStart
  /** Signed from the account's point of view: positive in, negative out. */
  amount_cents: Cents
  type: TransactionType
  category_id: string | null
  description: string | null
  transfer_group: string | null
  /** Card only: statement due month. */
  invoice_month: MonthStart | null
  installment_number: number | null
  installment_count: number | null
  purchase_group: string | null
  month_entry_id: string | null
  debt_id: string | null
  import_batch: string | null
  created_by: string | null
  created_at: Timestamp
}

export type DebtRow = {
  id: string
  household_id: string
  name: string
  creditor: string | null
  /** Original amount. */
  total_cents: Cents
  start_month: MonthStart
  installment_cents: Cents | null
  installment_count: number | null
  archived: boolean
  created_at: Timestamp
}

export type DebtBalanceRow = {
  id: string
  household_id: string
  debt_id: string
  month: MonthStart
  balance_cents: Cents
  created_at: Timestamp
}

export type BudgetGroupRow = {
  id: string
  household_id: string
  name: string
  kind: BudgetGroupKind
  default_type: BudgetValueType
  /** Basis points (multiples of 10: one decimal) or cents. */
  default_value: number
  sort: number
  /** Items groups only. */
  archived: boolean
  created_at: Timestamp
}

export type BudgetMonthValueRow = {
  id: string
  household_id: string
  month: MonthStart
  budget_group_id: string
  value_type: BudgetValueType
  /** Basis points (multiples of 10) or cents. */
  value: number
  created_at: Timestamp
}

export type MonthSettingsRow = {
  id: string
  household_id: string
  month: MonthStart
  closed_at: Timestamp | null
  created_at: Timestamp
}
