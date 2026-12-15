import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const accounts = vi.hoisted(() => ({ requireCheckingAccount: vi.fn() }))
const categoriesApi = vi.hoisted(() => ({ listCategories: vi.fn(), getCategoryUsage: vi.fn() }))
const transactions = vi.hoisted(() => ({ createDailyExpense: vi.fn() }))
const cardsApi = vi.hoisted(() => ({ listCards: vi.fn(), createCardPurchase: vi.fn() }))
vi.mock('../data/cards.ts', () => cardsApi)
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
const { localDate } = await import('../data/transactions.ts')
const { invoiceMonthFor } = await import('../domain/installments.ts')
const { monthLabel } = await import('../domain/month.ts')

// Fake values only.
const CHECKING = { id: 'checking-1', householdId: 'household-1', type: 'checking' }
const CATEGORIES = [
  { id: 'market', householdId: 'household-1', name: 'Supermercado', icon: null, archived: false },
  { id: 'pharmacy', householdId: 'household-1', name: 'Farmácia', icon: null, archived: false },
  { id: 'leisure', householdId: 'household-1', name: 'Lazer', icon: null, archived: false },
]

const CARD = {
  id: 'card-1',
  householdId: 'household-1',
  type: 'card' as const,
  name: 'Cartão A',
  bank: null,
  openingBalanceCents: 0,
  openingDate: '2026-12-01',
  goalCents: null,
  closingDay: 5,
  dueDay: 12,
  archived: false,
}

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
  cardsApi.listCards.mockResolvedValue([])
  cardsApi.createCardPurchase.mockResolvedValue([])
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

  it('logs an expense in three steps: amount, category, Salvar e fechar', async () => {
    renderSheet()
    expect(sheet().getByText('hoje · débito ou Pix na conta corrente')).toBeInTheDocument()
    typeAmount('4590')
    expect(sheet().getByLabelText('Valor: R$ 45,90')).toHaveTextContent('R$ 45,90')
    fireEvent.click(await sheet().findByRole('button', { name: 'Farmácia' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))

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
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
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

  it('marks the chosen category; without cards it pays only "À vista"', async () => {
    renderSheet()
    const chip = await sheet().findByRole('button', { name: 'Lazer' })
    fireEvent.click(chip)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
    const paidWith = within(sheet().getByRole('group', { name: 'Pago com' }))
    expect(paidWith.getAllByRole('button').map((button) => button.textContent)).toEqual(['À vista'])
    expect(paidWith.getByRole('button', { name: 'À vista' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet().queryByRole('group', { name: 'Parcelas' })).not.toBeInTheDocument()
  })

  describe('paid with a card', () => {
    /** The context line ("hoje · Cartão A · fatura de …") opens the date field. */
    function openDate() {
      fireEvent.click(sheet().getByRole('button', { name: /· Cartão A · fatura de/ }))
    }

    beforeEach(() => {
      cardsApi.listCards.mockResolvedValue([CARD])
    })

    it('does not offer a card out of use', async () => {
      cardsApi.listCards.mockResolvedValue([CARD, { ...CARD, id: 'card-off', name: 'Cartão parado', inUse: false }])
      renderSheet()
      expect(await sheet().findByRole('button', { name: 'Cartão A' })).toBeInTheDocument()
      expect(sheet().queryByRole('button', { name: 'Cartão parado' })).not.toBeInTheDocument()
    })

    async function pickCard() {
      const paidWith = within(sheet().getByRole('group', { name: 'Pago com' }))
      fireEvent.click(await paidWith.findByRole('button', { name: 'Cartão A' }))
    }

    it('opens with the given card chosen, installments available', async () => {
      render(
        <MemoryRouter>
          <QuickExpense open initialCardId={CARD.id} onClose={onClose} onSaved={onSaved} />
        </MemoryRouter>,
      )
      expect(await sheet().findByRole('button', { name: 'Cartão A' })).toHaveAttribute('aria-pressed', 'true')
      expect(sheet().getByRole('button', { name: 'À vista' })).toHaveAttribute('aria-pressed', 'false')
      expect(sheet().getByRole('group', { name: 'Parcelas' })).toBeInTheDocument()
    })

    it('never saves "À vista" when the given card did not load', async () => {
      cardsApi.listCards.mockRejectedValue(new Error('offline'))
      render(
        <MemoryRouter>
          <QuickExpense open initialCardId={CARD.id} onClose={onClose} onSaved={onSaved} />
        </MemoryRouter>,
      )
      typeAmount('500')
      fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
      expect(sheet().getByRole('alert')).toHaveTextContent('Não foi possível carregar o cartão.')
      expect(transactions.createDailyExpense).not.toHaveBeenCalled()
    })

    it('lists À vista and each card; a card shows its statement and Parcelas', async () => {
      renderSheet()
      await pickCard()
      const paidWith = within(sheet().getByRole('group', { name: 'Pago com' }))
      expect(paidWith.getAllByRole('button').map((button) => button.textContent)).toEqual(['À vista', 'Cartão A'])
      expect(paidWith.getByRole('button', { name: 'Cartão A' })).toHaveAttribute('aria-pressed', 'true')
      const invoice = monthLabel(invoiceMonthFor(localDate(), CARD))
      expect(sheet().getByRole('button', { name: `hoje · Cartão A · fatura de ${invoice}` })).toBeInTheDocument()
      const installments = within(sheet().getByRole('group', { name: 'Parcelas' }))
      expect(installments.getAllByRole('button').map((button) => button.textContent)).toEqual(['1x', '2x', '3x', '6x', 'Outro'])
      expect(installments.getByRole('button', { name: '1x' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('shows the value of each installment and saves a 3× purchase', async () => {
      renderSheet()
      typeAmount('10000')
      await pickCard()
      expect(sheet().getByText('À vista · R$ 100,00')).toBeInTheDocument()
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '3x' }))
      expect(sheet().getByText('1ª de R$ 33,34 + 2x de R$ 33,33')).toBeInTheDocument()
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '2x' }))
      expect(sheet().getByText('2x de R$ 50,00')).toBeInTheDocument()
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '3x' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Supermercado' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))

      await waitFor(() =>
        expect(cardsApi.createCardPurchase).toHaveBeenCalledWith(CARD, {
          amountCents: 10_000,
          installments: 3,
          categoryId: 'market',
          description: 'Supermercado',
          date: localDate(),
        }),
      )
      expect(transactions.createDailyExpense).not.toHaveBeenCalled()
      expect(accounts.requireCheckingAccount).not.toHaveBeenCalled()
      expect(onSaved).toHaveBeenCalledWith({ amountCents: 10_000, categoryName: 'Supermercado' })
    })

    it('"Outro" takes another count and asks for it when missing', async () => {
      renderSheet()
      typeAmount('12000')
      await pickCard()
      fireEvent.click(sheet().getByRole('button', { name: 'Lazer' }))
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: 'Outro' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
      expect(sheet().getByRole('alert')).toHaveTextContent('Informe o número de parcelas.')
      fireEvent.change(sheet().getByLabelText('Número de parcelas'), { target: { value: '12' } })
      expect(sheet().getByText('12x de R$ 10,00')).toBeInTheDocument()
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
      await waitFor(() =>
        expect(cardsApi.createCardPurchase).toHaveBeenCalledWith(CARD, expect.objectContaining({ installments: 12 })),
      )
    })

    it('takes a purchase date and previews the statement it falls in', async () => {
      renderSheet()
      typeAmount('10000')
      await pickCard()
      openDate()
      // CARD closes on the 5th and is due on the 12th.
      fireEvent.change(sheet().getByLabelText('Data da compra'), { target: { value: '2026-12-06' } })
      expect(sheet().getByText('Entra na fatura de jan/2027 (vence 12/01)')).toBeInTheDocument()
      expect(sheet().getByRole('button', { name: '06/12 · Cartão A · fatura de jan/2027' })).toBeInTheDocument()
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '3x' }))
      expect(sheet().getByText('3× de R$ 33,33 · última em mar/2027 (1ª de R$ 33,34)')).toBeInTheDocument()
      fireEvent.click(sheet().getByRole('button', { name: 'Lazer' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
      await waitFor(() =>
        expect(cardsApi.createCardPurchase).toHaveBeenCalledWith(CARD, expect.objectContaining({ date: '2026-12-06', installments: 3 })),
      )
    })

    it('"Salvar e lançar outro" keeps card, date and category; clears amount and description', async () => {
      renderSheet()
      typeAmount('4590')
      await pickCard()
      openDate()
      fireEvent.change(sheet().getByLabelText('Data da compra'), { target: { value: '2026-12-06' } })
      fireEvent.click(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '2x' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Lazer' }))
      fireEvent.change(sheet().getByLabelText('Descrição (opcional)'), { target: { value: 'Cinema' } })
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e lançar outro' }))

      expect(await sheet().findByText('✓ Lançado: Cinema R$ 45,90')).toBeInTheDocument()
      expect(cardsApi.createCardPurchase).toHaveBeenCalledWith(CARD, expect.objectContaining({ description: 'Cinema', date: '2026-12-06' }))
      expect(onSaved).toHaveBeenCalledWith({ amountCents: 4590, categoryName: 'Lazer' })
      expect(onClose).not.toHaveBeenCalled()
      // Kept
      expect(sheet().getByRole('button', { name: 'Cartão A' })).toHaveAttribute('aria-pressed', 'true')
      expect(sheet().getByLabelText('Data da compra')).toHaveValue('2026-12-06')
      expect(sheet().getByRole('button', { name: 'Lazer' })).toHaveAttribute('aria-pressed', 'true')
      // Cleared, with the amount focused for the next one
      const amount = sheet().getByLabelText('Valor: R$ 0,00')
      expect(amount).toHaveFocus()
      expect(sheet().getByLabelText('Descrição (opcional)')).toHaveValue('')
      expect(within(sheet().getByRole('group', { name: 'Parcelas' })).getByRole('button', { name: '1x' })).toHaveAttribute('aria-pressed', 'true')
    })

    it('back to À vista saves from checking', async () => {
      renderSheet()
      typeAmount('500')
      await pickCard()
      fireEvent.click(sheet().getByRole('button', { name: 'À vista' }))
      expect(sheet().queryByRole('group', { name: 'Parcelas' })).not.toBeInTheDocument()
      fireEvent.click(sheet().getByRole('button', { name: 'Lazer' }))
      fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
      await waitFor(() => expect(transactions.createDailyExpense).toHaveBeenCalled())
      expect(cardsApi.createCardPurchase).not.toHaveBeenCalled()
    })
  })

  it('"Salvar e lançar outro" "À vista" keeps À vista and the category', async () => {
    renderSheet()
    typeAmount('1000')
    fireEvent.click(await sheet().findByRole('button', { name: 'Farmácia' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e lançar outro' }))
    expect(await sheet().findByText('✓ Lançado: Farmácia R$ 10,00')).toBeInTheDocument()
    expect(sheet().getByRole('button', { name: 'À vista' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet().getByRole('button', { name: 'Farmácia' })).toHaveAttribute('aria-pressed', 'true')
    expect(sheet().getByLabelText('Valor: R$ 0,00')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows date, installments and statement preview only for a card', async () => {
    cardsApi.listCards.mockResolvedValue([CARD])
    renderSheet()
    const upfront = await sheet().findByRole('button', { name: 'À vista' })
    const cardChip = await sheet().findByRole('button', { name: 'Cartão A' })
    const cardFields = () => [
      sheet().queryByRole('group', { name: 'Parcelas' }),
      sheet().queryByText(/Entra na fatura de/),
      sheet().queryByRole('button', { name: /fatura de/ }),
    ]
    for (const field of cardFields()) expect(field).not.toBeInTheDocument()
    expect(sheet().queryByLabelText('Data da compra')).not.toBeInTheDocument()

    fireEvent.click(cardChip)
    for (const field of cardFields()) expect(field).toBeInTheDocument()
    // The date waits behind the context line.
    expect(sheet().queryByLabelText('Data da compra')).not.toBeInTheDocument()
    fireEvent.click(sheet().getByRole('button', { name: /· Cartão A · fatura de/ }))
    expect(sheet().getByLabelText('Data da compra')).toHaveValue(localDate())

    fireEvent.click(upfront)
    for (const field of cardFields()) expect(field).not.toBeInTheDocument()
    expect(sheet().queryByLabelText('Data da compra')).not.toBeInTheDocument()
  })

  // jsdom has no layout: this checks the structure that keeps the sheet inside the screen
  // (the CSS side is in scripts/quick-expense-layout.test.mjs).
  it('keeps the amount, keypad and save buttons outside the only scrolling area, "Pago com" first', async () => {
    cardsApi.listCards.mockResolvedValue([CARD])
    renderSheet()
    await sheet().findByRole('button', { name: 'Cartão A' })
    const dialog = screen.getByRole('dialog', { name: 'Novo gasto' })
    expect(dialog).toHaveClass('sheet--fit')
    const middle = dialog.querySelector<HTMLElement>('.quick-expense__middle')!
    for (const fixed of [
      sheet().getByLabelText('Valor: R$ 0,00'),
      sheet().getByRole('group', { name: 'Teclado numérico' }),
      sheet().getByRole('button', { name: 'Salvar e lançar outro' }),
      sheet().getByRole('button', { name: 'Salvar e fechar' }),
    ]) {
      expect(middle).not.toContainElement(fixed)
    }
    expect(within(middle).getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
      'Pago com',
      'Categoria',
    ])
    expect(middle).toContainElement(sheet().getByLabelText('Descrição (opcional)'))
  })

  it('on a computer there is no keypad: the amount is typed in its field, focused', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('min-width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    renderSheet()
    expect(sheet().queryByRole('group', { name: 'Teclado numérico' })).not.toBeInTheDocument()
    const amount = sheet().getByLabelText('Valor')
    expect(amount).toHaveFocus()
    fireEvent.change(amount, { target: { value: '45,90' } })
    expect(amount).toHaveValue('R$ 45,90')
    fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e lançar outro' }))
    await waitFor(() =>
      expect(transactions.createDailyExpense).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 4_590 })),
    )
    await waitFor(() => expect(amount).toHaveValue('R$ 0,00'))
    expect(amount).toHaveFocus()
    vi.unstubAllGlobals()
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
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('Informe o valor.')
    typeAmount('5')
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
    expect(sheet().getByRole('alert')).toHaveTextContent('Escolha a categoria.')
    expect(transactions.createDailyExpense).not.toHaveBeenCalled()
  })

  it('tells to create the checking account when there is none, and stays open', async () => {
    accounts.requireCheckingAccount.mockRejectedValue(new NoCheckingAccountError())
    renderSheet()
    typeAmount('5')
    fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
    expect(await sheet().findByRole('alert')).toHaveTextContent('Cadastre a conta corrente em Contas para registrar o gasto.')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows an error when saving fails', async () => {
    transactions.createDailyExpense.mockRejectedValue(new Error('boom'))
    renderSheet()
    typeAmount('5')
    fireEvent.click(await sheet().findByRole('button', { name: 'Lazer' }))
    fireEvent.click(sheet().getByRole('button', { name: 'Salvar e fechar' }))
    expect(await sheet().findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(sheet().getByRole('button', { name: 'Salvar e fechar' })).toBeEnabled()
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
