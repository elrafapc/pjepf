import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { currentMonth } from '../domain/month.ts'
import type { OnboardingStatus } from '../domain/onboarding.ts'

const api = vi.hoisted(() => ({
  getOnboardingStatus: vi.fn(),
  finishOnboarding: vi.fn(),
  skipOnboarding: vi.fn(),
}))
vi.mock('../data/onboarding.ts', () => api)

const { default: Welcome, RULE_LINK } = await import('./Welcome.tsx')

// Fake values only.
const status = (over: Partial<OnboardingStatus> = {}): OnboardingStatus => ({
  householdId: 'h1',
  done: false,
  skipped: false,
  founder: true,
  displayName: null,
  ...over,
})

function renderWelcome() {
  return render(
    <MemoryRouter initialEntries={['/boas-vindas']}>
      <Routes>
        <Route path="/boas-vindas" element={<Welcome user={{ id: 'u1', email: 'a@example.com' }} />} />
        <Route path="/" element={<h1>Início</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
/** AmountInput builds cents from digits: "1000000" = R$ 10.000,00. */
const type = (label: string | RegExp, digits: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: digits } })

async function toProfile(name = '') {
  renderWelcome()
  await screen.findByRole('heading', { name: 'Como quer ser chamado?' })
  if (name) fireEvent.change(screen.getByLabelText('Seu nome'), { target: { value: name } })
  click('Continuar')
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getOnboardingStatus.mockResolvedValue(status())
  api.finishOnboarding.mockResolvedValue(undefined)
  api.skipOnboarding.mockResolvedValue(undefined)
})

