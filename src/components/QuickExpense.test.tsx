import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const accounts = vi.hoisted(() => ({ requireCheckingAccount: vi.fn() }))
const categoriesApi = vi.hoisted(() => ({ listCategories: vi.fn(), getCategoryUsage: vi.fn() }))
const transactions = vi.hoisted(() => ({ createDailyExpense: vi.fn() }))
vi.mock('../data/accounts.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/accounts.ts')>()),
  ...accounts,
}))
vi.mock('../data/categories.ts', () => categoriesApi)
vi.mock('../data/transactions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/transactions.ts')>()),
  ...transactions,
}))

const { QuickExpense } = await import('./QuickExpense.tsx')
const { NoCheckingAccountError } = await import('../data/accounts.ts')

// Fake values only.
const CHECKING = { id: 'checking-1', householdId: 'household-1', type: 'checking' }
const CATEGORIES = [
  { id: 'market', householdId: 'household-1', name: 'Supermercado', icon: null, archived: false },
  { id: 'pharmacy', householdId: 'household-1', name: 'Farmácia', icon: null, archived: false },
  { id: 'leisure', householdId: 'household-1', name: 'Lazer', icon: null, archived: false },
]

const onClose = vi.fn()
const onSaved = vi.fn()

function renderSheet() {
  return render(
    <MemoryRouter>
      <QuickExpense open onClose={onClose} onSaved={onSaved} />
    </MemoryRouter>,
  )
}

function sheet() {
  return within(screen.getByRole('dialog', { name: 'Novo gasto' }))
}

function typeAmount(digits: string) {
  for (const digit of digits) fireEvent.click(within(sheet().getByRole('group', { name: 'Teclado numérico' })).getByRole('button', { name: digit }))
}

beforeEach(() => {
  vi.clearAllMocks()
  accounts.requireCheckingAccount.mockResolvedValue(CHECKING)
  categoriesApi.listCategories.mockResolvedValue(CATEGORIES)
  categoriesApi.getCategoryUsage.mockResolvedValue(new Map())
  transactions.createDailyExpense.mockResolvedValue({})
})

