// "Projeção do fim do mês" (SCREENS.md, ADR-025): what the checking account should hold on the
// last day of the month. First card of Mês → Plano now, and of Início with T17.

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Projection } from '../domain/projection.ts'
import { Card } from '../ui/Card.tsx'
import { InfoTip } from '../ui/InfoTip.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Projeção do fim do mês',
  help: 'Quanto deve sobrar na conta corrente no fim do mês, com o que falta receber e pagar.',
  balance: 'Saldo atual da conta corrente',
  toReceive: 'Entradas a receber',
  toPay: 'Saídas a pagar',
  daily: 'Dia a dia restante',
  savings: 'Poupança a transferir',
  result: 'Saldo projetado no fim do mês',
  shortfall: (amount: string) => `▲ Vai faltar ${amount}`,
  noChecking: 'Cadastre a conta corrente para ver a projeção.',
  goToAccounts: 'Ir para Contas',
}

/** "+ R$ 10,00" / "− R$ 10,00": the sign of the line, then the amount. */
function SignedLine({ sign, cents }: { sign: '+' | '−'; cents: number }) {
  return cents === 0 ? <Money cents={0} /> : <><span className="num">{sign} </span><Money cents={cents} /></>
}

type ProjectionCardProps = {
  /** Null when the household has no checking account yet. */
  projection: Projection | null
}

export function ProjectionCard({ projection }: ProjectionCardProps) {
  const money = useMoneyText()
  const help = <InfoTip title={text.title} text={text.help} />
  if (!projection) {
    return (
      <Card title={text.title} help={help}>
        <p className="card__empty">{text.noChecking}</p>
        <Link to="/contas" className="btn btn--secondary">
          {text.goToAccounts}
        </Link>
      </Card>
    )
  }

  const lines: [string, ReactNode][] = [
    [text.balance, <Money cents={projection.checkingBalanceCents} />],
    [text.toReceive, <SignedLine sign="+" cents={projection.toReceiveCents} />],
    [text.toPay, <SignedLine sign="−" cents={projection.toPayCents} />],
    [text.daily, <SignedLine sign="−" cents={projection.dailyRemainingCents} />],
    [text.savings, <SignedLine sign="−" cents={projection.savingsToTransferCents} />],
  ]
  const negative = projection.projectedCents < 0

  return (
    <Card title={text.title} help={help}>
      <dl className="ledger">
        {lines.map(([label, amount]) => (
          <div key={label} className="ledger__line">
            <dt className="t-body">{label}</dt>
            <dd>{amount}</dd>
          </div>
        ))}
      </dl>
      <div className="ledger__result">
        <p className="ledger__result-label">{text.result}</p>
        <p
          className={`t-amount-xl num${negative ? ' tone-alert' : ''}`}
          aria-label={`${text.result}: ${money(projection.projectedCents)}`}
        >
          {money(projection.projectedCents)}
        </p>
        {negative && (
          <p className="t-label tone-alert" role="status">
            {text.shortfall(money(projection.shortfallCents))}
          </p>
        )}
      </div>
    </Card>
  )
}