describe('Welcome (/boas-vindas)', () => {
  it('shows six steps with progress, starting with the name', async () => {
    renderWelcome()
    expect(await screen.findByRole('heading', { level: 1, name: 'Como quer ser chamado?' })).toBeInTheDocument()
    expect(screen.getByText('Passo 1 de 6')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Voltar' })).not.toBeInTheDocument()
  })

  it('"Fazer depois" keeps the zeroed plan, saves the name and lands on Início', async () => {
    renderWelcome()
    await screen.findByRole('heading', { name: 'Como quer ser chamado?' })
    fireEvent.change(screen.getByLabelText('Seu nome'), { target: { value: 'Ana' } })
    click('Fazer depois')
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
    expect(api.skipOnboarding).toHaveBeenCalledWith('h1', 'Ana')
    expect(api.finishOnboarding).not.toHaveBeenCalled()
  })

  it('skipping the income ends without a plan', async () => {
    await toProfile()
    fireEvent.click(screen.getByRole('radio', { name: /Salário \(CLT\)/ }))
    click('Continuar')
    await screen.findByRole('heading', { name: 'Quanto você recebe?' })
    click('Pular')
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
    expect(api.skipOnboarding).toHaveBeenCalledWith('h1', '')
  })

  it('"Pular" on how you earn ends without a plan too', async () => {
    await toProfile()
    click('Pular')
    await waitFor(() => expect(api.skipOnboarding).toHaveBeenCalled())
  })

  it('CLT with every "Não sei": the 50-30-20 suggestion, saved with "Começar"', async () => {
    await toProfile('Ana')
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: /Salário \(CLT\)/ }))
    click('Continuar')
    type('Salário líquido por mês', '1000000')
    expect(screen.getByRole('status')).toHaveTextContent('R$ 10.000,00')
    click('Continuar')
    expect(screen.getByText('Se não souber, usamos 50% da sua renda: R$ 5.000,00.')).toBeInTheDocument()
    click('Não sei')
    click('Pular')
    click('Não sei')

    expect(screen.getByRole('heading', { level: 1, name: 'Seu plano' })).toBeInTheDocument()
    const plan = screen.getByRole('list', { name: 'Seu plano' })
    expect(plan).toHaveTextContent('FixosR$ 5.000,0050,00%')
    expect(plan).toHaveTextContent('Dia a diaR$ 3.000,0030,00%')
    expect(plan).toHaveTextContent('PoupançaR$ 2.000,0020,00%')
    expect(plan).toHaveTextContent('OutrosR$ 0,000,00%')
    expect(screen.queryByText(/passam de 50%/)).not.toBeInTheDocument()

    click('Começar')
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
    expect(api.finishOnboarding).toHaveBeenCalledWith({
      householdId: 'h1',
      displayName: 'Ana',
      month: currentMonth(),
      income: { profile: 'clt', salaryCents: 1_000_000, revenueCents: 0, costsCents: 0, withdrawalCents: 0 },
      plan: { fixed: 500_000, cards: 0, daily: 300_000, savings: 200_000, other: 0 },
    })
  })

  it('CNPJ: income is revenue − costs, the withdrawal is prefilled, Outros gets the remainder', async () => {
    await toProfile()
    fireEvent.click(screen.getByRole('radio', { name: /Empresa \(CNPJ\)/ }))
    click('Continuar')
    type('Faturamento médio do CNPJ por mês', '2000000')
    type('Custos e impostos do CNPJ por mês (opcional)', '300000')
    expect(screen.getByLabelText('Quanto você tira para você por mês')).toHaveValue('R$ 17.000,00')
    expect(screen.getByRole('status')).toHaveTextContent('R$ 17.000,00')
    click('Continuar')
    type('Gastos fixos por mês (média)', '600000')
    click('Continuar')
    type('Dia a dia por mês (média)', '200000')
    type('Quanto vai para a fatura do cartão, em média? (opcional)', '100000')
    click('Continuar')
    fireEvent.click(screen.getByRole('radio', { name: '%' }))
    fireEvent.change(screen.getByLabelText('Percentual da renda'), { target: { value: '10' } })
    click('Continuar')

    expect(screen.getByText('O que sobra vai para Outros (R$ 6.300,00), para o plano fechar na sua renda.')).toBeInTheDocument()
    expect(screen.getByText('● Você está guardando menos de 20% da renda.')).toBeInTheDocument()
    click('Começar')
    await waitFor(() =>
      expect(api.finishOnboarding).toHaveBeenCalledWith(
        expect.objectContaining({
          income: { profile: 'cnpj', salaryCents: 0, revenueCents: 2_000_000, costsCents: 300_000, withdrawalCents: 1_700_000 },
          plan: { fixed: 600_000, cards: 100_000, daily: 200_000, savings: 170_000, other: 630_000 },
        }),
      ),
    )
  })

  it('both: salary + revenue − costs; a typed withdrawal is kept', async () => {
    await toProfile()
    fireEvent.click(screen.getByRole('radio', { name: /Os dois/ }))
    click('Continuar')
    type('Salário líquido por mês', '400000')
    type('Faturamento médio do CNPJ por mês', '1000000')
    type('Quanto você tira para você por mês', '500000')
    expect(screen.getByRole('status')).toHaveTextContent('R$ 14.000,00')
    click('Continuar')
    click('Não sei')
    click('Não sei')
    click('Não sei')
    click('Começar')
    await waitFor(() =>
      expect(api.finishOnboarding).toHaveBeenCalledWith(
        expect.objectContaining({
          income: { profile: 'both', salaryCents: 400_000, revenueCents: 1_000_000, costsCents: 0, withdrawalCents: 500_000 },
          plan: { fixed: 700_000, cards: 0, daily: 420_000, savings: 280_000, other: 0 },
        }),
      ),
    )
  })

  it('compares with the 50-30-20 rule, links it in a new tab, and blocks a plan above the income', async () => {
    await toProfile()
    fireEvent.click(screen.getByRole('radio', { name: /Salário \(CLT\)/ }))
    click('Continuar')
    type('Salário líquido por mês', '1000000')
    click('Continuar')
    type('Gastos fixos por mês (média)', '600000')
    click('Continuar')
    click('Não sei')
    click('Não sei')

    expect(screen.getByText('● Seus fixos passam de 50% da renda.')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Entenda a regra 50-30-20/ })
    expect(link).toHaveAttribute('href', RULE_LINK)
    expect(link).toHaveAttribute('target', '_blank')

    click('Ajustar')
    type('Fixos', '900000')
    expect(screen.getByRole('alert')).toHaveTextContent('▲ O plano passa da sua renda em R$ 3.000,00. Ajuste os valores.')
    expect(screen.getByRole('button', { name: 'Começar' })).toBeDisabled()
    type('Fixos', '500000')
    expect(screen.getByRole('button', { name: 'Começar' })).toBeEnabled()
  })

  it('"Voltar" returns to the previous step', async () => {
    await toProfile()
    expect(screen.getByRole('heading', { name: 'Como você recebe?' })).toBeInTheDocument()
    click('Voltar')
    expect(screen.getByRole('heading', { name: 'Como quer ser chamado?' })).toBeInTheDocument()
  })

  it('shows a message and stays when saving fails', async () => {
    api.skipOnboarding.mockRejectedValue(new Error('offline'))
    renderWelcome()
    await screen.findByRole('heading', { name: 'Como quer ser chamado?' })
    click('Fazer depois')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar. Tente de novo.')
  })

  it('a household already set up goes to Início', async () => {
    api.getOnboardingStatus.mockResolvedValue(status({ done: true }))
    renderWelcome()
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
  })

  it('after "Fazer depois" the plan can still be built, the name prefilled', async () => {
    api.getOnboardingStatus.mockResolvedValue(status({ done: true, skipped: true, displayName: 'Bia' }))
    renderWelcome()
    expect(await screen.findByLabelText('Seu nome')).toHaveValue('Bia')
  })

  it('a user without a household goes to Início', async () => {
    api.getOnboardingStatus.mockResolvedValue(null)
    renderWelcome()
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument()
  })
})
