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

const { getCurrentHousehold, updateEnvelope } = await import('./household.ts')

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
      data: { id: 'h1', name: 'Casa Teste', envelope_cents: 600000 },
      error: null,
    })
    expect(await getCurrentHousehold()).toEqual({ id: 'h1', name: 'Casa Teste', envelopeCents: 600000 })
    expect(from).toHaveBeenCalledWith('households')
    expect(query.select).toHaveBeenCalledWith('id, name, envelope_cents')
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

describe('updateEnvelope', () => {
  it('updates only the envelope of the household', async () => {
    query.single.mockResolvedValue({ data: { id: 'h1', name: 'Casa Teste', envelope_cents: 450000 }, error: null })
    expect(await updateEnvelope('h1', 450000)).toEqual({ id: 'h1', name: 'Casa Teste', envelopeCents: 450000 })
    expect(query.update).toHaveBeenCalledWith({ envelope_cents: 450000 })
    expect(query.eq).toHaveBeenCalledWith('id', 'h1')
  })

  it('rejects invalid amounts without calling the database', async () => {
    await expect(updateEnvelope('h1', -1)).rejects.toThrow('Invalid amount')
    await expect(updateEnvelope('h1', 1.5)).rejects.toThrow('Invalid amount')
    expect(from).not.toHaveBeenCalled()
  })

  it('throws on error', async () => {
    query.single.mockResolvedValue({ data: null, error: { message: 'boom' } })
    await expect(updateEnvelope('h1', 1)).rejects.toThrow('Failed to update household: boom')
  })
})
