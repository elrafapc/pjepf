import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ItemKind } from '../domain/recurrence.ts'
import { ItemFormSheet } from './ItemFormSheet.tsx'

// Fake values only.
const MONTH = '2026-03-01'

type Extra = {
  error?: string
  groups?: { id: string; name: string }[]
  defaultGroupId?: string
  debts?: { id: string; name: string }[]
}

function renderForm(kind: ItemKind = 'business_revenue', extra: Extra = {}) {
  const onSave = vi.fn()
  const onClose = vi.fn()
  render(
    <ItemFormSheet open kind={kind} title="Novo item" month={MONTH} onSave={onSave} onClose={onClose} {...extra} />,
  )
  return { onSave, onClose, form: within(screen.getByRole('form', { name: 'Novo item' })) }
}

function fill(form: ReturnType<typeof renderForm>['form'], name: string, digits: string) {
  fireEvent.change(form.getByLabelText('Nome'), { target: { value: name } })
  fireEvent.change(form.getByLabelText('Valor'), { target: { value: digits } })
}

describe('ItemFormSheet', () => {
  it('is closed when not open', () => {
    render(<ItemFormSheet open={false} kind="fixed" title="Novo item" month={MONTH} onSave={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('saves a recurring item with no end month by default', () => {
    const { form, onSave } = renderForm()
    fill(form, '  Cliente A ', '100000')
    expect(form.getByRole('radio', { name: 'Todo mês' })).toHaveAttribute('aria-checked', 'true')
    expect(form.getByLabelText('Sem data de fim')).toBeChecked()
    expect(form.queryByLabelText('Mês final')).not.toBeInTheDocument()
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith({
      name: 'Cliente A',
      amount: 100_000,
      amountType: 'fixed',
      percent: null,
      base: null,
      recurring: true,
      startMonth: MONTH,
      endMonth: null,
      isOwnerSalary: false,
      budgetGroupId: null,
      debtId: null,
    })
  })

  it('picks months from a pt-BR select, not a date picker', () => {
    const { form } = renderForm()
    const start = form.getByLabelText('Mês inicial')
    expect(start.tagName).toBe('SELECT')
    expect(start).toHaveDisplayValue('mar/2026')
    expect(within(start).getByRole('option', { name: 'jan/2027' })).toBeInTheDocument()
    expect(document.querySelector('input[type="month"], input[type="date"]')).toBeNull()
  })

  it('reveals Mês final when "Sem data de fim" is unchecked', () => {
    const { form, onSave } = renderForm()
    fill(form, 'Cliente', '500')
    fireEvent.change(form.getByLabelText('Mês inicial'), { target: { value: '2026-04-01' } })
    fireEvent.click(form.getByLabelText('Sem data de fim'))
    const end = form.getByLabelText('Mês final')
    expect(end).toHaveDisplayValue('mar/2026')
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(form.getByRole('alert')).toHaveTextContent('O mês final não pode ser antes do mês inicial.')
    expect(onSave).not.toHaveBeenCalled()

    fireEvent.change(end, { target: { value: '2026-12-01' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ startMonth: '2026-04-01', endMonth: '2026-12-01' }))
  })

  it('saves a one-off in the chosen month, without end month', () => {
    const { form, onSave } = renderForm('personal_income')
    fill(form, 'Reembolso', '5000')
    fireEvent.click(form.getByRole('radio', { name: 'Só uma vez' }))
    expect(form.queryByLabelText('Sem data de fim')).not.toBeInTheDocument()
    fireEvent.change(form.getByLabelText('Mês'), { target: { value: '2026-05-01' } })
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith({
      name: 'Reembolso',
      amount: 5_000,
      amountType: 'fixed',
      percent: null,
      base: null,
      recurring: false,
      startMonth: '2026-05-01',
      endMonth: null,
      isOwnerSalary: false,
      budgetGroupId: null,
      debtId: null,
    })
  })

  it('offers "É o pró-labore" only for business costs', () => {
    const { form, onSave } = renderForm('business_cost')
    fill(form, 'Pró-labore', '100000')
    fireEvent.click(form.getByLabelText('É o pró-labore'))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ isOwnerSalary: true }))
  })

  it('offers "É salário" only for recurring personal income (ADR-050)', () => {
    const { form, onSave } = renderForm('personal_income')
    fill(form, 'Salário', '500000')
    fireEvent.click(form.getByLabelText('É salário'))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ isSalary: true }))
  })

  it('hides "É salário" outside personal income', () => {
    const { form } = renderForm('business_revenue')
    expect(form.queryByLabelText('É salário')).not.toBeInTheDocument()
  })

  it('hides "É o pró-labore" outside business costs', () => {
    const { form } = renderForm('business_revenue')
    expect(form.queryByLabelText('É o pró-labore')).not.toBeInTheDocument()
  })

  it('requires a name', () => {
    const { form, onSave } = renderForm()
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(form.getByLabelText('Nome')).toHaveAttribute('aria-invalid', 'true')
    expect(form.getByRole('alert')).toHaveTextContent('Informe o nome.')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('shows a save error and closes with Cancelar', () => {
    const { onClose } = renderForm('fixed', { error: 'Não foi possível salvar.' })
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível salvar.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onClose).toHaveBeenCalled()
  })

  describe('percent items (ADR-026)', () => {
    it('offers "Fixo | % de…" only for recurring items whose kind allows a base', () => {
      const revenue = renderForm('business_revenue')
      expect(revenue.form.queryByRole('radio', { name: '% de…' })).not.toBeInTheDocument()
    })

    it('saves an outflow as 10% of personal income by default', () => {
      const { form, onSave } = renderForm('other_outflow')
      fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'Item em %' } })
      expect(form.getByRole('radio', { name: 'Fixo' })).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(form.getByRole('radio', { name: '% de…' }))
      expect(form.queryByLabelText('Valor')).not.toBeInTheDocument()
      const base = form.getByLabelText('Sobre')
      expect(within(base).getAllByRole('option').map((option) => option.textContent)).toEqual(['Lucro do CNPJ', 'Renda pessoal'])
      expect(base).toHaveDisplayValue('Renda pessoal')
      fireEvent.change(form.getByLabelText('Percentual'), { target: { value: '10' } })
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Item em %', amount: 0, amountType: 'percent', percent: 1000, base: 'personal_income', recurring: true }),
      )
    })

    it('a business cost can only be a percent of revenue', () => {
      const { form, onSave } = renderForm('business_cost')
      fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'DAS' } })
      fireEvent.click(form.getByRole('radio', { name: '% de…' }))
      expect(within(form.getByLabelText('Sobre')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Receita do CNPJ'])
      fireEvent.change(form.getByLabelText('Percentual'), { target: { value: '6' } })
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ amountType: 'percent', percent: 600, base: 'gross_revenue' }))
    })

    it('rejects an invalid percent', () => {
      const { form, onSave } = renderForm('fixed')
      fireEvent.change(form.getByLabelText('Nome'), { target: { value: 'X' } })
      fireEvent.click(form.getByRole('radio', { name: '% de…' }))
      fireEvent.change(form.getByLabelText('Percentual'), { target: { value: '120' } })
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(form.getByText('Informe um percentual entre 0,01 e 100.')).toBeInTheDocument()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('a one-off is always a fixed amount', () => {
      const { form, onSave } = renderForm('other_outflow')
      fireEvent.click(form.getByRole('radio', { name: '% de…' }))
      fireEvent.click(form.getByRole('radio', { name: 'Só uma vez' }))
      expect(form.queryByRole('radio', { name: '% de…' })).not.toBeInTheDocument()
      fill(form, 'Oferta', '5000')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ amount: 5000, amountType: 'fixed', percent: null, base: null }))
    })
  })

  describe('"Grupo do plano" (ADR-030)', () => {
    const groups = [
      { id: 'g-fixos', name: 'Fixos' },
      { id: 'g-outros', name: 'Outros' },
    ]

    it('offers the groups for outflows, starting on the default, and saves the choice', () => {
      const { form, onSave } = renderForm('other_outflow', { groups, defaultGroupId: 'g-outros' })
      const select = form.getByLabelText('Grupo do plano')
      expect(select).toHaveValue('g-outros')
      fireEvent.change(select, { target: { value: 'g-fixos' } })
      fill(form, 'Item em %', '5000')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Item em %', budgetGroupId: 'g-fixos' }))
    })

    it('is not offered for income or without groups', () => {
      expect(renderForm('personal_income', { groups }).form.queryByLabelText('Grupo do plano')).not.toBeInTheDocument()
    })

    it('without groups saves no group', () => {
      const { form, onSave } = renderForm('fixed')
      expect(form.queryByLabelText('Grupo do plano')).not.toBeInTheDocument()
      fill(form, 'Luz', '100')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ budgetGroupId: null }))
    })
  })

  describe('"Dia do vencimento" (ADR-038)', () => {
    const label = 'Dia do vencimento (opcional)'

    it('saves the day of an outflow', () => {
      const { form, onSave } = renderForm('fixed')
      fireEvent.change(form.getByLabelText(label), { target: { value: '5' } })
      fill(form, 'Luz', '100')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ dueDay: 5 }))
    })

    it('is optional', () => {
      const { form, onSave } = renderForm('fixed')
      fill(form, 'Luz', '100')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave.mock.calls[0]![0]).not.toHaveProperty('dueDay')
    })

    it('refuses a day outside 1–31', () => {
      const { form, onSave } = renderForm('other_outflow')
      fireEvent.change(form.getByLabelText(label), { target: { value: '32' } })
      fill(form, 'Luz', '100')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(form.getByText('Informe um dia entre 1 e 31.')).toBeInTheDocument()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('is not offered for income', () => {
      expect(renderForm('personal_income').form.queryByLabelText(label)).not.toBeInTheDocument()
    })
  })

  describe('"Dívida vinculada" (T16)', () => {
    const debts = [{ id: 'd-1', name: 'Financiamento' }]

    it('offers the debts for outflows and saves the choice', () => {
      const { form, onSave } = renderForm('fixed', { debts })
      const select = form.getByLabelText('Dívida vinculada')
      expect(select).toHaveValue('')
      fireEvent.change(select, { target: { value: 'd-1' } })
      fill(form, 'Parcela', '5000')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Parcela', debtId: 'd-1' }))
    })

    it('saves no debt when "Nenhuma" stays selected', () => {
      const { form, onSave } = renderForm('other_outflow', { debts })
      fill(form, 'Presente', '5000')
      fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ debtId: null }))
    })

    it('is not offered for income', () => {
      expect(renderForm('personal_income', { debts }).form.queryByLabelText('Dívida vinculada')).not.toBeInTheDocument()
    })

    it('is not offered without debts', () => {
      expect(renderForm('fixed').form.queryByLabelText('Dívida vinculada')).not.toBeInTheDocument()
    })
  })
})
