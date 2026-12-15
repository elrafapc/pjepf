import { createContext, useContext } from 'react'
import { authorLabel, type Member } from '../domain/members.ts'

export type Authors = {
  members: readonly Member[]
  /** Reads the members again, after one was renamed or removed. */
  reload: () => void
}

/** The household's members, for "por <nome>". Null outside the provider and until they load. */
export const AuthorsContext = createContext<Authors | null>(null)

/** "por Ana" for a row's author, or null when it should not be shown (authorLabel). */
export function useAuthorLabel(): (createdBy: string | null | undefined) => string | null {
  const authors = useContext(AuthorsContext)
  return (createdBy) => authorLabel(authors?.members ?? [], createdBy)
}
