import { describe, expect, it } from 'vitest'
import type { Account } from '../data/accounts.ts'
import { itemContext } from './moneyContext.ts'

// Fake values only.
const accounts = {
  business: { name: 'Conta PJ', bank: 'Banco PJ', color: 'green' } as Account,
  checking: { name: 'Conta corrente', bank: null, color: 'purple' } as Account,
}

describe('itemContext', () => {
  it.each([
    ['business_revenue', 'Receita do CNPJ · entra na Conta PJ', 'green'],
    ['business_cost', 'Custo do CNPJ · sai da Conta PJ', 'green'],
    ['personal_income', 'Entrada pessoal · entra na Conta corrente', 'purple'],
    ['fixed', 'Despesa fixa · sai da Conta corrente', 'purple'],
    ['other_outflow', 'Outra saída · sai da Conta corrente', 'purple'],
  ] as const)('%s', (kind, caption, accent) => {
    expect(itemContext(kind, accounts)).toEqual({ caption, accent })
  })

  it("says the owner's salary lands in checking", () => {
    expect(itemContext('business_cost', accounts, true).caption).toBe('Pró-labore · sai da Conta PJ e entra na Conta corrente')
  })

  it('falls back to the default names and colors without accounts', () => {
    expect(itemContext('fixed', {})).toEqual({ caption: 'Despesa fixa · sai da Conta corrente', accent: 'red' })
    expect(itemContext('business_cost', {})).toEqual({ caption: 'Custo do CNPJ · sai da Conta PJ', accent: 'yellow' })
  })
})
