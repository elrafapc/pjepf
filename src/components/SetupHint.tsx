// The hint of a block (ADR-051): at most one, chosen by src/domain/setup.ts, hidden once the user
// dismisses it. `children` is what the block shows when there is no hint.

import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { originFor } from '../domain/breadcrumbs.ts'
import { currentMonth, type Month } from '../domain/month.ts'
import { hintFor, hintTarget, type HintBlock, type HintFacts, type HintId } from '../domain/setup.ts'
import { Hint } from '../ui/Hint.tsx'
import { useDismissals } from './dismissals.ts'

const HINTS: Record<HintId, { text: string; action: string }> = {
  balance: { text: 'O app ainda não sabe quanto você tem na conta.', action: 'Informe o saldo' },
  card: { text: 'Ainda não há cartões. Cadastre o seu.', action: 'Cadastre o seu' },
  statement: { text: 'Seu cartão ainda não tem nenhum lançamento.', action: 'Lance sua fatura' },
  box: { text: 'Separe o que você quer guardar numa caixinha.', action: 'Crie uma caixinha' },
  fixed: { text: 'Cadastre suas contas fixas, uma a uma. Elas substituem a média do plano.', action: 'Adicionar despesa fixa' },
  plan: { text: 'Esse plano padrão não está bom para você? Crie o seu.', action: 'Ajustar este mês' },
}

type SetupHintProps = {
  block: HintBlock
  /** Null while unknown. */
  facts: HintFacts | null
  /** The month the link opens; the current one by default. */
  month?: Month
  children?: ReactNode
}

export function SetupHint({ block, facts, month, children = null }: SetupHintProps) {
  const dismissals = useDismissals()
  const id = facts && hintFor(block, facts)
  if (!dismissals || !facts || !id || dismissals.has(`hint:${id}`)) return children
  return (
    <LinkedHint id={id} to={hintTarget(id, month ?? currentMonth(), facts)} onDismiss={() => dismissals.add(`hint:${id}`)} />
  )
}

function LinkedHint({ id, to, onDismiss }: { id: HintId; to: string; onDismiss: () => void }) {
  const { pathname, search } = useLocation()
  return <Hint {...HINTS[id]} to={to} state={{ origin: originFor(pathname, search) }} onDismiss={onDismiss} />
}
