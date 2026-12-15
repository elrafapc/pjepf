import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Category } from '../data/categories.ts'
import type { Transaction } from '../data/transactions.ts'

const listCategories = vi.fn()
vi.mock('../data/categories.ts', () => ({ listCategories: (options: unknown) => listCategories(options) }))

const { TransactionSheet } = await import('./TransactionSheet.tsx')

// Fake values only.
function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    householdId: 'household-1',
    accountId: 'checking-1',
    date: '2026-12-05',
    competenceMonth: '2026-12-01',
    amountCents: -2_500,
    type: 'expense',
    categoryId: 'cat-1',
    description: 'Padaria',
    transferGroup: null,
    monthEntryId: null,
    invoiceMonth: null,
    installmentNumber: null,
    installmentCount: null,
    purchaseGroup: null,
    debtId: null,
    createdAt: '2026-12-05T10:00:00Z',
    ...overrides,
  }
}

function category(id: string, name: string, archived = false): Category {
  return { id, householdId: 'household-1', name, icon: null, archived, necessity: 'unclassified' }
}

const daily = transaction({})

function setup(tx: Transaction = daily) {
  const handlers = { onSave: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() }
  render(
    <MemoryRouter>
      <TransactionSheet transaction={tx} {...handlers} />
    </MemoryRouter>,
  )
  return handlers
}

beforeEach(() => {
  listCategories.mockReset().mockResolvedValue([
    category('cat-1', 'Supermercado'),
    category('cat-2', 'Farmácia'),
    category('cat-3', 'Antiga', true),
  ])
})

describe('TransactionSheet: daily expense', () => {
  it('opens with the expense values; archived categories are hidden', async () => {
    setup()
    const sheet = within(screen.getByRole('dialog', { name: 'Editar gasto' }))
    expect(sheet.getByLabelText('Valor')).toHaveValue('R$ 25,00')
    expect(sheet.getByLabelText('Descrição')).toHaveValue('Padaria')
    expect(sheet.getByLabelText('Data')).toHaveValue('2026-12-05')
    expect(await sheet.findByRole('button', { name: 'Supermercado' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet.queryByRole('button', { name: 'Antiga' })).not.toBeInTheDocument()
    expect(listCategories).toHaveBeenCalledWith({ includeArchived: true })
  })

  it('keeps the archived category the expense already uses', async () => {
    setup(transaction({ categoryId: 'cat-3' }))
    expect(await screen.findByRole('button', { name: 'Antiga' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('saves amount, category, description and date', async () => {
    const { onSave } = setup()
    await screen.findByRole('button', { name: 'Farmácia' })
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '4000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Farmácia' }))
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Remédio' } })
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-12-03' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith({ amountCents: 4_000, categoryId: 'cat-2', description: 'Remédio', date: '2026-12-03' })
  })

  it('an empty description, or one that was the old category name, becomes the category name', async () => {
    const { onSave } = setup(transaction({ description: 'Supermercado' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Farmácia' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ categoryId: 'cat-2', description: 'Farmácia' }))

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ description: 'Farmácia' }))
  })

  it('validates amount and date', async () => {
    const { onSave } = setup()
    await screen.findByRole('button', { name: 'Farmácia' })
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o valor.')).toBeInTheDocument()
    expect(screen.getByText('Informe a data.')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('deletes after confirmation', () => {
    const { onDelete } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    const confirm = within(screen.getByRole('group', { name: 'Confirmar exclusão' }))
    expect(confirm.getByText(/saldo da conta corrente é recalculado/)).toBeInTheDocument()
    fireEvent.click(confirm.getByRole('button', { name: 'Excluir' }))
    expect(onDelete).toHaveBeenCalledOnce()
  })
})

describe('TransactionSheet: adjustment', () => {
  it('edits amount, description and date, without category; keeps the sign', async () => {
    const { onSave } = setup(transaction({ type: 'adjustment', amountCents: -1_500, categoryId: null, description: null }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar não identificado' }))
    expect(sheet.getByText('Ajuste de saída: desconta do saldo.')).toBeInTheDocument()
    expect(sheet.queryByRole('group', { name: 'Categoria' })).not.toBeInTheDocument()
    fireEvent.change(sheet.getByLabelText('Valor'), { target: { value: '1000' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ amountCents: 1_000, description: '', date: '2026-12-05' }))
    expect(listCategories).not.toHaveBeenCalled()
  })
})

describe('TransactionSheet: from the month plan', () => {
  it('cannot be edited and links to its item in the month', () => {
    const { onClose } = setup(transaction({ type: 'expense', monthEntryId: 'entry-1', description: 'Luz', categoryId: null, competenceMonth: '2026-11-01' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Luz' }))
    expect(sheet.getByText('Gerado pelo item Luz do Mês.')).toBeInTheDocument()
    expect(sheet.queryByLabelText('Valor')).not.toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument()
    const link = sheet.getByRole('link', { name: 'Abrir no Mês' })
    expect(link).toHaveAttribute('href', '/mes/2026-11?aba=saidas')
    fireEvent.click(link)
    expect(onClose).toHaveBeenCalled()
  })

  it('received income links to the Entradas tab', () => {
    setup(transaction({ type: 'income', amountCents: 10_000, monthEntryId: null, description: 'Distribuição de lucro', categoryId: null }))
    expect(screen.getByText('Gerado pelo item Distribuição de lucro do Mês.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir no Mês' })).toHaveAttribute('href', '/mes/2026-12?aba=entradas')
  })
})
