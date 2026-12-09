import { describe, expect, it } from 'vitest'

const files = import.meta.glob(['/src/**/*.ts', '/src/**/*.tsx', '!/src/**/*.test.*'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// Money (and its text hook) is the only renderer of amounts; the rest are inputs being edited.
const ALLOWED = [
  '/src/ui/useMoneyText.ts',
  '/src/ui/format.ts',
  '/src/ui/AmountInput.tsx',
  '/src/components/QuickExpense.tsx', // the keypad display is the amount being typed
  '/src/components/BudgetValuesForm.tsx', // R$ field of the adjust sheet
  '/src/pages/BudgetDefaults.tsx', // R$ field of a default
]

describe('amounts', () => {
  it('are formatted only through Money, except inside inputs', () => {
    const offenders = Object.entries(files)
      .filter(([path, source]) => !ALLOWED.includes(path) && /\b(formatAmount|formatBRL)\(/.test(source))
      .map(([path]) => path)
      .filter((path) => !path.startsWith('/src/domain/'))
    expect(offenders).toEqual([])
  })
})
