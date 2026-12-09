// Contas (SCREENS.md §4): the checking account and the savings boxes. Cards come in T12.
// Every balance is opening balance + transactions (ADR-007); nothing here edits a balance.
// Daily expenses and adjustments in the statement open to be edited or deleted (T11a).

import { useEffect, useRef, useState } from 'react'
import {
  AccountFormSheet,
  GoalBar,
  MovementSheet,
  ReconcileSheet,
  SavingsDetailSheet,
  type AccountFormValues,
  type MovementAction,
  type MovementValues,
} from '../components/AccountSheets.tsx'
import { TransactionList } from '../components/TransactionList.tsx'
import { TransactionSheet } from '../components/TransactionSheet.tsx'
import { createAccount, listAccounts, type Account } from '../data/accounts.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import {
  deleteManualTransaction,
  deposit,
  listMovements,
  listTransactions,
  reconcile,
  recordYield,
  updateManualTransaction,
  withdraw,
  type Transaction,
} from '../data/transactions.ts'
import { balancesByAccount } from '../domain/balances.ts'
import { addMonths, currentMonth, monthLabel } from '../domain/month.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { formatAmount } from '../ui/format.ts'
import { PlusIcon } from '../ui/icons.tsx'

const text = {
  title: 'Contas',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar as contas.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  checking: 'Conta corrente',
  balance: 'Saldo',
  reconcile: 'Conferir saldo',
  statement: (month: string) => `Extrato de ${month}`,
  noStatement: 'Nenhuma movimentação neste mês.',
  noChecking: 'Nenhuma conta corrente ainda.',
  createChecking: 'Cadastrar conta corrente',
  savings: 'Caixinhas',
  noSavings: 'Nenhuma caixinha ainda.',
  createSavings: 'Criar caixinha',
  newSavings: 'Nova caixinha',
  open: (name: string) => `Ver movimentos de ${name}`,
  openLabel: 'Ver movimentos',
  needsChecking: 'Cadastre a conta corrente antes de movimentar a caixinha.',
}

type Data = { accounts: Account[]; balances: Map<string, number>; statement: Transaction[] }

type Sheet =
  | { kind: 'new'; type: 'checking' | 'savings' }
  | { kind: 'reconcile' }
  | { kind: 'detail'; accountId: string }
  | { kind: 'move'; accountId: string; action: MovementAction }
  | { kind: 'transaction'; transaction: Transaction }

async function loadData(): Promise<Data> {
  const [accounts, movements] = await Promise.all([listAccounts(), listMovements()])
  const checking = accounts.find((account) => account.type === 'checking')
  const month = currentMonth()
  const statement = checking
    ? await listTransactions({ accountId: checking.id, from: month, before: addMonths(month, 1) })
    : []
  return { accounts, balances: balancesByAccount(accounts, movements), statement }
}

