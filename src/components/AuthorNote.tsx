import { useAuthorLabel } from './authors.ts'

/** "· por Ana" in a row's caption (ADR-057); nothing when the author should not be shown. */
export function AuthorNote({ createdBy }: { createdBy: string | null | undefined }) {
  const label = useAuthorLabel()(createdBy)
  return label ? <span className="tx-row__note">· {label}</span> : null
}
