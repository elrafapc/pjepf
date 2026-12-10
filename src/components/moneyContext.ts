// The words and color that say where money moves (ADR-041): the Mês tabs and the item sheets.

import { accountColor, itemAccountType } from '../domain/accountColor.ts'
import type { ItemKind } from '../domain/recurrence.ts'
import type { Account } from '../data/accounts.ts'
import type { MoneyContext } from '../ui/AccentCaption.tsx'

/** The two accounts the month plan moves money in; either may not exist yet. */
export type PlanAccounts = { business?: Account | null; checking?: Account | null }

const FALLBACK_NAMES = { business: 'Conta PJ', checking: 'Conta corrente' }

const text = {
  posting: (account: string) => `Lançando na ${account}`,
  cards: 'Lançando nos cartões',
  plan: 'Planejamento do mês',
  flows: {
    business_revenue: (business: string) => `Receita do CNPJ · entra na ${business}`,
    business_cost: (business: string) => `Custo do CNPJ · sai da ${business}`,
    personal_income: (_: string, checking: string) => `Entrada pessoal · entra na ${checking}`,
    fixed: (_: string, checking: string) => `Despesa fixa · sai da ${checking}`,
    other_outflow: (_: string, checking: string) => `Outra saída · sai da ${checking}`,
  } satisfies Record<ItemKind, (business: string, checking: string) => string>,
  ownerSalary: (business: string, checking: string) => `Pró-labore · sai da ${business} e entra na ${checking}`,
}

function nameOf(accounts: PlanAccounts, type: 'business' | 'checking'): string {
  return accounts[type]?.name ?? FALLBACK_NAMES[type]
}

/** For an item's form: "Custo do CNPJ · sai da Conta PJ", in that account's color. */
export function itemContext(kind: ItemKind, accounts: PlanAccounts, isOwnerSalary = false): MoneyContext {
  const type = itemAccountType(kind)
  const business = nameOf(accounts, 'business')
  const checking = nameOf(accounts, 'checking')
  return {
    accent: accountColor(accounts[type], type),
    caption:
      isOwnerSalary && kind === 'business_cost'
        ? text.ownerSalary(business, checking)
        : text.flows[kind](business, checking),
  }
}

/** For a Mês tab: Entradas and Saídas name their account; Cartões is neutral, Plano pine. */
export function tabContext(tab: 'entradas' | 'saidas' | 'cartoes' | 'plano', accounts: PlanAccounts): MoneyContext {
  if (tab === 'cartoes') return { accent: 'neutral', caption: text.cards }
  if (tab === 'plano') return { accent: 'pine', caption: text.plan }
  const type = tab === 'entradas' ? 'business' : 'checking'
  const bank = accounts[type]?.bank
  const name = nameOf(accounts, type)
  return { accent: accountColor(accounts[type], type), caption: text.posting(bank ? `${name} · ${bank}` : name) }
}
