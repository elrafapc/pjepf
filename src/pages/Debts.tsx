// Mais › Dívidas (T16, SCREENS.md §6): debts paid outside the cards, each with what is still owed
// (the bank's latest balance), how much is paid and when it was last updated. Paid-off debts are
// archived and listed apart.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { DebtFormSheet } from '../components/DebtSheets.tsx'
import { createDebt, listAllBalances, listDebts, type Debt, type DebtBalanceEntry, type DebtInput } from '../data/debts.ts'
import { getCurrentHousehold, type Household } from '../data/household.ts'
import { formatShare } from '../domain/budget.ts'
import { latestBalance, outstandingCents, percentPaid } from '../domain/debts.ts'
import { monthLabel } from '../domain/month.ts'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { Money } from '../ui/Money.tsx'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { ChevronLeftIcon, PlusIcon } from '../ui/icons.tsx'

const text = {
  title: 'Dívidas',
  back: 'Mais',
  help: 'Dívidas pagas fora do cartão. Atualize o saldo devedor todo mês pelo extrato do banco.',
  loading: 'Carregando…',
  noHousehold: 'Sua conta ainda não faz parte de um domicílio.',
  loadError: 'Não foi possível carregar as dívidas.',
  retry: 'Tentar de novo',
  saveError: 'Não foi possível salvar. Tente novamente.',
  open: 'Em aberto',
  archived: 'Quitadas',
  empty: 'Nenhuma dívida ainda.',
  add: 'Nova dívida',
  paid: 'Pago',
  creditor: (name: string) => `Credor: ${name}`,
  share: (share: string) => `${share} pago`,
  updated: (month: string) => `Atualizado em ${month}`,
  notUpdated: 'Sem saldo informado',
  open_: (name: string) => `Abrir ${name}`,
}

type Data = { household: Household | null; debts: Debt[]; balances: DebtBalanceEntry[] }

export default function Debts() {
  // undefined = loading; null = failed
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  useEffect(() => {
    let active = true
    Promise.all([getCurrentHousehold(), listDebts({ includeArchived: true }), listAllBalances()]).then(
      ([household, debts, balances]) => active && setData({ household, debts, balances }),
      () => active && setData(null),
    )
    return () => {
      active = false
    }
  }, [version])

  async function save(household: Household, input: DebtInput) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await createDebt(household.id, input)
      setAdding(false)
      setVersion((value) => value + 1)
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
  } else if (data.household === null) {
    body = <p className="t-body">{text.noHousehold}</p>
  } else {
    const { household, debts, balances } = data
    const open = debts.filter((debt) => !debt.archived)
    const archived = debts.filter((debt) => debt.archived)
    body = (
      <>
        <Card
          title={text.open}
          help={<InfoTip title={text.title} text={text.help} />}
        >
          {open.length === 0 ? (
            <p className="card__empty">{text.empty}</p>
          ) : (
            <DebtList debts={open} balances={balances} />
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setError(null)
              setAdding(true)
            }}
          >
            <PlusIcon size={20} />
            {text.add}
          </Button>
        </Card>
        {archived.length > 0 && (
          <Card title={text.archived}>
            <DebtList debts={archived} balances={balances} />
          </Card>
        )}
        {adding && (
          <DebtFormSheet busy={busy} error={error} onSave={(input) => void save(household, input)} onClose={() => setAdding(false)} />
        )}
      </>
    )
  }

  return (
    <div className="month-screen">
      <Link to="/mais" className="back-link">
        <ChevronLeftIcon size={20} />
        {text.back}
      </Link>
      <h1 className="t-title">{text.title}</h1>
      {body}
    </div>
  )
}

function DebtList({ debts, balances }: { debts: readonly Debt[]; balances: readonly DebtBalanceEntry[] }) {
  return (
    <ul className="item-list">
      {debts.map((debt) => {
        const own = balances.filter((balance) => balance.debtId === debt.id)
        const outstanding = outstandingCents(debt.originalCents, own)
        const latest = latestBalance(own)
        const meta = [
          debt.creditor ? text.creditor(debt.creditor) : null,
          text.share(formatShare(percentPaid(debt.originalCents, outstanding))),
          latest ? text.updated(monthLabel(latest.month)) : text.notUpdated,
        ].filter(Boolean)
        return (
          <li key={debt.id}>
            <Link to={`/mais/dividas/${debt.id}`} className="debt-row" aria-label={text.open_(debt.name)}>
              <span className="debt-row__head">
                <span className="debt-row__name t-heading">{debt.name}</span>
                <Money cents={outstanding} />
              </span>
              <ProgressBar goal label={text.paid} value={Math.max(debt.originalCents - outstanding, 0)} max={debt.originalCents} />
              <span className="debt-row__meta t-caption">{meta.join(' · ')}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
