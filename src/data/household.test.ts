import { beforeEach, describe, expect, it, vi } from 'vitest'

const query = {
  select: vi.fn(),
  order: vi.fn(),
  limit: vi.fn(),
  maybeSingle: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  single: vi.fn(),
}
const from = vi.fn()

vi.mock('./client.ts', () => ({ getClient: () => ({ from }) }))

const { getCurrentHousehold } = await import('./household.ts')

beforeEach(() => {
  vi.clearAllMocks()
  from.mockReturnValue(query)
  query.select.mockReturnValue(query)
  query.order.mockReturnValue(query)
  query.limit.mockReturnValue(query)
  query.update.mockReturnValue(query)
  query.eq.mockReturnValue(query)
})

describe('getCurrentHousehold', () => {
  it('maps the row to camelCase', async () => {
    query.maybeSingle.mockResolvedValue({
      data: { id: 'h1', name: 'Casa Teste' },
      error: null,
    })
    expect(await getCurrentHousehold()).toEqual({ id: 'h1', name: 'Casa Teste' })
    expect(from).toHaveBeenCalledWith('households')
    expect(query.select).toHaveBeenCalledWith('id, name')
  })

  it('returns null when the user has no household', async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null })
    expect(await getCurrentHousehold()).toBeNull()
  })

  it('throws on error', async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(getCurrentHousehold()).rejects.toThrow('boom')
  })
})
