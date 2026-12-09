// Fechar mês (T15, SCREENS.md §7): at the end of Mês → Plano. The sheet shows what is still
// unpaid, the savings plan, the leftover beyond the plan and a suggested amount to move into a
// savings box. "Transferir e fechar" makes the transfer and flags the month; "Fechar sem
// transferir" only flags it. A closed month shows "Reabrir mês" instead.

import { useEffect, useRef, useState } from 'react'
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
import type { MonthItem } from '../domain/recurrence.ts'
import { AmountInput } from '../ui/AmountInput.tsx'
import { BottomSheet } from '../ui/BottomSheet.tsx'
import { Button } from '../ui/Button.tsx'
import { Card } from '../ui/Card.tsx'
import { Field } from '../ui/Field.tsx'
import { Money } from '../ui/Money.tsx'
import { useMoneyText } from '../ui/useMoneyText.ts'

const text = {
  title: 'Fechar mês',
  card: 'Fechamento',
  closedNote: 'Este mês está fechado. Você ainda pode editar, mas o app vai pedir confirmação.',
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

export type MonthCloseProps = {
  month: Month
  householdId: string
  items: readonly MonthItem[]
  /** What the budget says about savings and the month's balance (computed in Plano). */
  figures: CloseSuggestionInput
  /** Checking balance now; null without a checking account. */
  checkingBalanceCents: number | null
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
  figures,
  checkingBalanceCents,
  closed,
  onChanged,
  onShowItems,
}: MonthCloseProps) {
  const money = useMoneyText()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<MonthCloseState | null | undefined>(undefined)
  const [boxId, setBoxId] = useState('')
  const [amount, setAmount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = useRef(false)

  const suggestion = closeSuggestion(figures)
  const unpaid = unpaidItems(items)

  // Read the boxes each time the sheet opens; they may have changed since.
  useEffect(() => {
    if (!open) return
    let active = true
    getMonthClose(month).then(
      (value) => {
        if (!active) return
        setState(value)
        setBoxId(defaultCloseBox(value.boxes)?.id ?? '')
      },
      () => active && setState(null),
    )
    return () => {
      active = false
    }
  }, [open, month])

  function openSheet() {
    setError(null)
    setAmount(suggestion.suggestedCents)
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
      <Card title={text.card}>
        {closed ? (
          <>
            <p className="t-caption tone-neutral">{text.closedNote}</p>
            {error && (
              <p className="field__error" role="alert">
                {error}
              </p>
            )}
            <Button
              variant="secondary"
              block
              disabled={busy}
              data-closed-exempt
              onClick={() => void run(() => reopenMonth(householdId, month), text.reopenError)}
            >
              {text.reopen}
            </Button>
          </>
        ) : (
          <Button block onClick={openSheet}>
            {text.open}
          </Button>
        )}
      </Card>

      <BottomSheet open={open} title={text.title} onClose={() => setOpen(false)}>
        <div className="item-form">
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
                <Money cents={figures.savingsPlannedCents} />
              </dd>
            </div>
            <div className="close-list__row">
              <dt className="t-body">{text.transferred}</dt>
              <dd className="t-label">
                <Money cents={figures.savingsTransferredCents} />
              </dd>
            </div>
            <div className="close-list__row">
              <dt className="t-body">{text.missing}</dt>
              <dd className="t-label">
                <Money cents={suggestion.missingSavingsCents} />
              </dd>
            </div>
            <div className="close-list__row">
              <dt className="t-body">{text.leftover}</dt>
              <dd className="t-label">
                <Money cents={suggestion.leftoverCents} />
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

          {state === undefined && <p className="t-body tone-neutral">Carregando…</p>}
          {state === null && (
            <p className="field__error" role="alert">
              {text.loadError}
            </p>
          )}
          {state && (
            <>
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
