// Contas (SCREENS.md §4): the checking account, the cards (T12; a card's statements open in
// src/pages/Cards.tsx), the savings boxes and the business account (Conta PJ, ADR-031).
// Every balance is opening balance + transactions (ADR-007); nothing here edits a balance.
// Daily expenses and adjustments in the statement open to be edited or deleted (T11a).

import { cardOwedMessage } from '../components/cardOwedMessage.ts'
import { cardShownInMonth } from '../domain/cardUse.ts'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AccountEditButton,
  AccountEditSheet,
  AccountFormSheet,
  GoalBar,
  ReconcileSheet,
  RecordValueSheet,
  WithdrawSheet,
  type AccountFormValues,
  type RecordMode,
} from '../components/AccountSheets.tsx'
import { CardEditButton, CardFormSheet } from '../components/CardSheets.tsx'
import { EmergencyFundSheet, EmergencyGoalSheet } from '../components/EmergencyFundSheet.tsx'
import { SetupHint } from '../components/SetupHint.tsx'
import { StatementToggle } from '../components/StatementToggle.tsx'
import { TransactionList } from '../components/TransactionList.tsx'
import { TransactionSheet } from '../components/TransactionSheet.tsx'
import { useOpenRequest } from '../components/useOpenRequest.ts'
import { useSetup } from '../components/useSetup.ts'
import { createAccount, listAccounts, markEmergencyFund, updateAccount, updateGoal, type Account } from '../data/accounts.ts'
import { CardStillOwedError, createCard, isCard, removeCard, updateCard, type Card as CreditCard } from '../data/cards.ts'
import { withFollowedGoal } from '../data/emergencyFund.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { getIncomeProfile } from '../data/profile.ts'
import { listLastYieldDates } from '../data/yields.ts'
import {
  deleteManualTransaction,
  deposit,
  listMovements,
  listTransactions,
  reconcile,
  updateManualTransaction,
  updateSavingsBalance,
  withdraw,
  type Transaction,
} from '../data/transactions.ts'
import { accountColor } from '../domain/accountColor.ts'
import { balancesByAccount } from '../domain/balances.ts'
import { statementDates, statementSummary } from '../domain/installments.ts'
import { addMonths, currentMonth, monthLabel, type Month } from '../domain/month.ts'
import { hasBusiness } from '../domain/profile.ts'
import type { SetupFacts } from '../domain/setup.ts'
import { Badge } from '../ui/Badge.tsx'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Card } from '../ui/Card.tsx'
import { shortDate } from '../ui/format.ts'
import { Money } from '../ui/Money.tsx'
import { MonthPicker } from '../ui/MonthPicker.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { InfoIcon, PlusIcon } from '../ui/icons.tsx'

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
  purchases: (month: string) => `Compras da fatura de ${month}`,
  noPurchases: 'Nenhum lançamento nesta fatura.',
  noStatement: 'Nenhuma movimentação neste mês.',
  noChecking: 'Nenhuma conta corrente ainda.',
  createChecking: 'Cadastrar conta corrente',
  savings: 'Caixinhas',
  noSavings: 'Nenhuma caixinha ainda.',
  createSavings: 'Criar caixinha',
  newSavings: 'Nova caixinha',
  emergencyFund: 'Fundo de emergência',
  emergencyBox: 'Reserva de emergência',
  record: (name: string) => `Registrar valor em ${name}`,
  recordLabel: 'Registrar valor',
  checkedOn: (date: string) => `Saldo conferido em ${date}`,
  withdraw: 'Resgatar',
  withdrawFrom: (name: string) => `Resgatar de ${name}`,
  needsChecking: 'Cadastre a conta corrente antes de movimentar a caixinha.',
  cards: 'Cartões',
  noCards: 'Nenhum cartão ainda.',
  outOfUse: 'Cartões fora de uso',
  createCard: 'Cadastrar cartão',
  newCard: 'Novo cartão',
  monthStatement: (due: string) => `Fatura do mês · vence ${due}`,
  noRecord: 'Sem registro',
  closes: (closing: string) => `fecha ${closing}`,
  openCard: (name: string) => `Ver faturas de ${name}`,
  openCardLabel: 'Ver faturas',
}

