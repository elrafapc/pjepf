// Contas (SCREENS.md §4): the business account (Conta PJ, ADR-031), the checking account, the
// savings boxes and the cards (T12; a card's
// statements open in src/pages/Cards.tsx).
// Every balance is opening balance + transactions (ADR-007); nothing here edits a balance.
// Daily expenses and adjustments in the statement open to be edited or deleted (T11a).

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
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
import { CardEditButton, CardFormSheet } from '../components/CardSheets.tsx'
import { TransactionList } from '../components/TransactionList.tsx'
import { TransactionSheet } from '../components/TransactionSheet.tsx'
import { createAccount, listAccounts, type Account } from '../data/accounts.ts'
import { createCard, isCard, removeCard, updateCard, type Card as CreditCard } from '../data/cards.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import {
  deleteManualTransaction,
  deposit,
  listMovements,
  listTransactions,
  localDate,
  reconcile,
  recordYield,
  updateManualTransaction,
  withdraw,
  type Transaction,
} from '../data/transactions.ts'
import { balancesByAccount } from '../domain/balances.ts'
import { openInvoiceMonth, statementDates, statementSummary } from '../domain/installments.ts'
import { addMonths, currentMonth, monthLabel } from '../domain/month.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { shortDate } from '../ui/format.ts'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { PlusIcon } from '../ui/icons.tsx'

const text = {
  title: 'Contas',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar as contas.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  business: 'Conta PJ',
  noBusiness: 'Nenhuma Conta PJ ainda.',
  createBusiness: 'Cadastrar Conta PJ',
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
  cards: 'Cartões',
  noCards: 'Nenhum cartão ainda.',
  createCard: 'Cadastrar cartão',
  newCard: 'Novo cartão',
  currentStatement: (month: string) => `Fatura atual · ${month}`,
  dates: (closing: string, due: string) => `fecha ${closing} · vence ${due}`,
  openCard: (name: string) => `Ver faturas de ${name}`,
  openCardLabel: 'Ver faturas',
}

type Data = {
  accounts: Account[]
  balances: Map<string, number>
  statement: Transaction[]
  /** The Conta PJ's transactions in the current month. */
  businessStatement: Transaction[]
  /** Every transaction of each card, by card id. */
  cardTransactions: Map<string, Transaction[]>
}

type Sheet =
  | { kind: 'new'; type: 'checking' | 'savings' | 'business' }
  | { kind: 'new-card' }
  | { kind: 'edit-card'; cardId: string }
  | { kind: 'reconcile'; accountId: string }
  | { kind: 'detail'; accountId: string }
  | { kind: 'move'; accountId: string; action: MovementAction }
  | { kind: 'transaction'; transaction: Transaction }

