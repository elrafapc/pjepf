import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BudgetGroup } from '../domain/budget.ts'
import { buildYear, type YearInput, type YearReport } from '../domain/year.ts'
import { HideValuesProvider } from '../ui/HideValues.tsx'

const getYear = vi.fn()
vi.mock('../data/year.ts', () => ({ getYear: (year: number) => getYear(year) }))
const getCurrentHousehold = vi.fn()
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))
vi.mock('../data/transactions.ts', () => ({ localDate: () => '2026-06-15' }))

const { default: Reports } = await import('./Reports.tsx')

// Fake values only, in cents.
const group = (overrides: Partial<BudgetGroup> & Pick<BudgetGroup, 'id' | 'name' | 'kind'>): BudgetGroup => ({
  defaultValue: { type: 'percent', value: 0 },
  sort: 0,
  archived: false,
  ...overrides,
})

function reportOf(overrides: Partial<YearInput> = {}): YearReport {
  return buildYear({
    year: 2026,
    today: '2026-06-15',
    startMonth: '2026-03-01',
    profile: 'clt',
    groups: [
      group({ id: 'g-fixos', name: 'Fixos', kind: 'items', sort: 1 }),
      group({ id: 'g-cartoes', name: 'Cartões', kind: 'cards', sort: 2 }),
      group({ id: 'g-dia', name: 'Dia a dia', kind: 'daily', sort: 3, defaultValue: { type: 'amount', value: 500_000 } }),
      group({ id: 'g-poup', name: 'Poupança', kind: 'savings', sort: 4 }),
    ],
    monthValues: [],
    items: [
      { id: 'i-salary', kind: 'personal_income', name: 'Salário', default_amount_cents: 1_000_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, is_salary: true, category_id: null },
      { id: 'i-rent', kind: 'fixed', name: 'Aluguel', default_amount_cents: 200_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, category_id: null },
    ],
    amounts: [],
    entries: [],
    transactions: [
      { id: 't1', accountId: 'a-check', type: 'expense', amountCents: -30_000, competenceMonth: '2026-04-01', categoryId: 'c-a', monthEntryId: null, invoiceMonth: null },
      { id: 't2', accountId: 'a-card', type: 'expense', amountCents: -50_000, competenceMonth: '2026-04-01', categoryId: 'c-b', monthEntryId: null, invoiceMonth: '2026-05-01' },
    ],
    accounts: [
      { id: 'a-check', type: 'checking', name: 'Conta corrente' },
      { id: 'a-card', type: 'card', name: 'Cartão A', color: 'purple' },
    ],
    categories: [
      { id: 'c-a', name: 'Mercado' },
      { id: 'c-b', name: 'Lazer' },
    ],
    ...overrides,
  })
}

function Where() {
  return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>
}