describe('QuickExpense', () => {
  it('renders nothing when closed', () => {
    render(
      <MemoryRouter>
        <QuickExpense open={false} onClose={onClose} onSaved={onSaved} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(categoriesApi.listCategories).not.toHaveBeenCalled()
  })

  it('logs an expense in three steps: amount, category, Salvar gasto', async () => {
    renderSheet()
    expect(sheet().getByText('hoje · débito na conta corrente')).toBeInTheDocument()
    typeAmount('4590')
    expect(sheet().getByLabelText('Valor: R$ 45,90')).toHaveTextContent('R$ 45,90')
    fireEvent.click(await sheet().findByRole('button', { name: 'Farmácia' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))

    await waitFor(() =>
      expect(transactions.createDailyExpense).toHaveBeenCalledWith({
        account: CHECKING,
        amountCents: 4_590,
        categoryId: 'pharmacy',
        description: 'Farmácia',
      }),
    )
    expect(onSaved).toHaveBeenCalledWith({ amountCents: 4_590, categoryName: 'Farmácia' })
    expect(onClose).toHaveBeenCalled()
  })

  it('saves the optional description', async () => {
    renderSheet()
    typeAmount('1200')
    fireEvent.click(await sheet().findByRole('button', { name: 'Supermercado' }))
    fireEvent.change(sheet().getByLabelText('Descrição (opcional)'), { target: { value: ' Feira ' } })
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))
    await waitFor(() =>
      expect(transactions.createDailyExpense).toHaveBeenCalledWith(expect.objectContaining({ description: 'Feira' })),
    )
  })

  it('shows the most used categories first, from the last 90 days', async () => {
    categoriesApi.getCategoryUsage.mockResolvedValue(new Map([['leisure', 5], ['pharmacy', 2]]))
    renderSheet()
    const group = within(await sheet().findByRole('group', { name: 'Categoria' }))
    expect(group.getAllByRole('button').map((button) => button.textContent)).toEqual(['Lazer', 'Farmácia', 'Supermercado'])
    const since = categoriesApi.getCategoryUsage.mock.calls[0]?.[0] as string
    const days = (Date.now() - new Date(`${since}T00:00:00`).getTime()) / 86_400_000
    expect(Math.round(days)).toBeGreaterThanOrEqual(90)
    expect(Math.round(days)).toBeLessThanOrEqual(91)
  })

  it('marks the chosen category and pays only by debit for now', async () => {
    renderSheet()
    const chip = await sheet().findByRole('button', { name: 'Lazer' })
    fireEvent.click(chip)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    const paidWith = within(sheet().getByRole('group', { name: 'Pago com' }))
    expect(paidWith.getAllByRole('button').map((button) => button.textContent)).toEqual(['Débito'])
    expect(paidWith.getByRole('button', { name: 'Débito' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('erases with ⌫ and adds 00', () => {
    renderSheet()
    typeAmount('12')
    fireEvent.click(sheet().getByRole('button', { name: '00' }))
    expect(sheet().getByLabelText('Valor: R$ 12,00')).toBeInTheDocument()
    fireEvent.click(sheet().getByRole('button', { name: 'Apagar' }))
    expect(sheet().getByLabelText('Valor: R$ 1,20')).toBeInTheDocument()
  })

  it('takes digits from a physical keyboard, but not while typing the description', async () => {
    renderSheet()
    fireEvent.keyDown(document.body, { key: '7' })
    fireEvent.keyDown(document.body, { key: '5' })
    expect(sheet().getByLabelText('Valor: R$ 0,75')).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Backspace' })
    expect(sheet().getByLabelText('Valor: R$ 0,07')).toBeInTheDocument()
    fireEvent.keyDown(sheet().getByLabelText('Descrição (opcional)'), { key: '9' })
    expect(sheet().getByLabelText('Valor: R$ 0,07')).toBeInTheDocument()
  })

  it('asks for the amount and the category before saving', async () => {
    renderSheet()
    await sheet().findByRole('button', { name: 'Lazer' })
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('Informe o valor.')
    typeAmount('5')
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('Escolha a categoria.')
    expect(transactions.createDailyExpense).not.toHaveBeenCalled()
  })

  it('tells to create the checking account when there is none, and stays open', async () => {
    accounts.requireCheckingAccount.mockRejectedValue(new NoCheckingAccountError())
    renderSheet()
    typeAmount('5')
    fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))
    expect(await sheet().findByRole('alert')).toHaveTextContent('Cadastre a conta corrente em Contas para registrar o gasto.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows an error when saving fails', async () => {
    transactions.createDailyExpense.mockRejectedValue(new Error('boom'))
    renderSheet()
    typeAmount('5')
    fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar gasto' }))
    expect(await sheet().findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(sheet().getByRole('button', { name: 'Salvar gasto' })).toBeEnabled()
  })

  it('retries when categories fail to load', async () => {
    categoriesApi.listCategories.mockRejectedValueOnce(new Error('boom'))
    renderSheet()
    expect(await sheet().findByRole('alert')).toHaveTextContent('Não foi possível carregar as categorias.')
    fireEvent.click(sheet().getByRole('button', { name: 'Tentar de novo' }))
    expect(await sheet().findByRole('button', { name: 'Lazer' })).toBeInTheDocument()
  })

  it('points to Categorias when there is no active category', async () => {
    categoriesApi.listCategories.mockResolvedValue([])
    renderSheet()
    expect(await sheet().findByRole('link', { name: 'Criar em Categorias' })).toHaveAttribute('href', '/mais/categorias')
  })

  it('closes with Cancelar', () => {
    renderSheet()
    fireEvent.click(sheet().getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()
  })
})
