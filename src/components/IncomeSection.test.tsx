import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MonthItem } from '../domain/recurrence.ts'

const entries = vi.hoisted(() => ({
  clearOverride: vi.fn(),
  createOneOff: vi.fn(),
  markDone: vi.fn(),
  markPending: vi.fn(),
  overrideAmount: vi.fn(),
  updateOneOffAmount: vi.fn(),
}))
const recurring = vi.hoisted(() => ({ changeAmountFrom: vi.fn(), createRecurringItem: vi.fn() }))
vi.mock('../data/monthEntries.ts', () => entries)
vi.mock('../data/recurring.ts', () => recurring)

const { default: IncomeSection } = await import('./IncomeSection.tsx')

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
    ...overrides,
  }
}

const revenue = item({})
const salary = item({ recurringItemId: 'item-2', kind: 'business_cost', name: 'Pró-labore', amountCents: 100_000, isOwnerSalary: true })
const tax = item({ recurringItemId: 'item-3', kind: 'business_cost', name: 'Imposto', amountCents: 200_000 })
const sale = item({ recurringItemId: null, entryId: 'entry-9', kind: 'personal_income', name: 'Venda', amountCents: 50_000, amountSource: 'one_off' })
const rent = item({ recurringItemId: 'item-4', kind: 'fixed', name: 'Aluguel', amountCents: 999_900 })

const onChanged = vi.fn()

function renderSection(items: MonthItem[] = [revenue, salary, tax, sale, rent]) {
  return render(<IncomeSection month={MONTH} householdId={HOUSEHOLD} items={items} onChanged={onChanged} />)
}

function total(label: string): string {
  const term = within(screen.getByLabelText('Totais')).getByText(label)
  return term.nextElementSibling?.textContent ?? ''
}

function group(title: string) {
  return within(screen.getByRole('region', { name: title }))
}

beforeEach(() => {
  vi.clearAllMocks()
  for (const fn of [...Object.values(entries), ...Object.values(recurring)]) fn.mockResolvedValue({})
})