export default function Accounts() {
  // undefined = loading; null = the user belongs to no household / loading failed
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), loadData()]).then(
      ([currentHousehold, loaded]) => {
        if (!active) return
        setHousehold(currentHousehold)
        setData(loaded)
      },
      () => active && setData(null),
    )
    return () => {
      active = false
    }
  }, [version])

  const reload = () => setVersion((value) => value + 1)
  const retry = () => {
    setData(undefined)
    reload()
  }

  function open(next: Sheet) {
    setError(null)
    setSheet(next)
  }

  /** Runs one save at a time; closes the sheet and reloads when it worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setSheet(null)
      reload()
    } catch {
      setError(text.saveError)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  let body
  if (data === null) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button variant="secondary" onClick={retry}>
          {text.retry}
        </Button>
      </div>
    )
  } else if (data === undefined || household === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else if (household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    body = <AccountsBody household={household} data={data} sheet={sheet} busy={busy} error={error} open={open} close={() => setSheet(null)} run={run} />
  }

  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      {body}
    </div>
  )
}

type BodyProps = {
  household: Household
  data: Data
  sheet: Sheet | null
  busy: boolean
  error: string | null
  open: (sheet: Sheet) => void
  close: () => void
  run: (action: () => Promise<unknown>) => Promise<void>
}

function AccountsBody({ household, data, sheet, busy, error, open, close, run }: BodyProps) {
  const checking = data.accounts.find((account) => account.type === 'checking') ?? null
  const boxes = data.accounts.filter((account) => account.type === 'savings')
  const balanceOf = (account: Account) => data.balances.get(account.id) ?? account.openingBalanceCents
  const sheetAccount =
    sheet && (sheet.kind === 'detail' || sheet.kind === 'move')
      ? data.accounts.find((account) => account.id === sheet.accountId)
      : undefined

  function saveAccount(type: 'checking' | 'savings', values: AccountFormValues) {
    void run(() => createAccount(household.id, { type, ...values }))
  }

  function saveMovement(account: Account, action: MovementAction, values: MovementValues) {
    if (action === 'yield') {
      void run(() => recordYield(account, { amountCents: values.amountCents }))
      return
    }
    if (!checking) return
    void run(() =>
      action === 'deposit'
        ? deposit(checking, account, { amountCents: values.amountCents })
        : withdraw(account, checking, { amountCents: values.amountCents, reason: values.reason }),
    )
  }

  const month = currentMonth()

  return (
    <>
      {checking ? (
        <Card title={text.checking} aside={checking.bank}>
          <p className="stat__label">{text.balance}</p>
          <p
            className={balanceOf(checking) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
            aria-label={`${text.balance}: ${formatAmount(balanceOf(checking))}`}
          >
            {formatAmount(balanceOf(checking))}
          </p>
          <div className="account-card__actions">
            <Button variant="secondary" onClick={() => open({ kind: 'reconcile' })}>
              {text.reconcile}
            </Button>
          </div>
          <h3 className="block__title account-card__subtitle">{text.statement(monthLabel(month))}</h3>
          {data.statement.length === 0 ? (
            <p className="card__empty">{text.noStatement}</p>
          ) : (
            <TransactionList
              transactions={data.statement}
              accountType="checking"
              label={text.statement(monthLabel(month))}
              onSelect={(transaction) => open({ kind: 'transaction', transaction })}
            />
          )}
        </Card>
      ) : (
        <Card title={text.checking}>
          <p className="card__empty">{text.noChecking}</p>
          <Button variant="secondary" onClick={() => open({ kind: 'new', type: 'checking' })}>
            <PlusIcon size={20} />
            {text.createChecking}
          </Button>
        </Card>
      )}

      <section className="block" aria-label={text.savings}>
        <h2 className="block__title">{text.savings}</h2>
        {boxes.length === 0 ? (
          <Card>
            <p className="card__empty">{text.noSavings}</p>
            <Button variant="secondary" onClick={() => open({ kind: 'new', type: 'savings' })}>
              <PlusIcon size={20} />
              {text.createSavings}
            </Button>
          </Card>
        ) : (
          <>
            {boxes.map((box) => (
              <Card key={box.id} title={box.name} aside={box.bank}>
                <p
                  className={balanceOf(box) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
                  aria-label={`${text.balance}: ${formatAmount(balanceOf(box))}`}
                >
                  {formatAmount(balanceOf(box))}
                </p>
                {box.goalCents !== null && <GoalBar balanceCents={balanceOf(box)} goalCents={box.goalCents} />}
                <Button variant="ghost" aria-label={text.open(box.name)} onClick={() => open({ kind: 'detail', accountId: box.id })}>
                  {text.openLabel}
                </Button>
              </Card>
            ))}
            <Button variant="ghost" onClick={() => open({ kind: 'new', type: 'savings' })}>
              <PlusIcon size={20} />
              {text.newSavings}
            </Button>
          </>
        )}
      </section>

      {sheet?.kind === 'new' && (
        <AccountFormSheet
          type={sheet.type}
          busy={busy}
          error={error}
          onSave={(values) => saveAccount(sheet.type, values)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'reconcile' && checking && (
        <ReconcileSheet
          recordedCents={balanceOf(checking)}
          busy={busy}
          error={error}
          onSave={(real) => void run(() => reconcile(checking.id, real))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'transaction' && (
        <TransactionSheet
          transaction={sheet.transaction}
          busy={busy}
          error={error}
          onSave={(edit) => void run(() => updateManualTransaction(sheet.transaction.id, edit))}
          onDelete={() => void run(() => deleteManualTransaction(sheet.transaction.id))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'detail' && sheetAccount && (
        <SavingsDetailSheet
          account={sheetAccount}
          balanceCents={balanceOf(sheetAccount)}
          onAction={(action) => open({ kind: 'move', accountId: sheetAccount.id, action })}
          onClose={close}
        />
      )}
      {sheet?.kind === 'move' && sheetAccount && (
        <MovementSheet
          action={sheet.action}
          account={sheetAccount}
          balanceCents={balanceOf(sheetAccount)}
          busy={busy}
          error={sheet.action !== 'yield' && !checking ? text.needsChecking : error}
          onSave={(values) => saveMovement(sheetAccount, sheet.action, values)}
          onClose={close}
        />
      )}
    </>
  )
}
