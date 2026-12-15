import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetGroup } from '../domain/budget.ts'
import type { MonthItem } from '../domain/recurrence.ts'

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
const budgetApi = vi.hoisted(() => ({ listItemGroups: vi.fn() }))
const debtsApi = vi.hoisted(() => ({ listDebts: vi.fn() }))
vi.mock('../data/monthEntries.ts', () => entries)
vi.mock('../data/recurring.ts', () => recurring)
vi.mock('../data/budget.ts', () => budgetApi)
vi.mock('../data/debts.ts', () => debtsApi)

const { default: ExpenseSection } = await import('./ExpenseSection.tsx')
const { AuthorsContext } = await import('./authors.ts')

// Fake values only.
const MONTH = '2026-03-01'
const HOUSEHOLD = 'household-1'

function item(overrides: Partial<MonthItem>): MonthItem {
  return {
    month: MONTH,
    recurringItemId: 'item-1',
    entryId: null,
    kind: 'fixed',
    name: 'Aluguel',
    amountCents: 200_000,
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

const rent = item({})
const school = item({ recurringItemId: 'item-2', name: 'Escola', amountCents: 100_000, status: 'done', entryId: 'entry-2' })
const gift = item({
  recurringItemId: null,
  entryId: 'entry-3',
  kind: 'other_outflow',
  name: 'Presente',
  amountCents: 15_000,
  amountSource: 'one_off',
})
const revenue = item({ recurringItemId: 'item-9', kind: 'business_revenue', name: 'Cliente A', amountCents: 9_999_900 })

const onChanged = vi.fn()

function renderSection(items: MonthItem[] = [rent, school, gift, revenue]) {
  return render(<ExpenseSection month={MONTH} householdId={HOUSEHOLD} items={items} onChanged={onChanged} />)
}

function summary(label: string): string {
  const group = within(screen.getByRole('group', { name: 'Resumo das saídas' }))
  return group.getByLabelText(new RegExp(`^${label}:`)).textContent ?? ''
}

function card(title: string) {
  return within(screen.getByRole('region', { name: title }))
}

function openAdd(title: string) {
  fireEvent.click(screen.getByRole('button', { name: `Adicionar em ${title}` }))
  return within(screen.getByRole('dialog'))
}

const itemGroup = (id: string, name: string, sort: number): BudgetGroup => ({
  id,
  name,
  kind: 'items',
  defaultValue: { type: 'percent', value: 0 },
  sort,
  archived: false,
})
const GROUPS = [itemGroup('g-fixos', 'Fixos', 1), itemGroup('g-doacoes', 'Doações', 2), itemGroup('g-outros', 'Outros', 5)]

beforeEach(() => {
  vi.clearAllMocks()
  for (const fn of [...Object.values(entries), ...Object.values(recurring)]) fn.mockResolvedValue({})
  budgetApi.listItemGroups.mockResolvedValue(GROUPS)
  debtsApi.listDebts.mockResolvedValue([])
})

describe('ExpenseSection', () => {
  it('shows Fixas and Outras saídas and ignores income', () => {
    renderSection()
    expect(card('Fixas').getByText('Aluguel')).toBeInTheDocument()
    expect(card('Fixas').getByText('Escola')).toBeInTheDocument()
    expect(card('Outras saídas').getByText('Presente')).toBeInTheDocument()
    expect(screen.queryByText('Cliente A')).not.toBeInTheDocument()
  })

  it('shows planned and paid totals for the month and per card', () => {
    renderSection()
    expect(summary('Previsto')).toBe('R$ 3.150,00')
    expect(summary('Pago')).toBe('R$ 1.000,00')
    expect(card('Fixas').getByText('R$ 3.000,00')).toBeInTheDocument()
    expect(card('Fixas').getByText('Pago R$ 1.000,00 · falta pagar R$ 2.000,00')).toBeInTheDocument()
    expect(card('Outras saídas').getByText('Pago R$ 0,00 · falta pagar R$ 150,00')).toBeInTheDocument()
  })

  it('says when everything was paid, and shows empty cards', () => {
    renderSection([school])
    expect(card('Fixas').getByText('Pago R$ 1.000,00 · tudo pago')).toBeInTheDocument()
    expect(card('Outras saídas').getByText('Nenhum item neste mês.')).toBeInTheDocument()
  })

  it('has the help texts', () => {
    renderSection([])
    const help: [string, string][] = [
      ['Fixas', 'Contas que se repetem todo mês (financiamento, escola, energia...).'],
      ['Outras saídas', 'Pagamentos fora do dia a dia e dos cartões: dívidas, presentes, imprevistos.'],
    ]
    for (const [title, body] of help) {
      fireEvent.click(screen.getByRole('button', { name: `Ajuda: ${title}` }))
      expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(body)
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    }
  })

  it('badges recurring and one-off items', () => {
    renderSection([rent, gift])
    expect(card('Fixas').getByText('Recorrente')).toBeInTheDocument()
    expect(card('Outras saídas').getByText('Avulso')).toBeInTheDocument()
  })

  it('marks an item paid in one tap, and undoes it', async () => {
    const { rerender } = renderSection([rent])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago: Aluguel' }))
    await waitFor(() => expect(entries.markDone).toHaveBeenCalledWith(rent))
    expect(onChanged).toHaveBeenCalled()

    const paid = { ...rent, status: 'done' as const, entryId: 'entry-1', transactionId: 'tx-1' }
    rerender(<ExpenseSection month={MONTH} householdId={HOUSEHOLD} items={[paid]} onChanged={onChanged} />)
    expect(screen.getByRole('checkbox', { name: 'Pago: Aluguel' })).toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago: Aluguel' }))
    await waitFor(() => expect(entries.markPending).toHaveBeenCalledWith(paid))
  })

  it('tells to create the checking account when there is none', async () => {
    const { NoCheckingAccountError } = await import('../data/accounts.ts')
    entries.markDone.mockRejectedValue(new NoCheckingAccountError())
    renderSection([rent])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago: Aluguel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cadastre a conta corrente em Contas para registrar o pagamento.',
    )
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('shows an error when marking fails', async () => {
    entries.markDone.mockRejectedValue(new Error('boom'))
    renderSection([rent])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pago: Aluguel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  })

  it('edits an amount for this month only', async () => {
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Aluguel' }))
    expect(sheet.getByLabelText('Valor')).toHaveValue('R$ 2.000,00')
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '210000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.overrideAmount).toHaveBeenCalledWith('item-1', MONTH, 210_000))
    expect(recurring.changeAmountFrom).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('changes an amount from this month on, dropping this month override', async () => {
    renderSection([item({ amountSource: 'entry', entryId: 'entry-1' })])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '220000' } })
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(recurring.changeAmountFrom).toHaveBeenCalledWith('item-1', MONTH, 220_000))
    await waitFor(() => expect(entries.clearOverride).toHaveBeenCalledWith('item-1', MONTH))
    expect(entries.overrideAmount).not.toHaveBeenCalled()
  })

  it('ends a recurring item from this month on', async () => {
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar a partir deste mês' }))
    await waitFor(() => expect(recurring.endRecurringItem).toHaveBeenCalledWith('item-1', MONTH))
  })

  it('edits a one-off with a single save option', async () => {
    renderSection([gift])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Presente' }))
    expect(screen.queryByRole('button', { name: 'A partir deste mês' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '20000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.updateOneOffAmount).toHaveBeenCalledWith('entry-3', 20_000))
  })

  it('keeps the edit sheet open with an error when saving fails', async () => {
    entries.overrideAmount.mockRejectedValue(new Error('boom'))
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '210000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('renames a fixed expense in every month without pinning this month amount', async () => {
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Aluguel' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Aluguel do apê' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.renameItem).toHaveBeenCalledWith(rent, 'Aluguel do apê'))
    expect(entries.overrideAmount).not.toHaveBeenCalled()
    expect(recurring.changeAmountFrom).not.toHaveBeenCalled()
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  })

  it('renames and changes the amount from this month on in one save', async () => {
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Moradia' } })
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '220000' } })
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(recurring.changeAmountFrom).toHaveBeenCalledWith('item-1', MONTH, 220_000))
    expect(entries.renameItem).toHaveBeenCalledWith(rent, 'Moradia')
  })

  it('does not rename when only the amount changes', async () => {
    renderSection([gift])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Presente' }))
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '20000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.updateOneOffAmount).toHaveBeenCalled())
    expect(entries.renameItem).not.toHaveBeenCalled()
  })

  it('deletes a paid one-off after confirmation, saying the payment leaves checking too', async () => {
    renderSection([{ ...gift, status: 'done', transactionId: 'tx-3' }])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Presente' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Presente' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Excluir' }))
    const confirm = within(sheet.getByRole('group', { name: 'Confirmar exclusão' }))
    expect(confirm.getByText('O item avulso sai deste mês. O pagamento também sai da conta corrente.')).toBeInTheDocument()
    fireEvent.click(confirm.getByRole('button', { name: 'Excluir' }))
    await waitFor(() => expect(entries.deleteOneOff).toHaveBeenCalledWith('entry-3'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it('a recurring item has no "Excluir", only "Encerrar a partir deste mês"', () => {
    renderSection([rent])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Aluguel' }))
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Encerrar a partir deste mês' })).toBeInTheDocument()
  })

  it('adds a recurring fixed expense with "Sem data de fim" on by default', async () => {
    renderSection([])
    const sheet = openAdd('Fixas')
    expect(screen.getByRole('dialog', { name: 'Nova despesa fixa' })).toBeInTheDocument()
    expect(sheet.queryByLabelText('É o pró-labore')).not.toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Energia' } })
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '35000' } })
    expect(sheet.getByLabelText('Sem data de fim')).toBeChecked()
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(recurring.createRecurringItem).toHaveBeenCalledWith(HOUSEHOLD, {
        kind: 'fixed',
        name: 'Energia',
        defaultAmountCents: 35_000,
        startMonth: MONTH,
        endMonth: null,
      }),
    )
    expect(onChanged).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('adds a one-off other outflow in the month', async () => {
    renderSection([])
    const sheet = openAdd('Outras saídas')
    expect(screen.getByRole('dialog', { name: 'Nova saída' })).toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Conserto' } })
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '45000' } })
    fireEvent.click(sheet.getByRole('radio', { name: 'Só uma vez' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(entries.createOneOff).toHaveBeenCalledWith(HOUSEHOLD, {
        month: MONTH,
        kind: 'other_outflow',
        name: 'Conserto',
        amountCents: 45_000,
      }),
    )
    expect(recurring.createRecurringItem).not.toHaveBeenCalled()
  })

  it('keeps the form open with an error when adding fails', async () => {
    recurring.createRecurringItem.mockRejectedValue(new Error('boom'))
    renderSection([])
    const sheet = openAdd('Fixas')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Energia' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  describe('budget groups and percent items (ADR-026, ADR-030)', () => {
    const percentItem = item({
      recurringItemId: 'item-7',
      kind: 'other_outflow',
      name: 'Item em %',
      amountCents: 80_000,
      amountType: 'percent',
      percent: 1000,
      base: 'personal_income',
      budgetGroupId: 'g-doacoes',
    })

    it('has no Contribuições card; an item outside its default group names the group', async () => {
      renderSection([rent, percentItem])
      expect(screen.queryByRole('region', { name: 'Contribuições' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Adicionar contribuição' })).not.toBeInTheDocument()
      const others = card('Outras saídas')
      expect(await others.findByText('10% da renda pessoal · Doações')).toBeInTheDocument()
      expect(others.getByText('Pago R$ 0,00 · falta pagar R$ 800,00')).toBeInTheDocument()
      expect(card('Fixas').getByText('Aluguel')).toBeInTheDocument()
      expect(card('Fixas').queryByText(/· Fixos/)).not.toBeInTheDocument()
      expect(summary('Previsto')).toBe('R$ 2.800,00')
    })

    it('"Grupo do plano" starts on Outros for an other outflow and saves the chosen group', async () => {
      renderSection([rent])
      const sheet = openAdd('Outras saídas')
      const select = await sheet.findByLabelText('Grupo do plano')
      expect(select).toHaveValue('g-outros')
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Fixos', 'Doações', 'Outros'])
      fireEvent.change(select, { target: { value: 'g-doacoes' } })
      fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Item em %' } })
      fireEvent.click(sheet.getByRole('radio', { name: '% de…' }))
      fireEvent.change(sheet.getByLabelText('Percentual'), { target: { value: '10' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(recurring.createRecurringItem).toHaveBeenCalledWith(HOUSEHOLD, {
          kind: 'other_outflow',
          name: 'Item em %',
          defaultAmountCents: 0,
          startMonth: MONTH,
          endMonth: null,
          amountType: 'percent',
          percent: 1000,
          base: 'personal_income',
          budgetGroupId: 'g-doacoes',
        }),
      )
    })

    it('a one-off fixed expense goes to Fixos by default', async () => {
      renderSection([])
      const sheet = openAdd('Fixas')
      expect(await sheet.findByLabelText('Grupo do plano')).toHaveValue('g-fixos')
      fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Oferta' } })
      fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '5000' } })
      fireEvent.click(sheet.getByRole('radio', { name: 'Só uma vez' }))
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(entries.createOneOff).toHaveBeenCalledWith(HOUSEHOLD, {
          month: MONTH,
          kind: 'fixed',
          name: 'Oferta',
          amountCents: 5000,
          budgetGroupId: 'g-fixos',
        }),
      )
    })

    it('links a new item to a debt chosen in "Dívida vinculada" (T16)', async () => {
      debtsApi.listDebts.mockResolvedValue([{ id: 'debt-1', name: 'Financiamento' }])
      renderSection([])
      const sheet = openAdd('Fixas')
      const select = await sheet.findByLabelText('Dívida vinculada')
      expect(select).toHaveValue('')
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Nenhuma', 'Financiamento'])
      fireEvent.change(select, { target: { value: 'debt-1' } })
      fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Parcela do financiamento' } })
      fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '250000' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() =>
        expect(recurring.createRecurringItem).toHaveBeenCalledWith(
          HOUSEHOLD,
          expect.objectContaining({ kind: 'fixed', name: 'Parcela do financiamento', debtId: 'debt-1' }),
        ),
      )
    })

    it('without a debt chosen, or without debts, nothing is linked', async () => {
      renderSection([])
      const sheet = openAdd('Fixas')
      await waitFor(() => expect(debtsApi.listDebts).toHaveBeenCalled())
      expect(sheet.queryByLabelText('Dívida vinculada')).not.toBeInTheDocument()
      fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Luz' } })
      fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '10000' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(recurring.createRecurringItem).toHaveBeenCalled())
      expect(recurring.createRecurringItem.mock.calls[0]?.[1]).not.toHaveProperty('debtId')
    })

    it('without groups the form has no "Grupo do plano"', async () => {
      budgetApi.listItemGroups.mockRejectedValue(new Error('boom'))
      renderSection([])
      const sheet = openAdd('Fixas')
      await waitFor(() => expect(budgetApi.listItemGroups).toHaveBeenCalled())
      expect(sheet.queryByLabelText('Grupo do plano')).not.toBeInTheDocument()
    })

    it('marks a percent item paid through the same path (ADR-018)', async () => {
      renderSection([percentItem])
      fireEvent.click(screen.getByRole('checkbox', { name: 'Pago: Item em %' }))
      await waitFor(() => expect(entries.markDone).toHaveBeenCalledWith(percentItem))
    })

    it('skips this month only', async () => {
      renderSection([percentItem])
      fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Item em %' }))
      fireEvent.click(screen.getByRole('button', { name: 'Pular este mês' }))
      await waitFor(() => expect(entries.skipMonth).toHaveBeenCalledWith('item-7', MONTH))
      expect(entries.overrideAmount).not.toHaveBeenCalled()
      expect(recurring.changePercentFrom).not.toHaveBeenCalled()
    })

    it('a skipped month shows it and can be calculated again', async () => {
      renderSection([{ ...percentItem, amountCents: 0, amountSource: 'entry', entryId: 'entry-7' }])
      expect(card('Outras saídas').getByText(/Pulado este mês/)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Item em %' }))
      fireEvent.click(screen.getByRole('button', { name: 'Voltar a calcular este mês' }))
      await waitFor(() => expect(entries.clearOverride).toHaveBeenCalledWith('item-7', MONTH))
    })

    it('changes the percent from this month on; an unchanged percent adds no change', async () => {
      renderSection([percentItem])
      fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Item em %' }))
      fireEvent.change(screen.getByLabelText('Alterar % a partir deste mês'), { target: { value: '12' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(recurring.changePercentFrom).toHaveBeenCalledWith('item-7', MONTH, 1200))

      vi.clearAllMocks()
      fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Item em %' }))
      fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Item em % renomeado' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(entries.renameItem).toHaveBeenCalledWith(percentItem, 'Item em % renomeado'))
      expect(recurring.changePercentFrom).not.toHaveBeenCalled()
    })
  })
})

describe('"por <nome>" (ADR-057)', () => {
  const member = (userId: string, name: string) => ({ userId, name, email: 'a***@example.com', joinedAt: '2026-12-01', isMe: false })
  const renderFor = (members: ReturnType<typeof member>[]) =>
    render(
      <AuthorsContext.Provider value={{ members, reload: () => {} }}>
        <ExpenseSection month={MONTH} householdId={HOUSEHOLD} items={[item({ createdBy: 'u2' }), gift]} onChanged={onChanged} />
      </AuthorsContext.Provider>,
    )

  it('names who entered an item, only when the author is known', () => {
    renderFor([member('u1', 'Ana'), member('u2', 'Bia')])
    expect(card('Fixas').getByText(/por Bia/)).toBeInTheDocument()
    expect(screen.getAllByText(/por (Ana|Bia)/)).toHaveLength(1)
  })

  it('says nothing in a household with one member', () => {
    renderFor([member('u2', 'Bia')])
    expect(screen.queryByText(/por Bia/)).not.toBeInTheDocument()
  })
})
