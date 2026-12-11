import { describe, expect, it } from 'vitest'
import { codeState, inviteMessage, isValidEmail } from './invites.ts'

describe('codeState', () => {
  it('is unused, used or revoked', () => {
    expect(codeState({ usedAt: null, revokedAt: null })).toBe('unused')
    expect(codeState({ usedAt: '2026-12-01T10:00:00Z', revokedAt: null })).toBe('used')
    expect(codeState({ usedAt: null, revokedAt: '2026-12-01T10:00:00Z' })).toBe('revoked')
  })

  it('keeps a used code as used', () => {
    expect(codeState({ usedAt: '2026-12-01T10:00:00Z', revokedAt: '2026-12-02T10:00:00Z' })).toBe('used')
  })
})

describe('isValidEmail', () => {
  it.each([
    ['ana@example.com', true],
    [' Ana@Example.com ', true],
    ['ana@example', false],
    ['ana example@x.com', false],
    ['', false],
    [`${'a'.repeat(250)}@x.com`, false],
  ])('%s → %s', (email, valid) => {
    expect(isValidEmail(email)).toBe(valid)
  })
})

describe('inviteMessage', () => {
  it('names the person, the link, the email and the code', () => {
    expect(inviteMessage({ name: ' Ana ', email: 'ana@example.com', code: 'ABCD2345EFGH' })).toBe(
      'Olá, Ana. Seu acesso ao PJ&PF foi liberado. Crie sua conta em https://pjepf.com.br/cadastro com o e-mail ' +
        'ana@example.com e o código de convite ABCD2345EFGH. O código vale uma vez e só para este e-mail.',
    )
  })

  it('greets without a name', () => {
    expect(inviteMessage({ email: 'ana@example.com', code: 'X' })).toMatch(/^Olá\. Seu acesso/)
  })
})
