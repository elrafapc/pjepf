import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addMonths } from '../domain/month.ts'
import { buildMonth, type MonthItem } from '../domain/recurrence.ts'

const entries = vi.hoisted(() => ({
  clearOverride: vi.fn(),
  createOneOff: vi.fn(),
  deleteOneOff: vi.fn(),
  markDone: vi.fn(),
  markPending: vi.fn(),
  overrideAmount: vi.fn(),
  renameItem: vi.fn(),
  skipMonth: vi.fn(),
  updateOneOffAmount: vi.fn(),
}))
const recurring = vi.hoisted(() => ({
  changeAmountFrom: vi.fn(),
  changePercentFrom: vi.fn(),
  createRecurringItem: vi.fn(),
  endRecurringItem: vi.fn(),
}))
const profitApi = vi.hoisted(() => ({ createDistribution: vi.fn(), updateDistribution: vi.fn(), deleteDistribution: vi.fn() }))
const profitErrors = vi.hoisted(() => ({
  DistributionTooLargeError: class DistributionTooLargeError extends Error {
    constructor(readonly availableCents: number) {
      super('too large')
    }
  },
}))
vi.mock('../data/monthEntries.ts', () => entries)
vi.mock('../data/recurring.ts', () => recurring)
vi.mock('../data/profitDistribution.ts', () => ({ ...profitApi, ...profitErrors }))

const { default: IncomeSection } = await import('./IncomeSection.tsx')
const { AuthorsContext } = await import('./authors.ts')
type BusinessMonth = import('../data/profitDistribution.ts').BusinessMonth

// Fake values only.
const MONTH = '2026-03-01'
const HOUSEHOLD = 'household-1'

function item(overrides: Partial<MonthItem>): MonthItem {
  return {
    month: MONTH,
    recurringItemId: 'item-1',
    entryId: null,
    kind: 'business_revenue',
    name: 'Cliente A',
    amountCents: 1_000_000,
    amountSource: 'default',
    status: 'pending',
    transactionId: null,
    isOwnerSalary: false,
    categoryId: null,
    amountType: 'fixed',
    percent: null,
    base: null,
    budgetGroupId: null,
    debtId: null,
    ...overrides,
  }
}

const revenue = item({})
const salary = item({ recurringItemId: 'item-2', kind: 'business_cost', name: 'Pró-labore', amountCents: 100_000, isOwnerSalary: true })
const tax = item({ recurringItemId: 'item-3', kind: 'business_cost', name: 'Imposto', amountCents: 200_000 })
const refund = item({ recurringItemId: null, entryId: 'entry-9', kind: 'personal_income', name: 'Reembolso', amountCents: 50_000, amountSource: 'one_off' })
const rent = item({ recurringItemId: 'item-4', kind: 'fixed', name: 'Aluguel', amountCents: 999_900 })

const onChanged = vi.fn()

function renderInRouter(element: ReactElement) {
  return render(<MemoryRouter>{element}</MemoryRouter>)
}

function renderSection(items: MonthItem[] = [revenue, salary, tax, refund, rent], business?: BusinessMonth) {
  return renderInRouter(
    <IncomeSection month={MONTH} householdId={HOUSEHOLD} items={items} business={business} onChanged={onChanged} />,
  )
}

function summary(label: string): string {
  const group = within(screen.getByRole('group', { name: 'Resumo do mês' }))
  return group.getByLabelText(new RegExp(`^${label}:`)).textContent ?? ''
}

function card(title: string) {
  return within(screen.getByRole('region', { name: title }))
}

function openAdd(title: string) {
  fireEvent.click(screen.getByRole('button', { name: `Adicionar em ${title}` }))
  return within(screen.getByRole('dialog'))
}

beforeEach(() => {
  vi.clearAllMocks()
  for (const fn of [...Object.values(entries), ...Object.values(recurring), ...Object.values(profitApi)]) fn.mockResolvedValue({})
})

