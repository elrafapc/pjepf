import type { AccountColor } from '../domain/accountColor.ts'

/** pt-BR names of the account palette, so a color is never the only cue. */
export const COLOR_NAMES: Record<AccountColor, string> = {
  red: 'Vermelho',
  orange: 'Laranja',
  yellow: 'Amarelo',
  green: 'Verde',
  teal: 'Turquesa',
  blue: 'Azul',
  indigo: 'Índigo',
  purple: 'Roxo',
  pink: 'Rosa',
  gray: 'Cinza',
}
