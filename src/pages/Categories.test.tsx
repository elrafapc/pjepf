import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listCategories: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  archiveCategory: vi.fn(),
  unarchiveCategory: vi.fn(),
  setCategoryNecessity: vi.fn(),
}))
const getCurrentHousehold = vi.fn()
vi.mock('../data/categories.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../data/categories.ts')>()),
  ...api,
}))
vi.mock('../data/household.ts', () => ({ getCurrentHousehold: () => getCurrentHousehold() }))

const { default: Categories } = await import('./Categories.tsx')
const { DuplicateCategoryError } = await import('../data/categories.ts')

// Fake values only.
const household = { id: 'household-1', name: 'Casa' }
const category = (id: string, name: string, archived = false) => ({ id, householdId: household.id, name, icon: null, archived, necessity: 'unclassified' as const })

function renderPage() {
  return render(
    <MemoryRouter>
      <Categories />
    </MemoryRouter>,
  )
}

function card(title: string) {
  return within(screen.getByRole('region', { name: title }))
}

beforeEach(() => {
  vi.clearAllMocks()
  getCurrentHousehold.mockResolvedValue(household)
  api.listCategories.mockResolvedValue([category('c1', 'Supermercado'), category('c2', 'Farmácia'), category('c3', 'Lazer', true)])
  for (const fn of [api.createCategory, api.renameCategory, api.archiveCategory, api.unarchiveCategory, api.setCategoryNecessity])
    fn.mockResolvedValue({})
})

describe('Categories', () => {
  it('lists active and archived categories, with a way back to Mais', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Categorias' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mais' })).toHaveAttribute('href', '/mais')
    await screen.findByRole('region', { name: 'Ativas' })
    expect(card('Ativas').getByRole('button', { name: 'Editar Supermercado' })).toBeInTheDocument()
    expect(card('Ativas').getByRole('button', { name: 'Editar Farmácia' })).toBeInTheDocument()
    expect(card('Arquivadas').getByText('Lazer')).toBeInTheDocument()
    expect(api.listCategories).toHaveBeenCalledWith({ includeArchived: true })
  })

  it('creates a category in a sheet and reloads', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova categoria' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Nova categoria' }))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: ' Pets ' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.createCategory).toHaveBeenCalledWith('household-1', 'Pets'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.listCategories).toHaveBeenCalledTimes(2)
  })

  it('requires a name', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova categoria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Informe o nome.')).toBeInTheDocument()
    expect(api.createCategory).not.toHaveBeenCalled()
  })

  it('renames a category', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Supermercado' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Editar categoria' }))
    expect(sheet.getByLabelText('Nome')).toHaveValue('Supermercado')
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'Mercado' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.renameCategory).toHaveBeenCalledWith('c1', 'Mercado'))
  })

  it('archives from the edit sheet and reactivates from the archived list', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Farmácia' }))
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }))
    await waitFor(() => expect(api.archiveCategory).toHaveBeenCalledWith('c2'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.click(await screen.findByRole('button', { name: 'Reativar Lazer' }))
    await waitFor(() => expect(api.unarchiveCategory).toHaveBeenCalledWith('c3'))
  })

  it('keeps the sheet open on a duplicate name', async () => {
    api.createCategory.mockRejectedValue(new DuplicateCategoryError('Farmácia'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova categoria' }))
    const sheet = within(screen.getByRole('dialog'))
    fireEvent.change(sheet.getByLabelText('Nome'), { target: { value: 'farmácia' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Salvar' }))
    expect(await sheet.findByRole('alert')).toHaveTextContent('Já existe uma categoria com esse nome.')
  })

  it('shows other save errors', async () => {
    api.unarchiveCategory.mockRejectedValue(new Error('boom'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Reativar Lazer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  })

  it('shows the empty state', async () => {
    api.listCategories.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('Nenhuma categoria ainda.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Arquivadas' })).not.toBeInTheDocument()
  })

  it('shows a load error and retries', async () => {
    api.listCategories.mockRejectedValueOnce(new Error('boom'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar as categorias.')
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('button', { name: 'Editar Supermercado' })).toBeInTheDocument()
  })

  it('tells a user without a household', async () => {
    getCurrentHousehold.mockResolvedValue(null)
    renderPage()
    expect(await screen.findByText('Sua conta ainda não faz parte de um domicílio.')).toBeInTheDocument()
  })

  describe('classification (Essencial / Supérfluo / Sem classificação)', () => {
    it('shows a 3-state control per category, active and archived, all starting unclassified', async () => {
      renderPage()
      await screen.findByRole('region', { name: 'Ativas' })
      for (const name of ['Supermercado', 'Farmácia', 'Lazer']) {
        const group = screen.getByRole('radiogroup', { name: `Classificação de ${name}` })
        expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Essencial', 'Supérfluo', 'Sem classificação'])
        expect(within(group).getByRole('radio', { name: 'Sem classificação' })).toBeChecked()
      }
    })

    it('saves on change, showing it at once', async () => {
      renderPage()
      await screen.findByRole('region', { name: 'Ativas' })
      const group = within(screen.getByRole('radiogroup', { name: 'Classificação de Supermercado' }))
      fireEvent.click(group.getByRole('radio', { name: 'Essencial' }))
      expect(group.getByRole('radio', { name: 'Essencial' })).toBeChecked()
      await waitFor(() => expect(api.setCategoryNecessity).toHaveBeenCalledWith('c1', 'essential'))
      expect(api.listCategories).toHaveBeenCalledTimes(1)
    })

    it('goes back and says so when the save fails', async () => {
      api.listCategories.mockResolvedValue([{ ...category('c1', 'Supermercado'), necessity: 'superfluous' }])
      api.setCategoryNecessity.mockRejectedValue(new Error('boom'))
      renderPage()
      await screen.findByRole('region', { name: 'Ativas' })
      const group = within(screen.getByRole('radiogroup', { name: 'Classificação de Supermercado' }))
      fireEvent.click(group.getByRole('radio', { name: 'Essencial' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar a classificação. Tente novamente.')
      expect(group.getByRole('radio', { name: 'Supérfluo' })).toBeChecked()
    })

    it('asks again after a failed load', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        api.listCategories.mockRejectedValueOnce(new Error('offline'))
        renderPage()
        expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar as categorias.')
        await vi.advanceTimersByTimeAsync(2_100)
        expect(await screen.findByRole('region', { name: 'Ativas' })).toBeInTheDocument()
        expect(api.listCategories).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
