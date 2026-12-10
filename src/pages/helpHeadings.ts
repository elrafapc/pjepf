// Headings of the user guide, for the table of contents and anchors of /ajuda.

export type GuideHeading = {
  level: 2 | 3
  text: string
  id: string
  /** 1-based line in the markdown, to match the rendered heading. */
  line: number
}

/** "3.6 Cartões" → "cartoes": no section number, no accents, words joined by "-". */
export function slugify(text: string): string {
  return text
    .replace(/^\d+(\.\d+)*\.?\s+/, '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** The "##" and "###" headings in order; a repeated title gets "-2", "-3"... */
export function guideHeadings(markdown: string): GuideHeading[] {
  const seen = new Map<string, number>()
  let inCode = false
  return markdown.split('\n').flatMap((raw, index) => {
    if (raw.startsWith('```')) inCode = !inCode
    const match = inCode ? null : /^(##|###) +(.+)$/.exec(raw.trim())
    if (!match) return []
    const text = match[2]!.replace(/[*`]/g, '')
    const slug = slugify(text)
    const count = (seen.get(slug) ?? 0) + 1
    seen.set(slug, count)
    return [{ level: match[1] === '##' ? 2 : 3, text, id: count > 1 ? `${slug}-${count}` : slug, line: index + 1 }]
  })
}