function renderAt(url = '/relatorios', ui = <Reports />) {
  return render(
    <HideValuesProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/relatorios" element={ui} />
          <Route path="/mes/:month" element={<Where />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </HideValuesProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  getYear.mockReset()
  getCurrentHousehold.mockReset()
  getCurrentHousehold.mockResolvedValue({ id: 'h-1', name: 'Casa' })
  getYear.mockImplementation(async (year: number) => ({ ...reportOf(), year }))
})

describe('Relatórios → Ano', () => {
  it('shows a skeleton while the year loads, then the report', async () => {
    let resolve!: (report: YearReport) => void
    getYear.mockReturnValue(new Promise<YearReport>((done) => (resolve = done)))
    renderAt()
    const loading = await screen.findByRole('status', { name: 'Carregando o ano' })
    expect(loading).toHaveAttribute('aria-busy', 'true')
    resolve(reportOf())
    expect(await screen.findByRole('heading', { name: 'Resumo do ano' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Carregando o ano' })).not.toBeInTheDocument()
  })

  it('loads the current year by default and one year at once, never a month at a time', async () => {
    renderAt()
    await screen.findByRole('heading', { name: 'Resumo do ano' })
    expect(getYear).toHaveBeenCalledTimes(1)
    expect(getYear).toHaveBeenCalledWith(2026)
  })

  it('summarizes the year', async () => {
    renderAt()
    const summary = (await screen.findByRole('heading', { name: 'Resumo do ano' })).closest('section')!
    // 10 counted months (mar–dec): income 10 × 10.000,00.
    expect(within(summary).getByRole('heading', { name: 'Renda pessoal' }).parentElement).toHaveTextContent('R$ 100.000,00')
    expect(within(summary).getByRole('heading', { name: 'Taxa de poupança' })).toBeInTheDocument()
    expect(within(summary).getByText('Os meses previstos entram na soma com os valores do plano.')).toBeInTheDocument()
  })

  it('shows "—" and no rate when there is no income', async () => {
    getYear.mockResolvedValue({ ...reportOf({ items: [], transactions: [] }), year: 2026 })
    renderAt()
    const rate = (await screen.findByRole('heading', { name: 'Taxa de poupança' })).closest('section')!
    expect(rate).toHaveTextContent('—')
    expect(rate).toHaveTextContent('Sem renda no ano')
  })

  it('lists the months: future ones as previsto, those before the start as —', async () => {
    renderAt()
    const table = (await screen.findByRole('region', { name: 'Tabela mês a mês' })).querySelector('table')!
    const rows = within(table).getAllByRole('row')
    const row = (label: string) => rows.find((r) => within(r).queryByRole('link', { name: `Abrir ${label}` }))!

    // Before the household started (march 2026): "—".
    expect(row('jan/2026')).toHaveTextContent('—')
    expect(within(row('jan/2026')).queryByText('previsto')).not.toBeInTheDocument()
    // Up to the current month: what happened.
    expect(row('abr/2026')).toHaveTextContent('R$ 10.000,00')
    expect(within(row('abr/2026')).queryByText('previsto')).not.toBeInTheDocument()
    // After it: plan values, labelled.
    expect(within(row('ago/2026')).getByText('previsto')).toBeInTheDocument()
    // Columns: Mês, Renda, the groups, Guardado, Sobra.
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Mês', 'Renda pessoal', 'Fixos', 'Cartões', 'Dia a dia', 'Guardado', 'Sobra',
    ])
    expect(within(rows.at(-1)!).getByText('Total do ano')).toBeInTheDocument()
  })

  it('writes the chart as text and as the table', async () => {
    renderAt()
    const chart = await screen.findByRole('img', { name: /Renda e gastos por mês/ })
    expect(chart.getAttribute('aria-label')).toContain('abr Renda pessoal R$ 10.000,00')
    expect(chart.getAttribute('aria-label')).toContain('jan sem dados')
    expect(screen.getByRole('region', { name: 'Tabela mês a mês' })).toBeInTheDocument()
  })

  it('opens Mês for the tapped month', async () => {
    renderAt()
    const table = (await screen.findByRole('region', { name: 'Tabela mês a mês' })).querySelector('table')!
    fireEvent.click(within(table).getByRole('link', { name: 'Abrir abr/2026' }))
    expect(screen.getAllByTestId('where').at(-1)).toHaveTextContent('/mes/2026-04?aba=plano')
  })

  it('opens the card tab from the statements table', async () => {
    renderAt()
    const table = (await screen.findByRole('region', { name: 'Tabela de faturas por cartão' })).querySelector('table')!
    expect(within(table).getByRole('link', { name: 'Abrir mai/2026' })).toHaveAttribute('href', '/mes/2026-05?aba=cartoes')
  })

  it('ranks the categories with the same "Demais categorias" bucket as Início', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`, accountId: 'a-check', type: 'expense', amountCents: -(10_000 - i * 100), competenceMonth: '2026-04-01',
      categoryId: `c-${i}`, monthEntryId: null, invoiceMonth: null,
    }))
    getYear.mockResolvedValue(
      reportOf({ transactions: many, categories: many.map((_, i) => ({ id: `c-${i}`, name: `Categoria ${i}` })) }),
    )
    renderAt()
    const legend = await screen.findByRole('list', { name: 'Para onde foi o ano' })
    const bucket = within(legend).getByRole('button', { name: /Demais categorias \(2\)/ })
    expect(bucket).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(bucket)
    expect(bucket).toHaveAttribute('aria-expanded', 'true')
    expect(within(legend).getByText('Categoria 7')).toBeVisible()
  })

  it('shows the statements of each card', async () => {
    renderAt()
    const section = (await screen.findByRole('heading', { name: 'Faturas dos cartões' })).closest('section')!
    expect(within(section).getAllByText(/Cartão A/).length).toBeGreaterThan(0)
    const mark = section.querySelector('.year-card-mark') as HTMLElement
    expect(mark.style.background).toContain('--account-purple')
    expect(within(section).getByRole('img', { name: /Faturas de Cartão A/ })).toBeInTheDocument()
  })

  it('shows the company only for a household with a CNPJ', async () => {
    renderAt()
    await screen.findByRole('heading', { name: 'Resumo do ano' })
    expect(screen.queryByRole('heading', { name: 'Empresa' })).not.toBeInTheDocument()
  })

  it('shows revenue, costs and profit by month for a CNPJ', async () => {
    getYear.mockResolvedValue(
      reportOf({
        profile: 'cnpj',
        items: [
          { id: 'i-rev', kind: 'business_revenue', name: 'Faturamento', default_amount_cents: 800_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, category_id: null },
          { id: 'i-cost', kind: 'business_cost', name: 'Imposto', default_amount_cents: 300_000, start_month: '2026-01-01', end_month: null, is_owner_salary: false, category_id: null },
        ],
      }),
    )
    renderAt()
    const section = (await screen.findByRole('heading', { name: 'Empresa' })).closest('section')!
    const april = within(section).getByRole('link', { name: 'Abrir abr/2026' }).closest('tr')!
    expect(april).toHaveTextContent('R$ 8.000,00')
    expect(april).toHaveTextContent('R$ 3.000,00')
    expect(april).toHaveTextContent('R$ 5.000,00')
    // The company's month opens on Entradas.
    expect(within(section).getByRole('link', { name: 'Abrir abr/2026' })).toHaveAttribute('href', '/mes/2026-04?aba=entradas')
  })

  it('masks every amount while values are hidden', async () => {
    localStorage.setItem('financas:hide-values', '1')
    renderAt()
    await screen.findByRole('heading', { name: 'Resumo do ano' })
    expect(document.body.textContent).toContain('R$ •••••')
    expect(document.body.textContent).not.toMatch(/R\$ \d/)
    expect(screen.getByRole('img', { name: /Renda e gastos/ }).getAttribute('aria-label')).not.toMatch(/\d{2}\.\d{3}/)
  })

  it('says so when the year has no data', async () => {
    getYear.mockResolvedValue({ ...reportOf({ year: 2025 }), years: { first: 2025, last: 2027 } })
    renderAt('/relatorios?ano=2025')
    expect(await screen.findByText('Sem dados neste ano.')).toBeInTheDocument()
  })

  it('offers a retry when loading fails', async () => {
    getYear.mockRejectedValueOnce(new Error('boom'))
    renderAt()
    expect(await screen.findByText('Não foi possível carregar o ano.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { name: 'Resumo do ano' })).toBeInTheDocument()
    expect(getYear).toHaveBeenCalledTimes(2)
  })

  it('tells a user without a household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderAt()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
    expect(getYear).not.toHaveBeenCalled()
  })
})

describe('Relatórios → Ano: year selector', () => {
  it('changes the year in the address and loads it', async () => {
    getYear.mockImplementation(async (year: number) => ({ ...reportOf({ startMonth: '2025-01-01' }), year, years: { first: 2025, last: 2027 } }))
    renderAt()
    await screen.findByRole('heading', { name: 'Resumo do ano' })
    fireEvent.click(screen.getByRole('button', { name: 'Ano anterior' }))
    await waitFor(() => expect(getYear).toHaveBeenCalledWith(2025))
    expect(screen.getAllByTestId('where')[0]).toHaveTextContent('/relatorios?ano=2025')
  })

  it('disables the years before the household started and after next year', async () => {
    getYear.mockImplementation(async (year: number) => ({ ...reportOf({ startMonth: '2026-03-01' }), year }))
    renderAt()
    await screen.findByRole('heading', { name: 'Resumo do ano' })
    expect(screen.getByRole('button', { name: 'Ano anterior' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Próximo ano' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Próximo ano' }))
    await waitFor(() => expect(getYear).toHaveBeenCalledWith(2027))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Próximo ano' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Ano anterior' })).toBeEnabled()
  })

  it('sends a year typed before the household started to the first year', async () => {
    getYear.mockImplementation(async (year: number) => ({ ...reportOf({ startMonth: '2026-03-01' }), year }))
    renderAt('/relatorios?ano=2019')
    await waitFor(() => expect(screen.getAllByTestId('where')[0]).toHaveTextContent('/relatorios?ano=2026'))
    await waitFor(() => expect(getYear).toHaveBeenLastCalledWith(2026))
  })

  it('shows each month as a compact card on a phone, with the group breakdown on demand', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 599px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    try {
      getCurrentHousehold.mockResolvedValue({ id: 'h', name: 'Casa' })
      getYear.mockResolvedValue(reportOf())
      renderAt('/relatorios?ano=2026')
      const list = await screen.findByRole('list', { name: 'Tabela mês a mês' })
      expect(within(list).getAllByText('Ver por grupo').length).toBeGreaterThan(0)
      expect(screen.queryByRole('table', { name: 'Tabela mês a mês' })).not.toBeInTheDocument()
      expect(within(list).getByRole('link', { name: 'Abrir jun/2026' })).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