describe('"por <nome>" (ADR-057)', () => {
  it('names who entered an item and who registered a distribution', () => {
    const member = (userId: string, name: string) => ({ userId, name, email: 'a***@example.com', joinedAt: '2026-12-01', isMe: false })
    const business = {
      account: { id: 'pj', name: 'Conta PJ' },
      balanceCents: 0,
      distributions: [{ transferGroup: 'g1', date: '2026-03-10', amountCents: 10_000, createdBy: 'u1' }],
      distributedCents: 10_000,
      toOwnerCents: 10_000,
      checkingBalanceCents: 0,
    } as unknown as BusinessMonth
    renderInRouter(
      <AuthorsContext.Provider value={{ members: [member('u1', 'Ana'), member('u2', 'Bia')], reload: () => {} }}>
        <IncomeSection month={MONTH} householdId={HOUSEHOLD} items={[item({ createdBy: 'u2' })]} business={business} onChanged={onChanged} />
      </AuthorsContext.Provider>,
    )
    expect(card('Receitas do CNPJ').getByText('A receber · por Bia')).toBeInTheDocument()
    expect(card('Distribuições de lucro').getByText(/por Ana/)).toBeInTheDocument()
  })
})

describe('IncomeSection', () => {
  it('splits income into the CNPJ and Pessoa física blocks and ignores outflows', () => {
    renderSection()
    const cnpj = within(screen.getByRole('region', { name: 'CNPJ' }))
    expect(within(cnpj.getByRole('region', { name: 'Receitas do CNPJ' })).getByText('Cliente A')).toBeInTheDocument()
    expect(within(cnpj.getByRole('region', { name: 'Custos do CNPJ' })).getByText('Imposto')).toBeInTheDocument()
    const personal = within(screen.getByRole('region', { name: 'Pessoa física' }))
    expect(within(personal.getByRole('region', { name: 'Entradas pessoais' })).getByText('Reembolso')).toBeInTheDocument()
    expect(screen.queryByText('Outras entradas')).not.toBeInTheDocument()
    expect(screen.queryByText('Aluguel')).not.toBeInTheDocument()
  })

  it('shows group totals, saldo final and renda pessoal', () => {
    renderSection([revenue, salary, tax])
    expect(card('Receitas do CNPJ').getByText('R$ 10.000,00', { selector: '.card__aside .num' })).toBeInTheDocument()
    expect(card('Custos do CNPJ').getByText('R$ 3.000,00', { selector: '.card__aside .num' })).toBeInTheDocument()
    expect(card('Custos do CNPJ').getByText('Pró-labore R$ 1.000,00 incluso nos custos')).toBeInTheDocument()
    expect(summary('Saldo final previsto')).toBe('R$ 7.000,00')
    expect(summary('Renda pessoal')).toBe('R$ 8.000,00')
  })

  it('personal income items change neither saldo final nor renda pessoal (ADR-016)', () => {
    renderSection([revenue, salary, tax, refund])
    expect(card('Entradas pessoais').getByText('R$ 500,00', { selector: '.card__aside .num' })).toBeInTheDocument()
    expect(summary('Saldo final previsto')).toBe('R$ 7.000,00')
    expect(summary('Renda pessoal')).toBe('R$ 8.000,00')
  })

  it('has the help texts from SCREENS.md', () => {
    renderSection([])
    const help: [string, string][] = [
      ['Receitas do CNPJ', 'O que a empresa fatura no mês.'],
      ['Custos do CNPJ', 'Tudo que a empresa paga, incluindo o pró-labore.'],
      [
        'Entradas pessoais',
        'Dinheiro que cai direto na sua conta, fora da empresa: salário, reembolsos. Só o salário entra no planejamento e nos itens em % da renda.',
      ],
      ['Saldo final previsto', 'Receitas − custos do mês.'],
      ['Conta PJ', 'Dinheiro que está na empresa agora. É o máximo que dá para distribuir.'],
      ['Conta corrente', 'Saldo atual da sua conta corrente.'],
      [
        'Já distribuído no mês',
        'Tudo o que saiu da Conta PJ para a conta corrente neste mês: pró-labore pago e distribuições de lucro.',
      ],
      ['Renda pessoal', 'Salário + pró-labore + saldo final. Base do planejamento e dos itens em % da renda.'],
    ]
    for (const [title, body] of help) {
      fireEvent.click(screen.getByRole('button', { name: `Ajuda: ${title}` }))
      expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(body)
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    }
  })

  it('shows unreceived revenue as "a receber"', () => {
    renderSection([revenue, item({ recurringItemId: 'x', name: 'Cliente B', amountCents: 30_000, status: 'done' })])
    expect(card('Receitas do CNPJ').getAllByText('A receber')).toHaveLength(1)
    expect(card('Receitas do CNPJ').getByText('R$ 10.000,00 a receber')).toBeInTheDocument()
  })

  it('hides "a receber" when everything was received', () => {
    renderSection([item({ status: 'done' })])
    expect(screen.queryByText(/a receber/i)).not.toBeInTheDocument()
  })

  it('badges recurring and one-off items', () => {
    renderSection([revenue, refund])
    expect(card('Receitas do CNPJ').getByText('Recorrente')).toBeInTheDocument()
    expect(card('Entradas pessoais').getByText('Avulso')).toBeInTheDocument()
  })

  it('marks an item received in one tap, and undoes it', async () => {
    const { rerender } = renderSection([revenue])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    await waitFor(() => expect(entries.markDone).toHaveBeenCalledWith(revenue))
    expect(onChanged).toHaveBeenCalled()

    const received = { ...revenue, status: 'done' as const }
    rerender(
      <MemoryRouter>
        <IncomeSection month={MONTH} householdId={HOUSEHOLD} items={[received]} onChanged={onChanged} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    await waitFor(() => expect(entries.markPending).toHaveBeenCalledWith(received))
  })

  it('labels costs as paid', () => {
    renderSection([tax])
    expect(screen.getByRole('checkbox', { name: 'Pago: Imposto' })).toBeInTheDocument()
  })

  it('edits an amount for this month only in two taps', async () => {
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Cliente A' }))
    const input = sheet.getByLabelText('Valor')
    expect(input).toHaveValue('R$ 10.000,00')
    fireEvent.change(input, { target: { value: '1234567' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.overrideAmount).toHaveBeenCalledWith('item-1', MONTH, 1_234_567))
    expect(recurring.changeAmountFrom).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('changes an amount from this month on', async () => {
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '900000' } })
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(recurring.changeAmountFrom).toHaveBeenCalledWith('item-1', MONTH, 900_000))
    expect(entries.clearOverride).not.toHaveBeenCalled()
  })

  it("clears this month's override when changing from this month on", async () => {
    renderSection([item({ amountSource: 'entry', entryId: 'entry-1' })])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.clearOverride).toHaveBeenCalledWith('item-1', MONTH))
  })

  it('ends a recurring item from this month on', async () => {
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar a partir deste mês' }))
    await waitFor(() => expect(recurring.endRecurringItem).toHaveBeenCalledWith('item-1', MONTH))
  })

  it('edits a one-off with a single save option', async () => {
    renderSection([refund])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Reembolso' }))
    expect(screen.queryByRole('button', { name: 'A partir deste mês' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '60000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.updateOneOffAmount).toHaveBeenCalledWith('entry-9', 60_000))
  })

  it('keeps the edit sheet open with an error when saving fails', async () => {
    entries.overrideAmount.mockRejectedValue(new Error('boom'))
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('renames a one-off personal income', async () => {
    renderSection([refund])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Reembolso' }))
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Reembolso do plano' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.renameItem).toHaveBeenCalledWith(refund, 'Reembolso do plano'))
    expect(entries.updateOneOffAmount).not.toHaveBeenCalled()
  })

  it('deletes a received one-off, saying the income leaves checking too', async () => {
    renderSection([{ ...refund, status: 'done', transactionId: 'tx-9' }])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Reembolso' }))
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    const confirm = within(screen.getByRole('group', { name: 'Confirmar exclusão' }))
    expect(confirm.getByText('O item avulso sai deste mês. O recebimento também sai da conta corrente.')).toBeInTheDocument()
    fireEvent.click(confirm.getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(entries.deleteOneOff).toHaveBeenCalledWith('entry-9'))
  })

  it('shows an error when marking fails', async () => {
    entries.markDone.mockRejectedValue(new Error('boom'))
    renderSection([revenue])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('tells to create the checking account when there is none', async () => {
    const { NoCheckingAccountError } = await import('../data/accounts.ts')
    entries.markDone.mockRejectedValue(new NoCheckingAccountError())
    renderSection([salary])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Pró-labore' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cadastre a conta corrente em Contas')
  })

  it('tells to create the Conta PJ when a business item is marked without one', async () => {
    const { NoBusinessAccountError } = await import('../data/accounts.ts')
    entries.markDone.mockRejectedValue(new NoBusinessAccountError())
    renderSection([revenue])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cadastre a Conta PJ em Contas')
  })

  describe('profit distributions (ADR-031)', () => {
    // Net profit 7,000 (revenue 10,000 − costs 3,000); 4,000 already distributed; Conta PJ holds 5,000.
    const business: BusinessMonth = {
      account: {
        id: 'business-1',
        householdId: HOUSEHOLD,
        type: 'business',
        name: 'Conta PJ',
        bank: null,
        openingBalanceCents: 0,
        openingDate: '2026-01-01',
        goalCents: null,
        closingDay: null,
        dueDay: null,
        archived: false,
      },
      balanceCents: 500_000,
      distributions: [
        { transferGroup: 'group-1', date: '2026-03-05', amountCents: 150_000 },
        { transferGroup: 'group-2', date: '2026-03-12', amountCents: 250_000 },
      ],
      distributedCents: 400_000,
      // The 4.000 distributed + 1.000 of owner's salary paid.
      toOwnerCents: 500_000,
      checkingBalanceCents: 123_400,
    }

    it('shows both balances, the month figures and the distributions', () => {
      renderSection([revenue, salary, tax], business)
      expect(summary('Saldo final previsto')).toBe('R$ 7.000,00')
      expect(summary('Conta PJ')).toBe('R$ 5.000,00')
      expect(summary('Conta corrente')).toBe('R$ 1.234,00')
      expect(summary('Renda pessoal')).toBe('R$ 8.000,00')
      // The owner's salary counts here, but not in the profit distributions.
      expect(summary('Já distribuído no mês')).toBe('R$ 5.000,00')
      expect(card('Distribuições de lucro').getByText('R$ 4.000,00', { selector: '.card__aside .num' })).toBeInTheDocument()
      const list = card('Distribuições de lucro')
      expect(list.getByRole('button', { name: 'Editar distribuição de 05/03, R$ 1.500,00' })).toBeInTheDocument()
      expect(list.getByText('Falta distribuir R$ 3.000,00 do saldo final previsto')).toBeInTheDocument()
    })

    it('registers a distribution prefilled with what is left, capped at the Conta PJ balance', async () => {
      renderSection([revenue, salary, tax], { ...business, balanceCents: 200_000 })
      fireEvent.click(card('Distribuições de lucro').getByRole('button', { name: 'Registrar distribuição' }))
      const sheet = within(screen.getByRole('dialog', { name: 'Registrar distribuição' }))
      expect(sheet.getByLabelText('Valor')).toHaveValue('R$ 2.000,00')
      fireEvent.change(sheet.getByLabelText('Data'), { target: { value: '2026-03-20' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(profitApi.createDistribution).toHaveBeenCalledWith(MONTH, { amountCents: 200_000, date: '2026-03-20' }),
      )
      expect(onChanged).toHaveBeenCalled()
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('prefills what is left when the Conta PJ holds more', () => {
      renderSection([revenue, salary, tax], business)
      fireEvent.click(screen.getByRole('button', { name: 'Registrar distribuição' }))
      expect(within(screen.getByRole('dialog')).getByLabelText('Valor')).toHaveValue('R$ 3.000,00')
    })

    it('edits and deletes a distribution', async () => {
      renderSection([revenue, salary, tax], business)
      fireEvent.click(screen.getByRole('button', { name: 'Editar distribuição de 12/03, R$ 2.500,00' }))
      let sheet = within(screen.getByRole('dialog', { name: 'Editar distribuição' }))
      expect(sheet.getByLabelText('Valor')).toHaveValue('R$ 2.500,00')
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(profitApi.updateDistribution).toHaveBeenCalledWith('group-2', { amountCents: 250_000, date: '2026-03-12' }),
      )

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: 'Editar distribuição de 05/03, R$ 1.500,00' }))
      sheet = within(screen.getByRole('dialog'))
      fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
      expect(sheet.getByText('A distribuição sai da Conta PJ e da conta corrente.')).toBeInTheDocument()
      fireEvent.click(within(sheet.getByRole('group', { name: 'Confirmar exclusão' })).getByRole('button', { name: 'Excluir' }))
      await waitFor(() => expect(profitApi.deleteDistribution).toHaveBeenCalledWith('group-1'))
    })

    it('keeps the sheet open with a message when the amount is above the Conta PJ balance', async () => {
      profitApi.createDistribution.mockRejectedValue(new profitErrors.DistributionTooLargeError(500_000))
      renderSection([revenue, salary, tax], business)
      fireEvent.click(screen.getByRole('button', { name: 'Registrar distribuição' }))
      const sheet = within(screen.getByRole('dialog'))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      expect(await sheet.findByRole('alert')).toHaveTextContent('não pode passar do saldo da Conta PJ (R$ 5.000,00)')
    })

    it('points to Contas without a Conta PJ', () => {
      renderSection([revenue, salary, tax])
      expect(summary('Conta PJ')).toBe('Sem Conta PJ')
      expect(summary('Conta corrente')).toBe('Sem conta corrente')
      const list = card('Distribuições de lucro')
      expect(list.getByText(/Cadastre a Conta PJ em Contas/)).toBeInTheDocument()
      expect(list.getByRole('link', { name: 'Ir para Contas' })).toHaveAttribute('href', '/contas')
      expect(list.queryByRole('button', { name: 'Registrar distribuição' })).not.toBeInTheDocument()
    })
  })

  it('both item sheets say where the money moves', () => {
    renderSection([tax])
    const form = openAdd('Custos do CNPJ')
    expect(form.getByText('Custo do CNPJ · sai da Conta PJ').parentElement).toHaveAttribute('data-accent', 'yellow')
    fireEvent.click(form.getByLabelText('É o pró-labore'))
    expect(form.getByText('Pró-labore · sai da Conta PJ e entra na Conta corrente')).toBeInTheDocument()
    fireEvent.click(form.getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Imposto' }))
    expect(within(screen.getByRole('dialog')).getByText('Custo do CNPJ · sai da Conta PJ')).toBeInTheDocument()
  })

  it('"+ Adicionar" opens the form sheet, never an inline form', () => {
    renderSection([])
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    const sheet = openAdd('Receitas do CNPJ')
    expect(screen.getByRole('dialog', { name: 'Nova receita do CNPJ' })).toBeInTheDocument()
    expect(sheet.getByRole('form', { name: 'Nova receita do CNPJ' })).toBeInTheDocument()
  })

  it('saves an item with "Sem data de fim" as null end month, so it appears 5 years ahead', async () => {
    renderSection([])
    const sheet = openAdd('Receitas do CNPJ')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Cliente A' } })
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '1000000' } })
    expect(sheet.getByLabelText('Sem data de fim')).toBeChecked()
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(recurring.createRecurringItem).toHaveBeenCalled())
    const [household, saved] = recurring.createRecurringItem.mock.calls[0] ?? []
    expect(household).toBe(HOUSEHOLD)
    expect(saved).toEqual({
      kind: 'business_revenue',
      name: 'Cliente A',
      defaultAmountCents: 1_000_000,
      startMonth: MONTH,
      endMonth: null,
    })

    const template = {
      id: 'new-item',
      kind: saved.kind,
      name: saved.name,
      default_amount_cents: saved.defaultAmountCents,
      start_month: saved.startMonth,
      end_month: saved.endMonth,
      is_owner_salary: saved.isOwnerSalary,
      category_id: null,
    }
    const fiveYearsAhead = addMonths(MONTH, 60)
    expect(buildMonth(fiveYearsAhead, [template], [], [])).toEqual([
      expect.objectContaining({ name: 'Cliente A', amountCents: 1_000_000, month: fiveYearsAhead }),
    ])
    expect(onChanged).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('adds a recurring owner salary with an end month to the costs', async () => {
    renderSection([])
    const sheet = openAdd('Custos do CNPJ')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Pró-labore' } })
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '100000' } })
    fireEvent.click(sheet.getByLabelText('Sem data de fim'))
    fireEvent.change(sheet.getByLabelText('Mês final'), { target: { value: '2026-12-01' } })
    fireEvent.click(sheet.getByLabelText('É o pró-labore'))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(recurring.createRecurringItem).toHaveBeenCalledWith(HOUSEHOLD, {
        kind: 'business_cost',
        name: 'Pró-labore',
        defaultAmountCents: 100_000,
        startMonth: MONTH,
        endMonth: '2026-12-01',
        isOwnerSalary: true,
      }),
    )
  })

  it('adds a one-off personal income in the chosen month', async () => {
    renderSection([])
    const sheet = openAdd('Entradas pessoais')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Reembolso' } })
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '50000' } })
    fireEvent.click(sheet.getByRole('radio', { name: 'Só uma vez' }))
    fireEvent.change(sheet.getByLabelText('Mês'), { target: { value: '2026-04-01' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(entries.createOneOff).toHaveBeenCalledWith(HOUSEHOLD, {
        month: '2026-04-01',
        kind: 'personal_income',
        name: 'Reembolso',
        amountCents: 50_000,
      }),
    )
    expect(recurring.createRecurringItem).not.toHaveBeenCalled()
  })

  it('keeps the form open with an error when adding fails', async () => {
    recurring.createRecurringItem.mockRejectedValue(new Error('boom'))
    renderSection([])
    const sheet = openAdd('Receitas do CNPJ')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Cliente' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('shows a percent business cost with its caption (ADR-026)', () => {
    const das = item({
      recurringItemId: 'item-8',
      kind: 'business_cost',
      name: 'DAS',
      amountCents: 60_000,
      amountType: 'percent',
      percent: 600,
      base: 'gross_revenue',
    })
    renderInRouter(<IncomeSection month={MONTH} householdId={HOUSEHOLD} items={[revenue, das]} onChanged={vi.fn()} />)
    expect(screen.getByText('6% da receita do CNPJ')).toBeInTheDocument()
  })
})

describe('salary-only month (ADR-051)', () => {
  it('shows no CNPJ block, Conta PJ or distributions', () => {
    renderSection([refund], {
      account: null,
      balanceCents: null,
      distributions: [],
      distributedCents: 0,
      toOwnerCents: 0,
      checkingBalanceCents: 10_000,
      hidden: true,
    })
    expect(screen.queryByRole('region', { name: 'CNPJ' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Pessoa física' })).toBeInTheDocument()
    const group = within(screen.getByRole('group', { name: 'Resumo do mês' }))
    expect(group.queryByLabelText(/^Conta PJ:/)).not.toBeInTheDocument()
    expect(group.queryByLabelText(/^Saldo final previsto:/)).not.toBeInTheDocument()
    expect(group.getByLabelText(/^Renda pessoal:/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar distribuição' })).not.toBeInTheDocument()
  })
})