type Data = {
  accounts: Account[]
  balances: Map<string, number>
  /** The month the statements below are of. */
  month: Month
  /** The month's transactions of each account that is not a card, by account id. */
  statements: Map<string, Transaction[]>
  /** Every transaction of each card, by card id. */
  cardTransactions: Map<string, Transaction[]>
  /** Date of each savings box's last balance update or yield, by account id. */
  lastChecked: Map<string, string>
  /** The Conta PJ is shown (not a salary-only profile, ADR-051). */
  showBusiness: boolean
}

type Sheet =
  | { kind: 'new'; type: 'checking' | 'savings' | 'business'; emergency?: { name: string; goalCents: number } }
  | { kind: 'emergency' }
  | { kind: 'emergency-goal'; accountId: string; goalCents: number; suggestionCents: number }
  | { kind: 'new-card' }
  | { kind: 'edit-card'; cardId: string }
  | { kind: 'edit-account'; accountId: string }
  | { kind: 'reconcile'; accountId: string }
  | { kind: 'record'; accountId: string; mode: RecordMode }
  | { kind: 'withdraw'; accountId: string }
  | { kind: 'transaction'; transaction: Transaction }

/** The sheet "?abrir=…" asks for (links from hints and first steps). */
function requestedSheet(request: string | null, accounts: Account[]): Sheet | null {
  if (request === 'cartao') return { kind: 'new-card' }
  if (request === 'caixinha') return { kind: 'new', type: 'savings' }
  if (request === 'fundo') return { kind: 'emergency' }
  if (request?.startsWith('saldo-caixinha:')) {
    const box = accounts.find((account) => account.type === 'savings' && request === `saldo-caixinha:${account.id}`)
    return box ? { kind: 'record', accountId: box.id, mode: 'balance' } : null
  }
  if (request !== 'saldo') return null
  const checking = accounts.find((account) => account.type === 'checking')
  return checking ? { kind: 'reconcile', accountId: checking.id } : { kind: 'new', type: 'checking' }
}

async function loadData(month: Month): Promise<Data> {
  const [accounts, movements, profile, lastChecked] = await Promise.all([
    listAccounts().then(withFollowedGoal),
    listMovements(),
    // Unknown shows everything.
    getIncomeProfile().catch(() => null),
    // Only a caption under each box.
    listLastYieldDates().catch(() => new Map<string, string>()),
  ])
  const cards = accounts.filter(isCard)
  const others = accounts.filter((account) => account.type !== 'card')
  const [perAccount, perCard] = await Promise.all([
    Promise.all(others.map((account) => listTransactions({ accountId: account.id, from: month, before: addMonths(month, 1) }))),
    Promise.all(cards.map((card) => listTransactions({ accountId: card.id }))),
  ])
  return {
    accounts,
    balances: balancesByAccount(accounts, movements),
    month,
    lastChecked,
    showBusiness: hasBusiness(profile),
    statements: new Map(others.map((account, index) => [account.id, perAccount[index] ?? []])),
    cardTransactions: new Map(cards.map((card, index) => [card.id, perCard[index] ?? []])),
  }
}

