import type { Necessity } from '../domain/necessity.ts'

export const necessityLabels: Record<Necessity, string> = {
  essential: 'Essencial',
  superfluous: 'Supérfluo',
  unclassified: 'Sem classificação',
}