describe('IncomeSection', () => {
  it('lists income items in their groups and ignores outflows', () => {
    renderSection()
    expect(group('Receitas do CNPJ').getByText('Cliente A')).toBeInTheDocument()
    expect(group('Custos do CNPJ').getByText('Pró-labore')).toBeInTheDocument()
    expect(group('Custos do CNPJ').getByText('Imposto')).toBeInTheDocument()
    expect(group('Outras entradas').getByText('Venda')).toBeInTheDocument()
    expect(screen.queryByText('Aluguel')).not.toBeInTheDocument()
  })

  it('shows net profit (saldo final) and personal income', () => {
    renderSection([revenue, salary, tax])
    expect(total('Receitas do CNPJ')).toBe('R$ 10.000,00')
    expect(total('Custos do CNPJ')).toBe('R$ 3.000,00')
    expect(total('Saldo final')).toBe('R$ 7.000,00')
    expect(total('Renda pessoal')).toBe('R$ 8.000,00')
  })

  it('adds other income to personal income', () => {
    renderSection([revenue, salary, tax, sale])
    expect(total('Outras entradas')).toBe('R$ 500,00')
    expect(total('Renda pessoal')).toBe('R$ 8.500,00')
  })

  it('shows unreceived revenue as "a receber"', () => {
    renderSection([revenue, item({ recurringItemId: 'x', name: 'Cliente B', amountCents: 30_000, status: 'done' })])
    expect(group('Receitas do CNPJ').getAllByText(/a receber/)).toHaveLength(1)
    expect(total('A receber')).toBe('R$ 10.000,00')
  })

  it('hides the "a receber" total when everything was received', () => {
    renderSection([item({ status: 'done' })])
    expect(screen.queryByText(/a receber/i)).not.toBeInTheDocument()
  })

  it('marks an item received in one tap, and undoes it', async () => {
    const { rerender } = renderSection([revenue])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    await waitFor(() => expect(entries.markDone).toHaveBeenCalledWith(revenue))
    expect(onChanged).toHaveBeenCalled()

    const received = { ...revenue, status: 'done' as const }
    rerender(<IncomeSection month={MONTH} householdId={HOUSEHOLD} items={[received]} onChanged={onChanged} />)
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
    const input = screen.getByLabelText('Novo valor (R$)')
    expect(input).toHaveValue('10.000,00')
    fireEvent.change(input, { target: { value: '12.345,67' } })
    fireEvent.click(screen.getByRole('button', { name: 'Só este mês' }))
    await waitFor(() => expect(entries.overrideAmount).toHaveBeenCalledWith('item-1', MONTH, 1_234_567))
    expect(recurring.changeAmountFrom).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByLabelText('Novo valor (R$)')).not.toBeInTheDocument())
  })

  it('changes an amount from this month on', async () => {
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.change(screen.getByLabelText('Novo valor (R$)'), { target: { value: '9.000' } })
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    await waitFor(() => expect(recurring.changeAmountFrom).toHaveBeenCalledWith('item-1', MONTH, 900_000))
    expect(entries.clearOverride).not.toHaveBeenCalled()
  })

  it("clears this month's override when changing from this month on", async () => {
    renderSection([item({ amountSource: 'entry', entryId: 'entry-1' })])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.click(screen.getByRole('button', { name: 'A partir deste mês' }))
    await waitFor(() => expect(entries.clearOverride).toHaveBeenCalledWith('item-1', MONTH))
  })

  it('edits a one-off with a single save option', async () => {
    renderSection([sale])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Venda' }))
    expect(screen.queryByRole('button', { name: 'A partir deste mês' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Novo valor (R$)'), { target: { value: '600' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(entries.updateOneOffAmount).toHaveBeenCalledWith('entry-9', 60_000))
  })

  it('rejects an invalid amount without saving', () => {
    renderSection([revenue])
    fireEvent.click(screen.getByRole('button', { name: 'Editar valor de Cliente A' }))
    fireEvent.change(screen.getByLabelText('Novo valor (R$)'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Só este mês' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Valor inválido')
    expect(entries.overrideAmount).not.toHaveBeenCalled()
  })

  it('shows an error when saving fails', async () => {
    entries.markDone.mockRejectedValue(new Error('boom'))
    renderSection([revenue])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Cliente A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('adds a recurring owner salary to the costs', async () => {
    renderSection([])
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar em Custos do CNPJ' }))
    const form = within(screen.getByRole('form', { name: 'Adicionar em Custos do CNPJ' }))
    fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'Pró-labore' } })
    fireEvent.change(form.getByLabelText('Valor (R$)'), { target: { value: '1.000,00' } })
    expect(form.getByLabelText('Mês inicial')).toHaveValue('2026-03')
    fireEvent.change(form.getByLabelText('Mês final (opcional)'), { target: { value: '2026-12' } })
    fireEvent.click(form.getByLabelText('É o pró-labore'))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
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
    expect(onChanged).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
  })

  it('offers the owner-salary checkbox only in costs', () => {
    renderSection([])
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar em Receitas do CNPJ' }))
    expect(screen.queryByLabelText('É o pró-labore')).not.toBeInTheDocument()
  })

  it('adds a one-off income in the chosen month', async () => {
    renderSection([])
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar em Outras entradas' }))
    const form = within(screen.getByRole('form', { name: 'Adicionar em Outras entradas' }))
    fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'Venda' } })
    fireEvent.change(form.getByLabelText('Valor (R$)'), { target: { value: '500' } })
    fireEvent.click(form.getByLabelText('Só uma vez'))
    expect(form.queryByLabelText('Mês final (opcional)')).not.toBeInTheDocument()
    fireEvent.change(form.getByLabelText('Mês'), { target: { value: '2026-04' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(entries.createOneOff).toHaveBeenCalledWith(HOUSEHOLD, {
        month: '2026-04-01',
        kind: 'personal_income',
        name: 'Venda',
        amountCents: 50_000,
      }),
    )
    expect(recurring.createRecurringItem).not.toHaveBeenCalled()
  })

  it('validates the add form', () => {
    renderSection([])
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar em Receitas do CNPJ' }))
    const form = within(screen.getByRole('form', { name: 'Adicionar em Receitas do CNPJ' }))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(form.getByRole('alert')).toHaveTextContent('Informe o nome.')

    fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'Cliente' } })
    fireEvent.change(form.getByLabelText('Valor (R$)'), { target: { value: '-5' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(form.getByRole('alert')).toHaveTextContent('Valor inválido')

    fireEvent.change(form.getByLabelText('Valor (R$)'), { target: { value: '5' } })
    fireEvent.change(form.getByLabelText('Mês final (opcional)'), { target: { value: '2026-02' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(form.getByRole('alert')).toHaveTextContent('O mês final não pode ser antes do mês inicial.')
    expect(recurring.createRecurringItem).not.toHaveBeenCalled()
  })
})
