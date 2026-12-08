import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ItemKind } from '../domain/recurrence.ts'
import { ItemFormSheet } from './ItemFormSheet.tsx'

// Fake values only.
const MONTH = '2026-03-01'

function renderForm(kind: ItemKind = 'business_revenue', extra: { error?: string } = {}) {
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
      recurring: true,
      startMonth: MONTH,
      endMonth: null,
      isOwnerSalary: false,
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
      recurring: false,
      startMonth: '2026-05-01',
      endMonth: null,
      isOwnerSalary: false,
    })
  })

  it('offers "É o pró-labore" only for business costs', () => {
    const { form, onSave } = renderForm('business_cost')
    fill(form, 'Pró-labore', '100000')
    fireEvent.click(form.getByLabelText('É o pró-labore'))
    fireEvent.click(form.getByRole('button', { name: 'Salvar' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ isOwnerSalary: true }))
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
})
