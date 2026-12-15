import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Transaction } from '../data/transactions.ts'
import type { Member } from '../domain/members.ts'
import { AuthorsContext } from './authors.ts'
import { TransactionList } from './TransactionList.tsx'

// Fake values only.
const transaction = (createdBy?: string): Transaction => ({
  id: 't1',
  householdId: 'h1',
  accountId: 'a1',
  date: '2026-12-05',
  competenceMonth: '2026-12-01',
  amountCents: -1_000,
  type: 'expense',
  categoryId: 'c1',
  description: 'Padaria',
  transferGroup: null,
  monthEntryId: null,
  invoiceMonth: null,
  installmentNumber: null,
  installmentCount: null,
  purchaseGroup: null,
  debtId: null,
  createdAt: '2026-12-05T10:00:00Z',
  ...(createdBy && { createdBy }),
})
const member = (userId: string, name: string): Member => ({ userId, name, email: 'a***@example.com', joinedAt: '2026-12-01', isMe: false })
const ana = member('u1', 'Ana')
const bia = member('u2', 'Bia')

function renderList(members: Member[] | null, createdBy?: string) {
  render(
    <AuthorsContext.Provider value={members && { members, reload: () => {} }}>
      <TransactionList transactions={[transaction(createdBy)]} accountType="checking" label="Extrato" />
    </AuthorsContext.Provider>,
  )
}

describe('"por <nome>" in a statement (ADR-057)', () => {
  it('names who entered it when the household has more than one member', () => {
    renderList([ana, bia], 'u2')
    expect(screen.getByText(/por Bia/)).toBeInTheDocument()
  })

  it.each([
    ['a single member', [ana], 'u1'],
    ['an unknown author', [ana, bia], undefined],
    ['someone who left', [ana, bia], 'u9'],
    ['members not loaded yet', null, 'u1'],
  ])('says nothing with %s', (_, members, createdBy) => {
    renderList(members, createdBy)
    expect(screen.getByText('Padaria')).toBeInTheDocument()
    expect(screen.queryByText(/por /)).not.toBeInTheDocument()
  })
})