export default function Accounts() {
  // undefined = loading; null = the user belongs to no household / loading failed
  const [household, setHousehold] = useState<Household | null | undefined>(undefined)
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [month, setMonth] = useState(currentMonth)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  const { request, done } = useOpenRequest()
  const money = useMoneyText()
  const setup = useSetup(data)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), loadData(month)]).then(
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
  }, [version, month])

  const reload = () => setVersion((value) => value + 1)
  const retry = () => {
    setData(undefined)
    reload()
  }

  function open(next: Sheet) {
    setError(null)
    setSheet(next)
  }

  function close() {
    setSheet(null)
    done()
  }

  /** Runs one save at a time; closes the sheet and reloads when it worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      close()
      reload()
    } catch (failure) {
      setError(failure instanceof CardStillOwedError ? cardOwedMessage(failure.pending, money) : text.saveError)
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
    body = (
      <AccountsBody
        household={household}
        data={data}
        setup={setup}
        sheet={sheet ?? requestedSheet(request, data.accounts)}
        busy={busy}
        error={error}
        open={open}
        close={close}
        run={run}
        reload={reload}
      />
    )
  }

  return (
    <div className="month-screen">
      <h1 className="t-title">{text.title}</h1>
      <MonthPicker month={month} onChange={setMonth} />
      {body}
    </div>
  )
}

type BodyProps = {
  household: Household
  data: Data
  setup: SetupFacts | null
  sheet: Sheet | null
  busy: boolean
  error: string | null
  open: (sheet: Sheet) => void
  close: () => void
  run: (action: () => Promise<unknown>) => Promise<void>
  reload: () => void
}

function AccountsBody({ household, data, setup, sheet, busy, error, open, close, run, reload }: BodyProps) {
  const money = useMoneyText()
  const checking = data.accounts.find((account) => account.type === 'checking') ?? null
  const business = data.accounts.find((account) => account.type === 'business') ?? null
  const boxes = data.accounts.filter((account) => account.type === 'savings')
  const cards = data.accounts.filter(isCard)
  // A card out of use shows only in a month with something on it (ADR-061); the others are
  // listed by name, so they can be turned on again from any month.
  const shownCards = cards.filter((card) => cardShownInMonth(card, data.cardTransactions.get(card.id) ?? [], data.month))
  const restingCards = cards.filter((card) => !shownCards.includes(card))
  const balanceOf = (account: Account) => data.balances.get(account.id) ?? account.openingBalanceCents
  const editAccount = sheet?.kind === 'edit-account' ? data.accounts.find((account) => account.id === sheet.accountId) : undefined
  const goalBox = sheet?.kind === 'emergency-goal' ? boxes.find((box) => box.id === sheet.accountId) : undefined
  const sheetCard = sheet?.kind === 'edit-card' ? cards.find((card) => card.id === sheet.cardId) : undefined
  const reconcileAccount = sheet?.kind === 'reconcile' ? data.accounts.find((account) => account.id === sheet.accountId) : undefined
  const sheetAccount =
    sheet && (sheet.kind === 'record' || sheet.kind === 'withdraw')
      ? data.accounts.find((account) => account.id === sheet.accountId)
      : undefined

  function saveAccount(type: 'checking' | 'savings' | 'business', values: AccountFormValues) {
    void run(() => createAccount(household.id, { type, ...values }))
  }

  const month = data.month
  // A card shows the statement due in the selected month (ADR-045).
  function shownStatement(card: CreditCard) {
    const invoiceMonth = month
    const transactions = data.cardTransactions.get(card.id) ?? []
    return {
      summary: statementSummary(transactions, invoiceMonth),
      dates: statementDates(invoiceMonth, card),
      // Everything on the statement but its payments.
      entries: transactions.filter((t) => t.invoiceMonth === invoiceMonth && t.type !== 'transfer'),
    }
  }

  const editButton = (account: Account) => (
    <AccountEditButton account={account} onClick={() => open({ kind: 'edit-account', accountId: account.id })} />
  )
  const aside = (account: Account) => (
    <>
      {account.bank && <span>{account.bank}</span>}
      {editButton(account)}
    </>
  )

  /** The collapsible statement of an account that is not a card. */
  function statement(account: Account, label: string) {
    const transactions = data.statements.get(account.id) ?? []
    return (
      <StatementToggle key={account.id} accountId={account.id} accountName={account.name} count={transactions.length}>
        <h3 className="block__title account-card__subtitle">{text.statement(monthLabel(month))}</h3>
        {transactions.length === 0 ? (
          <p className="card__empty">{text.noStatement}</p>
        ) : (
          <TransactionList
            transactions={transactions}
            accountType={account.type}
            label={label}
            onSelect={account.type === 'savings' ? undefined : (transaction) => open({ kind: 'transaction', transaction })}
          />
        )}
      </StatementToggle>
    )
  }

  return (
    <>
      {checking ? (
        <Card title={text.checking} accent={accountColor(checking, 'checking')} aside={aside(checking)}>
          <p className="stat__label">{text.balance}</p>
          <p
            className={balanceOf(checking) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
            aria-label={`${text.balance}: ${money(balanceOf(checking))}`}
          >
            <Money cents={balanceOf(checking)} />
          </p>
          <SetupHint block="checking" facts={setup} />
          <ButtonGroup className="account-card__actions">
            <Button variant="secondary" onClick={() => open({ kind: 'reconcile', accountId: checking.id })}>
              {text.reconcile}
            </Button>
          </ButtonGroup>
          {statement(checking, text.statement(monthLabel(month)))}
        </Card>
      ) : (
        <Card title={text.checking}>
          <SetupHint block="checking" facts={setup}>
            <p className="card__empty">{text.noChecking}</p>
            <Button variant="secondary" onClick={() => open({ kind: 'new', type: 'checking' })}>
              <PlusIcon size={20} />
              {text.createChecking}
            </Button>
          </SetupHint>
        </Card>
      )}

      <section className="block" aria-label={text.cards}>
        <h2 className="block__title">{text.cards}</h2>
        {cards.length === 0 ? (
          <SetupHint block="cards" facts={setup}>
            <Card>
              <p className="card__empty">{text.noCards}</p>
              <Button variant="secondary" onClick={() => open({ kind: 'new-card' })}>
                <PlusIcon size={20} />
                {text.createCard}
              </Button>
            </Card>
          </SetupHint>
        ) : (
          <>
            <SetupHint block="cards" facts={setup} />
            {shownCards.map((card) => {
              const { summary, dates, entries } = shownStatement(card)
              const invoice = monthLabel(summary.invoiceMonth)
              const label = text.monthStatement(shortDate(dates.dueDate))
              return (
                <Card
                  key={card.id}
                  title={card.name}
                  accent={accountColor(card, 'card')}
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
                  <p className="card__note tone-neutral">{text.closes(shortDate(dates.closingDate))}</p>
                  {!summary.recorded && <Badge>{text.noRecord}</Badge>}
                  <Link to={`/contas/cartoes/${card.id}`} className="btn btn--ghost" aria-label={text.openCard(card.name)}>
                    {text.openCardLabel}
                  </Link>
                  <StatementToggle accountId={card.id} accountName={card.name} count={entries.length}>
                    <h3 className="block__title account-card__subtitle">{text.purchases(invoice)}</h3>
                    {entries.length === 0 ? (
                      <p className="card__empty">{text.noPurchases}</p>
                    ) : (
                      <TransactionList transactions={entries} accountType="card" label={`${card.name} · ${text.purchases(invoice)}`} />
                    )}
                  </StatementToggle>
                </Card>
              )
            })}
            <Button variant="ghost" onClick={() => open({ kind: 'new-card' })}>
              <PlusIcon size={20} />
              {text.newCard}
            </Button>
            {restingCards.length > 0 && (
              <Card title={text.outOfUse}>
                <ul className="resting-cards">
                  {restingCards.map((card) => (
                    <li key={card.id} className="resting-cards__row">
                      <Link to={`/contas/cartoes/${card.id}`} className="resting-cards__name" aria-label={text.openCard(card.name)}>
                        {card.name}
                      </Link>
                      <CardEditButton card={card} onClick={() => open({ kind: 'edit-card', cardId: card.id })} />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
      </section>

      <section className="block" aria-label={text.savings}>
        <h2 className="block__title">{text.savings}</h2>
        <Button variant="ghost" onClick={() => open({ kind: 'emergency' })}>
          <InfoIcon size={20} />
          {text.emergencyFund}
        </Button>
        {boxes.length === 0 ? (
          <SetupHint block="savings" facts={setup}>
            <Card>
              <p className="card__empty">{text.noSavings}</p>
              <Button variant="secondary" onClick={() => open({ kind: 'new', type: 'savings' })}>
                <PlusIcon size={20} />
                {text.createSavings}
              </Button>
            </Card>
          </SetupHint>
        ) : (
          <>
            {boxes.map((box) => (
              <Card key={box.id} title={box.name} accent={accountColor(box, 'savings')} aside={aside(box)}>
                {box.isEmergencyFund && <Badge>{text.emergencyBox}</Badge>}
                <p
                  className={balanceOf(box) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
                  aria-label={`${text.balance}: ${money(balanceOf(box))}`}
                >
                  <Money cents={balanceOf(box)} />
                </p>
                {box.goalCents !== null && <GoalBar balanceCents={balanceOf(box)} goalCents={box.goalCents} />}
                {data.lastChecked.has(box.id) && (
                  <p className="card__note tone-neutral">{text.checkedOn(shortDate(data.lastChecked.get(box.id)!))}</p>
                )}
                <ButtonGroup className="account-card__actions">
                  <Button
                    variant="secondary"
                    className="btn--danger"
                    aria-label={text.withdrawFrom(box.name)}
                    onClick={() => open({ kind: 'withdraw', accountId: box.id })}
                  >
                    {text.withdraw}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={text.record(box.name)}
                    onClick={() => open({ kind: 'record', accountId: box.id, mode: 'deposit' })}
                  >
                    {text.recordLabel}
                  </Button>
                </ButtonGroup>
                {statement(box, `${box.name} · ${text.statement(monthLabel(month))}`)}
              </Card>
            ))}
            <Button variant="ghost" onClick={() => open({ kind: 'new', type: 'savings' })}>
              <PlusIcon size={20} />
              {text.newSavings}
            </Button>
          </>
        )}
      </section>

      {!data.showBusiness ? null : business ? (
        <Card title={text.business} accent={accountColor(business, 'business')} aside={aside(business)}>
          <p className="stat__label">{text.balance}</p>
          <p
            className={balanceOf(business) < 0 ? 'stat__amount stat__amount--negative' : 'stat__amount'}
            aria-label={`${text.business} · ${text.balance}: ${money(balanceOf(business))}`}
          >
            <Money cents={balanceOf(business)} />
          </p>
          <ButtonGroup className="account-card__actions">
            <Button
              variant="secondary"
              aria-label={`${text.reconcile} da ${text.business}`}
              onClick={() => open({ kind: 'reconcile', accountId: business.id })}
            >
              {text.reconcile}
            </Button>
          </ButtonGroup>
          {statement(business, `${text.business} · ${text.statement(monthLabel(month))}`)}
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
      {editAccount && (
        <AccountEditSheet
          account={editAccount}
          busy={busy}
          error={error}
          onSave={(values) => void run(() => updateAccount(editAccount.id, values))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'new' && (
        <AccountFormSheet
          type={sheet.type}
          emergency={sheet.emergency}
          busy={busy}
          error={error}
          onSave={(values) => saveAccount(sheet.type, values)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'emergency' && (
        <EmergencyFundSheet
          householdId={household.id}
          boxes={boxes}
          balanceOf={balanceOf}
          busy={busy}
          error={error}
          onCreate={(goalCents) =>
            open({ kind: 'new', type: 'savings', emergency: { name: text.emergencyBox, goalCents } })
          }
          onMark={(box) => void run(() => markEmergencyFund(box))}
          onAdjust={(box, suggestionCents) =>
            open({ kind: 'emergency-goal', accountId: box.id, goalCents: suggestionCents || (box.goalCents ?? 0), suggestionCents })
          }
          onGoalChanged={reload}
          onClose={close}
        />
      )}
      {sheet?.kind === 'emergency-goal' && goalBox && (
        <EmergencyGoalSheet
          initialGoalCents={sheet.goalCents}
          follows={Boolean(goalBox.followSuggestion)}
          busy={busy}
          error={error}
          onSave={(goalCents) =>
            // A goal of one's own stops following the suggestion.
            void run(() =>
              goalBox.followSuggestion && goalCents !== sheet.suggestionCents
                ? updateGoal(goalBox, goalCents, false)
                : updateGoal(goalBox, goalCents),
            )
          }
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
      {sheet?.kind === 'record' && sheetAccount && (
        <RecordValueSheet
          account={sheetAccount}
          mode={sheet.mode}
          needsChecking={checking ? null : text.needsChecking}
          busy={busy}
          error={error}
          onDeposit={(values) => {
            if (checking) void run(() => deposit(checking, sheetAccount, values))
          }}
          onUpdate={(values) => void run(() => updateSavingsBalance(sheetAccount, values))}
          onClose={close}
        />
      )}
      {sheet?.kind === 'withdraw' && sheetAccount && (
        <WithdrawSheet
          account={sheetAccount}
          balanceCents={balanceOf(sheetAccount)}
          busy={busy}
          error={checking ? error : text.needsChecking}
          onSave={(values) => {
            if (checking) void run(() => withdraw(sheetAccount, checking, values))
          }}
          onClose={close}
        />
      )}
    </>
  )
}
