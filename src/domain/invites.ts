// Invite codes and access requests (ADR-048, ADR-049): pure rules shared by the admin screen.

export type CodeState = 'unused' | 'used' | 'revoked'

/** A used code stays "used" even if revoked later; only an unused one can be revoked. */
export function codeState(code: { usedAt: string | null; revokedAt: string | null }): CodeState {
  if (code.usedAt) return 'used'
  if (code.revokedAt) return 'revoked'
  return 'unused'
}

/** The address people open to create an account. */
export const SIGN_UP_URL = 'https://pjepf.com.br/cadastro'

/** Same check as the database (one @, a dot after it, no spaces), on the trimmed, lower-case email. */
export function isValidEmail(email: string): boolean {
  const clean = email.trim().toLowerCase()
  return clean.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)
}

/** Longest message an access request may carry. */
export const MAX_REQUEST_MESSAGE = 500

/** Shortest general code the admin may set (after dropping spaces). */
export const MIN_MASTER_CODE_LENGTH = 8

/** Ready-to-send pt-BR message for an approved request or a new invite. */
export function inviteMessage({ name, email, code }: { name?: string | null; email: string; code: string }): string {
  const greeting = name?.trim() ? `Olá, ${name.trim()}.` : 'Olá.'
  return [
    `${greeting} Seu acesso ao PJ&PF foi liberado.`,
    `Crie sua conta em ${SIGN_UP_URL} com o e-mail ${email} e o código de convite ${code}.`,
    'O código vale uma vez e só para este e-mail.',
  ].join(' ')
}
