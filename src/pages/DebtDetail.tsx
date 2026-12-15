// Mais › Dívidas › one debt (T16, SCREENS.md §6): what is owed, "Atualizar saldo do mês", the
// pace at which it is going down, the balance evolution and the payments made through linked
// plan items. The balance is always typed from the bank statement: no interest, no schedule.

import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AuthorNote } from '../components/AuthorNote.tsx'
import { BalanceChart } from '../components/BalanceChart.tsx'
import { BalanceSheet, DebtFormSheet } from '../components/DebtSheets.tsx'
import {
  createBalance,
  DebtBalanceExistsError,
  deleteBalance,
  getDebt,
  listBalances,
  listPayments,
  setDebtArchived,
  updateBalance,
  updateDebt,
  type Debt,
  type DebtBalanceEntry,
  type DebtInput,
} from '../data/debts.ts'
import type { Transaction } from '../data/transactions.ts'
import { formatShare } from '../domain/budget.ts'
import { debtPace, isPaidOff, latestBalance, outstandingCents, percentPaid, PACE_WINDOW } from '../domain/debts.ts'
import { addMonths, compareMonths, currentMonth, monthLabel, type Month } from '../domain/month.ts'
import { useCrumbName } from '../ui/breadcrumbContext.ts'
import { Button } from '../ui/Button.tsx'
import { ButtonGroup } from '../ui/ButtonGroup.tsx'
import { Card } from '../ui/Card.tsx'
import { Money } from '../ui/Money.tsx'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'
import { ChevronLeftIcon, PlusIcon } from '../ui/icons.tsx'

const text = {
  back: 'Dívidas',
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar a dívida.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  monthTaken: 'Já existe um saldo neste mês. Edite o que existe.',
  owed: 'Saldo devedor',
  paidShare: (share: string) => `${share} pago`,
  paid: 'Pago',
  original: 'Valor original',
  creditor: 'Credor',
  start: 'Início',
  installment: (amount: string, count: number | null) => (count ? `${count}× de ${amount}` : `Parcela de ${amount}`),
  installmentCount: (count: number) => `${count} parcelas`,
  updated: (month: string) => `Último saldo: ${month}`,
  notUpdated: 'Nenhum saldo informado ainda. O valor acima é o original.',
  archivedNote: 'Dívida arquivada: não aparece na lista de em aberto nem ao vincular itens.',
  updateBalance: 'Atualizar saldo do mês',
  edit: 'Editar dívida',
  archive: 'Arquivar dívida quitada',
  unarchive: 'Reativar dívida',
  paceTitle: 'Ritmo',
  paceNeedsTwo: 'Informe pelo menos dois saldos para estimar o ritmo.',
  paceNoFall: 'O saldo não caiu nos últimos saldos informados.',
  paceDone: 'Dívida quitada.',
  paceAverage: (amount: string, count: number) => `Redução média de ${amount} por mês nos últimos ${count} saldos.`,
  paceEstimate: (months: number, month: string) =>
    `No ritmo atual, quitada em ~${months} ${months === 1 ? 'mês' : 'meses'} (${month})`,
  evolution: 'Evolução do saldo',
  balances: 'Saldos informados',
  noBalances: 'Nenhum saldo informado.',
  editBalance: (month: string, amount: string) => `Editar saldo de ${month}, ${amount}`,
  payments: 'Pagamentos',
  paymentsHelp: 'Itens de Saídas vinculados a esta dívida aparecem aqui quando são pagos.',
  noPayments: 'Nenhum pagamento vinculado.',
  totalPaid: 'Total pago pelo app',
}

/** "2026-12-08" → "08/12/2026". */
function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
}

type Sheet = { kind: 'edit' } | { kind: 'balance'; balance?: DebtBalanceEntry }
type Data = { debt: Debt; balances: DebtBalanceEntry[]; payments: Transaction[] }

