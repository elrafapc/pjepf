import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavingsData, SpendingLine } from '../data/savings.ts'
import { buildSavingsReport, type NecessityCategory } from '../domain/necessity.ts'
import { HideValuesProvider } from '../ui/HideValues.tsx'

const getSavingsData = vi.fn()
vi.mock('../data/savings.ts', () => ({ getSavingsData: (month: string) => getSavingsData(month) }))
const getCurrentHousehold = vi.fn()
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))
vi.mock('../data/year.ts', () => ({ getYear: vi.fn(() => new Promise(() => {})) }))
vi.mock('../data/transactions.ts', () => ({ localDate: () => '2026-06-15' }))

const { default: Reports } = await import('../pages/Reports.tsx')

// Fake values only, in cents.
const line = (id: string, categoryId: string, cents: number, extra: Partial<SpendingLine> = {}): SpendingLine => ({
  id,
  accountId: 'a-check',
  type: 'expense',
  categoryId,
  monthEntryId: null,
  competenceMonth: '2026-06-01',
  invoiceMonth: null,
  amountCents: -cents,
  date: '2026-06-10',
  description: null,
  installmentNumber: null,
  installmentCount: null,
  ...extra,
})

const classified: NecessityCategory[] = [
  { id: 'c-food', name: 'Mercado', necessity: 'essential' },
  { id: 'c-fun', name: 'Lazer', necessity: 'superfluous' },
  { id: 'c-subs', name: 'Assinaturas', necessity: 'superfluous' },
  { id: 'c-misc', name: 'Diversos', necessity: 'unclassified' },
]

