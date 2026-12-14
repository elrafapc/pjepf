// Feedback channel (T16h, ADR-055). Pure.

export type FeedbackType = 'suggestion' | 'bug'
export type FeedbackStatus = 'new' | 'in_review' | 'resolved'

/** The same limit as the database's. */
export const MAX_FEEDBACK_MESSAGE = 2000
/** Messages per user per day (São Paulo); enforced by the database. */
export const MAX_FEEDBACK_PER_DAY = 10

export type FeedbackFilter = { type: FeedbackType | 'all'; status: FeedbackStatus | 'all' }

export function filterFeedback<T extends { type: FeedbackType; status: FeedbackStatus }>(items: readonly T[], filter: FeedbackFilter): T[] {
  return items.filter(
    (item) => (filter.type === 'all' || item.type === filter.type) && (filter.status === 'all' || item.status === filter.status),
  )
}

/** A commit sha cut to the 7 characters Git shows; any other version as it is. */
export function shortVersion(version: string): string {
  return /^[0-9a-f]{40}$/.test(version) ? version.slice(0, 7) : version
}