export default function DebtDetail() {
  const { id = '' } = useParams()
  // undefined = loading; null = failed
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)
  useCrumbName(data?.debt.name)

  useEffect(() => {
    let active = true
    Promise.all([getDebt(id), listBalances(id), listPayments(id)]).then(
      ([debt, balances, payments]) => active && setData({ debt, balances, payments }),
      () => active && setData(null),
    )
    return () => {
      active = false
    }
  }, [id, version])

  /** Runs one save at a time; closes the sheet and reloads when it worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setSheet(null)
      setVersion((value) => value + 1)
    } catch (failure) {
      setError(failure instanceof DebtBalanceExistsError ? text.monthTaken : text.saveError)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  function open(next: Sheet) {
    setError(null)
    setSheet(next)
  }

  let body
  if (data === null) {
    body = (
      <div role="alert" className="month-screen">
        <p className="t-body">{text.loadError}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setData(undefined)
            setVersion((value) => value + 1)
          }}
        >
          {text.retry}
        </Button>
      </div>
    )
  } else if (data === undefined) {
    body = <p className="t-body tone-neutral">{text.loading}</p>
  } else {
    const { debt, balances, payments } = data
    body = (
      <DebtBody
        debt={debt}
        balances={balances}
        payments={payments}
        busy={busy}
        error={error}
        sheet={sheet}
        onOpen={open}
        onClose={() => setSheet(null)}
        onSaveDebt={(input) => void run(() => updateDebt(debt.id, input))}
        onSaveBalance={(month, cents, existing) =>
          void run(() => (existing ? updateBalance(existing.id, cents) : createBalance(debt, month, cents)))
        }
        onDeleteBalance={(balance) => void run(() => deleteBalance(balance.id))}
        onArchive={(archived) => void run(() => setDebtArchived(debt.id, archived))}
      />
    )
  }

  return (
    <div className="month-screen">
      <Link to="/mais/dividas" className="back-link">
        <ChevronLeftIcon size={20} />
        {text.back}
      </Link>
      {data && <h1 className="t-title">{data.debt.name}</h1>}
      {body}
    </div>
  )
}

type DebtBodyProps = {
  debt: Debt
  balances: DebtBalanceEntry[]
  payments: Transaction[]
  busy: boolean
  error: string | null
  sheet: Sheet | null
  onOpen: (sheet: Sheet) => void
  onClose: () => void
  onSaveDebt: (input: DebtInput) => void
  onSaveBalance: (month: Month, cents: number, existing?: DebtBalanceEntry) => void
  onDeleteBalance: (balance: DebtBalanceEntry) => void
  onArchive: (archived: boolean) => void
}

function DebtBody({
  debt,
  balances,
  payments,
  busy,
  error,
  sheet,
  onOpen,
  onClose,
  onSaveDebt,
  onSaveBalance,
  onDeleteBalance,
  onArchive,
}: DebtBodyProps) {
  const money = useMoneyText()
  const outstanding = outstandingCents(debt.originalCents, balances)
  const latest = latestBalance(balances)
  const paidOff = isPaidOff(debt.originalCents, balances)
  const pace = debtPace(balances)
  const taken = balances.map((balance) => balance.month)
  const newestFirst = [...balances].sort((a, b) => compareMonths(b.month, a.month))
  const totalPaid = payments.reduce((sum, payment) => sum - payment.amountCents, 0)

  // The month "Atualizar saldo do mês" starts on: this one, or the latest before it without a balance.
  let suggested: Month = currentMonth()
  for (let step = 0; taken.includes(suggested) && step < 36; step++) suggested = addMonths(suggested, -1)

  const details = [
    debt.creditor ? `${text.creditor}: ${debt.creditor}` : null,
    `${text.start}: ${monthLabel(debt.startMonth)}`,
    debt.installmentCents
      ? text.installment(money(debt.installmentCents), debt.installmentCount)
      : debt.installmentCount
        ? text.installmentCount(debt.installmentCount)
        : null,
  ].filter(Boolean)

  let paceText: string
  if (paidOff) paceText = text.paceDone
  else if (balances.length < 2) paceText = text.paceNeedsTwo
  else if (!pace) paceText = text.paceNoFall
  else paceText = text.paceEstimate(pace.monthsLeft, monthLabel(pace.payoffMonth))

  return (
    <>
      {debt.archived && <p className="card__note tone-neutral">{text.archivedNote}</p>}
      <Card title={text.owed}>
        <p className="stat__amount">
          <Money cents={outstanding} />
        </p>
        <ProgressBar
          goal
          label={text.paidShare(formatShare(percentPaid(debt.originalCents, outstanding)))}
          value={Math.max(debt.originalCents - outstanding, 0)}
          max={debt.originalCents}
        />
        <p className="t-caption tone-neutral">
          {text.original}: {money(debt.originalCents)} · {latest ? text.updated(monthLabel(latest.month)) : text.notUpdated}
        </p>
        <p className="t-caption tone-neutral">{details.join(' · ')}</p>
        {error && !sheet && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <ButtonGroup>
          {!debt.archived && (
            <Button disabled={busy} onClick={() => onOpen({ kind: 'balance' })}>
              {text.updateBalance}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => onOpen({ kind: 'edit' })}>
            {text.edit}
          </Button>
          {(paidOff || debt.archived) && (
            <Button variant="ghost" disabled={busy} onClick={() => onArchive(!debt.archived)}>
              {debt.archived ? text.unarchive : text.archive}
            </Button>
          )}
        </ButtonGroup>
      </Card>

      <Card title={text.paceTitle}>
        <p className="t-body">{paceText}</p>
        {pace && !paidOff && (
          <p className="t-caption tone-neutral">
            {text.paceAverage(money(pace.monthlyReductionCents), Math.min(balances.length, PACE_WINDOW))}
          </p>
        )}
      </Card>

      <Card title={text.evolution}>
        {balances.length === 0 ? <p className="card__empty">{text.noBalances}</p> : <BalanceChart balances={balances} />}
      </Card>

      <Card title={text.balances}>
        {newestFirst.length === 0 ? (
          <p className="card__empty">{text.noBalances}</p>
        ) : (
          <ul className="item-list">
            {newestFirst.map((balance) => (
              <li key={balance.id}>
                <button
                  type="button"
                  className="category-row"
                  aria-label={text.editBalance(monthLabel(balance.month), money(balance.balanceCents))}
                  onClick={() => onOpen({ kind: 'balance', balance })}
                >
                  <span className="category-row__name">{monthLabel(balance.month)}</span>
                  <Money cents={balance.balanceCents} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!debt.archived && (
          <Button variant="ghost" disabled={busy} onClick={() => onOpen({ kind: 'balance' })}>
            <PlusIcon size={20} />
            {text.updateBalance}
          </Button>
        )}
      </Card>

      <Card title={text.payments} aside={payments.length > 0 ? <Money cents={totalPaid} /> : undefined}>
        {payments.length === 0 ? (
          <>
            <p className="card__empty">{text.noPayments}</p>
            <p className="t-caption tone-neutral">{text.paymentsHelp}</p>
          </>
        ) : (
          <ul className="item-list">
            {payments.map((payment) => (
              <li key={payment.id} className="debt-row">
                <span className="debt-row__head">
                  <span className="debt-row__name t-body">{payment.description ?? text.paid}</span>
                  <Money cents={-payment.amountCents} />
                </span>
                <span className="debt-row__meta t-caption">
                  {shortDate(payment.date)} <AuthorNote createdBy={payment.createdBy} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {sheet?.kind === 'edit' && (
        <DebtFormSheet debt={debt} busy={busy} error={error} onSave={onSaveDebt} onClose={onClose} />
      )}
      {sheet?.kind === 'balance' && (
        <BalanceSheet
          key={sheet.balance?.id ?? 'new'}
          balance={sheet.balance}
          month={suggested}
          taken={taken}
          from={debt.startMonth}
          busy={busy}
          error={error}
          onSave={({ month, balanceCents }) => onSaveBalance(month, balanceCents, sheet.balance)}
          onDelete={sheet.balance ? () => onDeleteBalance(sheet.balance as DebtBalanceEntry) : undefined}
          onClose={onClose}
        />
      )}
    </>
  )
}