function dataOf(categories: NecessityCategory[] = classified, lines: SpendingLine[] = []): SavingsData {
  const all = lines.length
    ? lines
    : [
        line('t1', 'c-food', 60_000, { description: 'Feira' }),
        line('t2', 'c-fun', 30_000, { description: 'Cinema', date: '2026-06-20' }),
        line('t3', 'c-fun', 10_000, { description: 'Show', date: '2026-06-02' }),
        line('t4', 'c-subs', 5_000),
        line('t5', 'c-misc', 5_000),
        line('p1', 'c-fun', 20_000, { competenceMonth: '2026-05-01', date: '2026-05-10' }),
      ]
  return {
    report: buildSavingsReport({
      month: '2026-06-01',
      checkingId: 'a-check',
      cardIds: [],
      categories,
      closedMonths: ['2026-05-01'],
      transactions: all,
    }),
    categories: categories.map((c) => ({ ...c, householdId: 'h-1', icon: null, archived: false })),
    checkingId: 'a-check',
    cardIds: [],
    lines: all,
  }
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function renderAt(url = '/relatorios?aba=economizar') {
  return render(
    <HideValuesProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/relatorios" element={<Reports />} />
          <Route path="/mais/categorias" element={<p>Categorias</p>} />
        </Routes>
        <Where />
      </MemoryRouter>
    </HideValuesProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  getSavingsData.mockReset()
  getCurrentHousehold.mockReset()
  getCurrentHousehold.mockResolvedValue({ id: 'h-1', name: 'Casa' })
  getSavingsData.mockImplementation(async () => dataOf())
})

describe('Relatórios → Onde economizar', () => {
  it('is a tab next to Ano, in the address', async () => {
    renderAt('/relatorios')
    const tabs = screen.getByRole('tablist', { name: 'Relatórios' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Ano', 'Onde economizar'])
    expect(within(tabs).getByRole('tab', { name: 'Ano' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Onde economizar' }))
    await screen.findByRole('heading', { name: 'Essencial e supérfluo' })
    expect(screen.getByTestId('where')).toHaveTextContent('/relatorios?aba=economizar')
  })

  it('reads the current month by default and the month from the address', async () => {
    renderAt()
    await screen.findByRole('heading', { name: 'Essencial e supérfluo' })
    expect(getSavingsData).toHaveBeenCalledWith('2026-06-01')
    expect(screen.getByRole('button', { name: /jun\/2026/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }))
    await waitFor(() => expect(getSavingsData).toHaveBeenCalledWith('2026-05-01'))
    expect(screen.getByTestId('where')).toHaveTextContent('aba=economizar&mes=2026-05-01')
  })

  it('shows the split with amounts and shares, every part written', async () => {
    renderAt()
    const split = (await screen.findByRole('heading', { name: 'Essencial e supérfluo' })).closest('section')!
    expect(within(split).getByRole('img', { name: /Essencial R\$ 600,00, Supérfluo R\$ 450,00, Sem classificação R\$ 50,00/ })).toBeInTheDocument()
    const rows = within(split).getAllByRole('listitem').map((li) => li.textContent)
    expect(rows[0]).toContain('Essencial')
    expect(rows[0]).toContain('R$ 600,00')
    expect(rows[0]).toContain('54,5%')
    expect(rows[1]).toContain('R$ 450,00')
    expect(rows[1]).toContain('40,9%')
    expect(rows[2]).toContain('R$ 50,00')
    expect(rows[2]).toContain('4,5%')
    expect(split).toHaveTextContent('Total do mês: R$ 1.100,00')
  })

  it('ranks the superfluous categories with the average and the variation', async () => {
    renderAt()
    const ranking = (await screen.findByRole('heading', { name: 'Supérfluos do mês' })).closest('section')!
    const items = within(ranking).getAllByRole('button', { expanded: false })
    expect(items).toHaveLength(2)
    // Lazer: 400,00 this month, 200,00 in the closed month → ▲ 200,00 above.
    expect(items[0]).toHaveTextContent('Lazer')
    expect(items[0]).toHaveTextContent('R$ 400,00')
    expect(items[0]).toHaveTextContent('Média dos últimos meses fechados: R$ 200,00')
    expect(items[0]).toHaveTextContent('▲ R$ 200,00 acima da média')
    expect(items[1]).toHaveTextContent('Assinaturas')
    expect(items[1]).toHaveTextContent('▲ R$ 50,00 acima da média')
  })

  it('shows a decrease with its own sign and words', async () => {
    getSavingsData.mockResolvedValue(
      dataOf(classified, [line('t2', 'c-fun', 10_000), line('p1', 'c-fun', 30_000, { competenceMonth: '2026-05-01', date: '2026-05-10' })]),
    )
    renderAt()
    const item = (await screen.findByRole('button', { name: /Lazer/ }))
    expect(item).toHaveTextContent('▼ R$ 200,00 abaixo da média')
  })

  it('says there is no average before a month is closed', async () => {
    const data = dataOf()
    data.report = buildSavingsReport({ month: '2026-06-01', checkingId: 'a-check', cardIds: [], categories: classified, closedMonths: [], transactions: data.lines })
    getSavingsData.mockResolvedValue(data)
    renderAt()
    expect(await screen.findAllByText('Sem média ainda: feche um mês anterior.')).toHaveLength(2)
  })

  it('opens the category to list its transactions of the month, newest first', async () => {
    renderAt()
    const lazer = await screen.findByRole('button', { name: /Lazer/ })
    expect(lazer).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(lazer)
    expect(lazer).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('list', { name: 'Gastos de Lazer no mês' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('20/06')
    expect(rows[0]).toHaveTextContent('Cinema')
    expect(rows[0]).toHaveTextContent('R$ 300,00')
    expect(rows[1]).toHaveTextContent('02/06')
    expect(rows[1]).toHaveTextContent('Show')
    fireEvent.click(lazer)
    expect(screen.queryByRole('list', { name: 'Gastos de Lazer no mês' })).not.toBeInTheDocument()
  })

  it('warns about unclassified categories with spending and links to Categorias', async () => {
    renderAt()
    const banner = await screen.findByRole('note')
    expect(banner).toHaveTextContent('Classifique 1 categoria para ver mais')
    fireEvent.click(within(banner).getByRole('link', { name: 'Classificar' }))
    expect(await screen.findByText('Categorias')).toBeInTheDocument()
  })

  it('has no banner when every category with spending is classified', async () => {
    getSavingsData.mockResolvedValue(dataOf(classified.slice(0, 3), [line('t1', 'c-food', 1_000)]))
    renderAt()
    await screen.findByRole('heading', { name: 'Essencial e supérfluo' })
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByText('Nenhum gasto supérfluo neste mês.')).toBeInTheDocument()
  })

  it('shows an empty state, and no chart, when nothing is classified', async () => {
    getSavingsData.mockResolvedValue(dataOf(classified.map((c) => ({ ...c, necessity: 'unclassified' as const }))))
    renderAt()
    expect(await screen.findByRole('heading', { name: 'Nenhuma categoria classificada ainda' })).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Classificar categorias' })).toHaveAttribute('href', '/mais/categorias')
  })

  it('says so when the month has no spending', async () => {
    getSavingsData.mockResolvedValue(dataOf(classified, [line('x', 'c-food', 1_000, { competenceMonth: '2026-01-01' })]))
    renderAt()
    expect(await screen.findByText('Nenhum gasto com categoria neste mês.')).toBeInTheDocument()
  })

  it('shows a skeleton while it loads', async () => {
    getSavingsData.mockReturnValue(new Promise(() => {}))
    renderAt()
    expect(await screen.findByRole('status', { name: 'Carregando o mês' })).toHaveAttribute('aria-busy', 'true')
  })

  it('shows an error with a way to try again', async () => {
    getSavingsData.mockRejectedValueOnce(new Error('boom'))
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar o mês.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { name: 'Essencial e supérfluo' })).toBeInTheDocument()
  })

  it('follows "ocultar valores"', async () => {
    localStorage.setItem('financas:hide-values', '1')
    renderAt()
    const ranking = (await screen.findByRole('heading', { name: 'Supérfluos do mês' })).closest('section')!
    expect(ranking).not.toHaveTextContent('R$ 400,00')
    expect(ranking).toHaveTextContent('R$ •••••')
  })

  it('says so without a household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderAt()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
    expect(getSavingsData).not.toHaveBeenCalled()
  })
})
