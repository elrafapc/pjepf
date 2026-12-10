// Fechar mês (T15, SCREENS.md §7): next to the month picker. The sheet shows what is still
// unpaid, the savings plan, the leftover beyond the plan and a suggested amount to move into a
// savings box. "Transferir e fechar" makes the transfer and flags the month; "Fechar sem
// transferir" only flags it. A closed month shows "Fechado" and "Reabrir mês" instead.

import { useEffect, useRef, useState } from 'react'
import { getBudgetMonth } from '../data/budget.ts'
import {
  closeMonth,
  closeMonthWithTransfer,
  getMonthClose,
  reopenMonth,
  type MonthCloseState,
} from '../data/monthClose.ts'
import {
  closeSuggestion,
  defaultCloseBox,
  exceedsChecking,
  unpaidItems,
  type CloseSuggestionInput,
} from '../domain/monthClose.ts'
import type { Month } from '../domain/month.ts'
import { buildMonthPlan } from '../domain/overview.ts'
import type { MonthItem } from '../domain/recurrence.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { Badge } from '../ui/Badge.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Field } from '../ui/Field.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Fechar mês',
  closed: 'Fechado',
  reopen: 'Reabrir mês',
  open: 'Fechar mês',
  unpaid: 'Falta pagar',
  unpaidNone: 'Nenhum item pendente',
  unpaidCount: (count: number) => (count === 1 ? '1 item' : `${count} itens`),
  showItems: 'Ver os itens',
  savings: 'Poupança',
  planned: 'Destinado',
  transferred: 'Já transferido',
  missing: 'Falta transferir',
  leftover: 'Sobra além do plano',
  leftoverHelp: 'Saldo econômico positivo do mês.',
  amount: 'Valor a mover para a caixinha',
  amountHelp: 'Sugestão: o que falta da Poupança + a sobra além do plano. Pode editar.',
  box: 'Caixinha',
  noBox: 'Você ainda não tem caixinhas. Crie uma em Contas para mover o valor.',
  noChecking: 'Cadastre a conta corrente em Contas para transferir.',
  tooMuch: (balance: string) => `▲ Mais do que a conta corrente tem agora (${balance}).`,
  transferAndClose: 'Transferir e fechar',
  closeOnly: 'Fechar sem transferir',
  cancel: 'Cancelar',
  loadError: 'Não foi possível carregar o fechamento.',
  saveError: 'Não foi possível fechar o mês. Tente novamente.',
  reopenError: 'Não foi possível reabrir o mês. Tente novamente.',
}

type Loaded = MonthCloseState & { figures: CloseSuggestionInput; checkingBalanceCents: number | null }

export type MonthCloseProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** Distributed from the Conta PJ to checking in the month (ADR-031). */
  profitDistributedCents: number
  closed: boolean
  /** The closed flag or a transfer changed. */
  onChanged: () => void
  /** "Ver os itens": go to the items still unpaid (Saídas). */
  onShowItems: () => void
}