async function loadData(): Promise<Data> {
  const [accounts, movements] = await Promise.all([listAccounts(), listMovements()])
  const checking = accounts.find((account) => account.type === 'checking')
  const business = accounts.find((account) => account.type === 'business')
  const month = currentMonth()
  const cards = accounts.filter(isCard)
  const monthOf = (account: Account | undefined) =>
    account ? listTransactions({ accountId: account.id, from: month, before: addMonths(month, 1) }) : []
  const [statement, businessStatement, ...perCard] = await Promise.all([
    monthOf(checking),
    monthOf(business),
    ...cards.map((card) => listTransactions({ accountId: card.id })),
  ])
  const cardTransactions = new Map(cards.map((card, index) => [card.id, perCard[index] ?? []]))
  return {
    accounts,
    balances: balancesByAccount(accounts, movements),
    statement: statement ?? [],
    businessStatement: businessStatement ?? [],
    cardTransactions,
  }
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
  const money = useMoneyText()
  const checking = data.accounts.find((account) => account.type === 'checking') ?? null
  const business = data.accounts.find((account) => account.type === 'business') ?? null
  const boxes = data.accounts.filter((account) => account.type === 'savings')
  const cards = data.accounts.filter(isCard)
  const balanceOf = (account: Account) => data.balances.get(account.id) ?? account.openingBalanceCents
  const sheetCard = sheet?.kind === 'edit-card' ? cards.find((card) => card.id === sheet.cardId) : undefined
  const reconcileAccount = sheet?.kind === 'reconcile' ? data.accounts.find((account) => account.id === sheet.accountId) : undefined
  const sheetAccount =
    sheet && (sheet.kind === 'detail' || sheet.kind === 'move')
      ? data.accounts.find((account) => account.id === sheet.accountId)
      : undefined

  function saveAccount(type: 'checking' | 'savings' | 'business', values: AccountFormValues) {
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
  const today = localDate()

  function currentStatement(card: CreditCard) {
    const invoiceMonth = openInvoiceMonth(today, card)
    return {
      summary: statementSummary(data.cardTransactions.get(card.id) ?? [], invoiceMonth),
      dates: statementDates(invoiceMonth, card),
    }
  }

  return (
    <>
      {business ? (
        <Card title={text.business} aside={business.bank}>
          <p className="stat__label">{text.balance}</p>
          <p
            className={balanceOf(business) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
            aria-label={`${text.business} · ${text.balance}: ${money(balanceOf(business))}`}
          >
            <Money cents={balanceOf(business)} />
          </p>
          <div className="account-card__actions">
            <Button
              variant="secondary"
              aria-label={`${text.reconcile} da ${text.business}`}
              onClick={() => open({ kind: 'reconcile', accountId: business.id })}
            >
              {text.reconcile}
            </Button>
          </div>
          <h3 className="block__title account-card__subtitle">{text.statement(monthLabel(month))}</h3>
          {data.businessStatement.length === 0 ? (
            <p className="card__empty">{text.noStatement}</p>
          ) : (
            <TransactionList
              transactions={data.businessStatement}
              accountType="business"
              label={`${text.business} · ${text.statement(monthLabel(month))}`}
              onSelect={(transaction) => open({ kind: 'transaction', transaction })}
            />
          )}
        </Card>
      ) : (
        <Card title={text.business}>
          <p className="card__empty">{text.noBusiness}</p>
          <Button variant="secondary" onClick={() => open({ kind: 'new', type: 'business' })}>
            <PlusIcon size={20} />
            {text.createBusiness}
          </Button>
        </Card>
      )}

      {checking ? (
        <Card title={text.checking} aside={checking.bank}>
          <p className="stat__label">{text.balance}</p>
          <p
            className={balanceOf(checking) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
            aria-label={`${text.balance}: ${money(balanceOf(checking))}`}
          >
            <Money cents={balanceOf(checking)} />
          </p>
          <div className="account-card__actions">
            <Button variant="secondary" onClick={() => open({ kind: 'reconcile', accountId: checking.id })}>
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
                  aria-label={`${text.balance}: ${money(balanceOf(box))}`}
                >
                  <Money cents={balanceOf(box)} />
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

      <section className="block" aria-label={text.cards}>
        <h2 className="block__title">{text.cards}</h2>
        {cards.length === 0 ? (
          <Card>
            <p className="card__empty">{text.noCards}</p>
            <Button variant="secondary" onClick={() => open({ kind: 'new-card' })}>
              <PlusIcon size={20} />
              {text.createCard}
            </Button>
          </Card>
        ) : (
          <>
            {cards.map((card) => {
              const { summary, dates } = currentStatement(card)
              const label = text.currentStatement(monthLabel(summary.invoiceMonth))
              return (
                <Card
                  key={card.id}
                  title={card.name}
                  aside={
                    <>
                      {card.bank && <span>{card.bank}</span>}
                      <CardEditButton card={card} onClick={() => open({ kind: 'edit-card', cardId: card.id })} />
                    </>
                  }
                >
                  <p className="stat__label">{label}</p>
                  <p className="stat__amount num" aria-label={`${label}: ${money(summary.totalCents)}`}>
                    <Money cents={summary.totalCents} />
                  </p>
                  <p className="card__note tone-neutral">{text.dates(shortDate(dates.closingDate), shortDate(dates.dueDate))}</p>
                  <Link to={`/contas/cartoes/${card.id}`} className="btn btn--ghost" aria-label={text.openCard(card.name)}>
                    {text.openCardLabel}
                  </Link>
                </Card>
              )
            })}
            <Button variant="ghost" onClick={() => open({ kind: 'new-card' })}>
              <PlusIcon size={20} />
              {text.newCard}
            </Button>
          </>
        )}
      </section>

      {sheet?.kind === 'new-card' && (
        <CardFormSheet
          busy={busy}
          error={error}
          onSave={(values) => void run(() => createCard(household.id, values))}
          onClose={close}
        />
      )}
      {sheetCard && (
        <CardFormSheet
          card={sheetCard}
          hasHistory={(data.cardTransactions.get(sheetCard.id)?.length ?? 0) > 0}
          busy={busy}
          error={error}
          onSave={(values) => void run(() => updateCard(sheetCard, values))}
          onDelete={() => void run(() => removeCard(sheetCard))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'new' && (
        <AccountFormSheet
          type={sheet.type}
          busy={busy}
          error={error}
          onSave={(values) => saveAccount(sheet.type, values)}
          onClose={close}
        />
      )}
      {reconcileAccount && (
        <ReconcileSheet
          recordedCents={balanceOf(reconcileAccount)}
          busy={busy}
          error={error}
          onSave={(real) => void run(() => reconcile(reconcileAccount.id, real))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'transaction' && (
        <TransactionSheet
          transaction={sheet.transaction}
          accountType={sheet.transaction.accountId === business?.id ? 'business' : 'checking'}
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
