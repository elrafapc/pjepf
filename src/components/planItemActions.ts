// Month-plan item actions shared by the Entradas and Saídas tabs: save an EditAmountSheet edit,
// create an item from ItemFormSheet, and describe percent items (ADR-026).

import { percentCaption } from '../domain/percent.ts'
import { isSkipped, type ItemKind, type MonthItem } from '../domain/recurrence.ts'
import {
  clearOverride,
  createOneOff,
  overrideAmount,
  renameItem,
  skipMonth,
  updateOneOffAmount,
} from '../data/monthEntries.ts'
import { changeAmountFrom, changePercentFrom, createRecurringItem, endRecurringItem } from '../data/recurring.ts'
import type { EditableItem, EditScope } from '../ui/EditAmountSheet.tsx'
import type { ItemFormValues } from '../ui/ItemFormSheet.tsx'

const text = {
  skipped: 'Pulado este mês',
}

/** "10% da renda pessoal", "Pulado este mês", or undefined for a fixed item. */
export function itemCaption(item: MonthItem): string | undefined {
  if (item.amountType !== 'percent' || item.percent === null || item.base === null) return undefined
  return isSkipped(item) ? text.skipped : percentCaption(item.percent, item.base)
}

/** What EditAmountSheet needs to edit the item. */
export function editableItem(item: MonthItem): EditableItem {
  const percent = item.amountType === 'percent' ? item.percent : null
  return {
    name: item.name,
    amount: item.amountCents,
    recurring: item.recurringItemId !== null,
    percent,
    caption: percent !== null && item.base !== null ? percentCaption(percent, item.base) : undefined,
    skipped: isSkipped(item),
  }
}

/** Applies an EditAmountSheet save; value is cents, or basis points for percent_from_month. */
export async function saveItemEdit(item: MonthItem, scope: EditScope, value: number, name: string): Promise<void> {
  const itemId = item.recurringItemId
  // Renaming touches the item (all months), never the amount history.
  if (scope !== 'end_from_month' && name !== item.name) await renameItem(item, name)
  if (itemId === null) {
    if (item.entryId === null) throw new Error('One-off without entry')
    if (value !== item.amountCents) await updateOneOffAmount(item.entryId, value)
    return
  }
  switch (scope) {
    case 'month':
      // An unchanged amount must not pin this month with an override.
      if (value !== item.amountCents) await overrideAmount(itemId, item.month, value)
      return
    case 'from_month':
      await changeAmountFrom(itemId, item.month, value)
      // A single-month override would hide the new amount in this month.
      if (item.amountSource === 'entry') await clearOverride(itemId, item.month)
      return
    case 'percent_from_month':
      // An unchanged percent must not add a change row (e.g. a rename only).
      if (value !== item.percent) await changePercentFrom(itemId, item.month, value)
      return
    case 'skip_month':
      await skipMonth(itemId, item.month)
      return
    case 'unskip_month':
      await clearOverride(itemId, item.month)
      return
    case 'end_from_month':
      await endRecurringItem(itemId, item.month)
  }
}

/** Creates the item ItemFormSheet describes: recurring (fixed or percent) or a one-off. */
export function createPlanItem(householdId: string, kind: ItemKind, values: ItemFormValues): Promise<unknown> {
  const budgetGroupId = values.budgetGroupId
  const debtId = values.debtId
  const dueDay = values.dueDay
  if (!values.recurring) {
    return createOneOff(householdId, {
      month: values.startMonth,
      kind,
      name: values.name,
      amountCents: values.amount,
      ...(budgetGroupId && { budgetGroupId }),
      ...(debtId && { debtId }),
      ...(dueDay && { dueDay }),
    })
  }
  return createRecurringItem(householdId, {
    kind,
    name: values.name,
    defaultAmountCents: values.amount,
    startMonth: values.startMonth,
    endMonth: values.endMonth,
    ...(kind === 'business_cost' && { isOwnerSalary: values.isOwnerSalary }),
    ...(kind === 'personal_income' && values.isSalary && { isSalary: true }),
    ...(values.amountType === 'percent' && { amountType: 'percent', percent: values.percent, base: values.base }),
    ...(budgetGroupId && { budgetGroupId }),
    ...(debtId && { debtId }),
    ...(dueDay && { dueDay }),
  })
}