export default function MonthClose({
  month,
  householdId,
  items,
  profitDistributedCents,
  closed,
  onChanged,
  onShowItems,
}: MonthCloseProps) {
  const money = useMoneyText()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<Loaded | null | undefined>(undefined)
  const [boxId, setBoxId] = useState('')
  const [amount, setAmount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  const unpaid = unpaidItems(items)

  // Read the budget and the boxes each time the sheet opens; they may have changed since.
  useEffect(() => {
    if (!open) return
    let active = true
    Promise.all([getBudgetMonth(month), getMonthClose(month)]).then(
      ([data, close]) => {
        if (!active) return
        const { budget, savings } = buildMonthPlan({
          groups: data.groups,
          items,
          dailySpentCents: data.dailySpentCents,
          cards: data.cards,
          savingsTransferredCents: data.savingsTransferredCents,
          monthValues: data.monthValues,
          checkingBalanceCents: data.checkingBalanceCents,
          profitDistributedCents,
        })
        const figures = {
          savingsPlannedCents: savings?.plannedCents ?? 0,
          savingsTransferredCents: data.savingsTransferredCents,
          economicBalanceCents: budget.economicBalanceCents,
        }
        setState({ ...close, figures, checkingBalanceCents: data.checkingBalanceCents })
        setAmount(closeSuggestion(figures).suggestedCents)
        setBoxId(defaultCloseBox(close.boxes)?.id ?? '')
      },
      () => active && setState(null),
    )
    return () => {
      active = false
    }
  }, [open, month, items, profitDistributedCents])

  function openSheet() {
    setError(null)
    setState(undefined)
    setOpen(true)
  }

  async function run(action: () => Promise<unknown>, failure: string) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
      setOpen(false)
      onChanged()
    } catch {
      setError(failure)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const box = state?.boxes.find((item) => item.id === boxId)
  const canTransfer = Boolean(state?.checking && box && amount > 0)
  const checkingBalanceCents = state?.checkingBalanceCents ?? null
  const tooMuch = checkingBalanceCents !== null && amount > 0 && exceedsChecking(amount, checkingBalanceCents)

  function transferAndClose() {
    if (!state?.checking || !box) return
    const { checking } = state
    void run(
      () => closeMonthWithTransfer(householdId, month, { checking, savings: box.account, amountCents: amount }),
      text.saveError,
    )
  }

  return (
    <>
      {closed ? (
        <>
          <Badge tone="neutral">{text.closed}</Badge>
          <Button
            variant="secondary"
            className="month-heading__action"
            disabled={busy}
            onClick={() => void run(() => reopenMonth(householdId, month), text.reopenError)}
          >
            {text.reopen}
          </Button>
          {error && (
            <p className="field__error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <Button variant="secondary" className="month-heading__action" onClick={openSheet}>
          {text.open}
        </Button>
      )}

      <BottomSheet open={open} title={text.title} onClose={() => setOpen(false)}>
        <div className="item-form">
          {state === undefined && <p className="t-body tone-neutral">Carregando…</p>}
          {state === null && (
            <p className="field__error" role="alert">
              {text.loadError}
            </p>
          )}
          {state && (
            <>
              <dl className="close-list">
                <div className="close-list__row">
                  <dt className="t-body">{text.unpaid}</dt>
                  <dd className="t-label">
                    {unpaid.count === 0 ? (
                      text.unpaidNone
                    ) : (
                      <>
                        {text.unpaidCount(unpaid.count)} · <Money cents={unpaid.totalCents} tone="alert" />
                      </>
                    )}
                  </dd>
                </div>
                <div className="close-list__row">
                  <dt className="t-body">{`${text.savings} · ${text.planned}`}</dt>
                  <dd className="t-label">
                    <Money cents={state.figures.savingsPlannedCents} />
                  </dd>
                </div>
                <div className="close-list__row">
                  <dt className="t-body">{text.transferred}</dt>
                  <dd className="t-label">
                    <Money cents={state.figures.savingsTransferredCents} />
                  </dd>
                </div>
                <div className="close-list__row">
                  <dt className="t-body">{text.missing}</dt>
                  <dd className="t-label">
                    <Money cents={closeSuggestion(state.figures).missingSavingsCents} />
                  </dd>
                </div>
                <div className="close-list__row">
                  <dt className="t-body">{text.leftover}</dt>
                  <dd className="t-label">
                    <Money cents={closeSuggestion(state.figures).leftoverCents} />
                  </dd>
                </div>
              </dl>
              {unpaid.count > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setOpen(false)
                    onShowItems()
                  }}
                >
                  {text.showItems}
                </Button>
              )}
              <AmountInput label={text.amount} value={amount} onChange={setAmount} />
              <p className="field__help">{text.amountHelp}</p>
              {state.boxes.length === 0 ? (
                <p className="t-caption tone-neutral">{text.noBox}</p>
              ) : (
                <Field label={text.box}>
                  {(control) => (
                    <select {...control} className="input" value={boxId} onChange={(event) => setBoxId(event.target.value)}>
                      {state.boxes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
              {!state.checking && <p className="t-caption tone-neutral">{text.noChecking}</p>}
              {tooMuch && (
                <p className="t-label tone-estimated" role="status">
                  {text.tooMuch(money(checkingBalanceCents ?? 0))}
                </p>
              )}
              {error && (
                <p className="field__error" role="alert">
                  {error}
                </p>
              )}
              <Button disabled={busy || !canTransfer} onClick={transferAndClose}>
                {text.transferAndClose}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => closeMonth(householdId, month), text.saveError)}
              >
                {text.closeOnly}
              </Button>
            </>
          )}
        </div>
      </BottomSheet>
    </>
  )
}
