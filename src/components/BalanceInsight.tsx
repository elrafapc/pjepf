// The ⓘ of the "Saldo econômico" pill: what the number is and the groups that move the month away
// from its plan (P-2a, ADR-044).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { balanceDrivers, type BalanceDriver } from '../domain/balanceDrivers.ts'
import { formatShare, type Budget } from '../domain/budget.ts'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { InfoIcon } from '../ui/icons.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Por que seu saldo está assim',
  close: 'Fechar',
  formula: 'Renda pessoal − tudo previsto no mês',
  over: (name: string, plan: string, month: string) => `${name}: planejado ${plan}, previsto ${month}`,
  savings: (name: string, plan: string, month: string) => `${name}: meta ${plan}, destinado ${month}`,
  drivers: 'O que mais pesa',
  none: 'Nenhum grupo passa do planejado e a poupança não está abaixo da meta.',
  noIncome: 'Sem renda pessoal prevista neste mês.',
  openPlan: 'Ver plano do mês',
}

export function BalanceInsight({ budget, planLink }: { budget: Budget; planLink: string }) {
  const money = useMoneyText()
  const [open, setOpen] = useState(false)
  const drivers = balanceDrivers(budget)

  const line = (driver: BalanceDriver) =>
    text[driver.type](driver.name, formatShare(driver.planShare), formatShare(driver.monthShare))
  const signed = (cents: number) => (cents > 0 ? `+${money(cents)}` : money(cents))

  return (
    <>
      <button type="button" className="icon-btn info-tip" aria-label={text.title} onClick={() => setOpen(true)}>
        <InfoIcon size={18} />
      </button>
      <BottomSheet
        open={open}
        title={text.title}
        onClose={() => setOpen(false)}
        action={
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {text.close}
          </Button>
        }
      >
        <div className="balance-insight">
          <p className="t-body">{text.formula}</p>
          {budget.baseCents <= 0 ? (
            <p className="t-body tone-neutral">{text.noIncome}</p>
          ) : drivers.length === 0 ? (
            <p className="t-body tone-neutral">✓ {text.none}</p>
          ) : (
            <ol className="balance-insight__drivers" aria-label={text.drivers}>
              {drivers.map((driver) => (
                <li key={driver.groupId} className="t-body num">
                  <span aria-hidden="true">▲ </span>
                  {line(driver)} ({signed(driver.impactCents)})
                </li>
              ))}
            </ol>
          )}
          <Link to={planLink} className="btn btn--primary" onClick={() => setOpen(false)}>
            {text.openPlan}
          </Link>
        </div>
      </BottomSheet>
    </>
  )
}
