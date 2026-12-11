// /ajuda: the user guide (docs/GUIDE.md) rendered as it is, so there is one copy of the text.
// Public: it has no household data (ADR-046).

import { useEffect } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { Link, useLocation } from 'react-router-dom'
import remarkGfm from 'remark-gfm'
import guide from '../../docs/GUIDE.md?raw'
import { trailFor } from '../domain/breadcrumbs.ts'
import { Breadcrumb } from '../ui/Breadcrumb.tsx'
import { ChevronLeftIcon } from '../ui/icons.tsx'
import { guideHeadings } from './helpHeadings.ts'

const text = {
  back: 'Voltar ao app',
  contents: 'Sumário',
}

const headings = guideHeadings(guide)
const idByLine = new Map(headings.map((heading) => [heading.line, heading.id]))
const title = /^# +(.+)$/m.exec(guide)?.[1] ?? ''
// The page writes the title itself, above the table of contents.
// An empty line stays in its place, so heading line numbers still match.
const body = guide.replace(/^# +.+$/m, '')

const components: Components = {
  h2: ({ node, children }) => <h2 id={idByLine.get(node?.position?.start.line ?? 0)}>{children}</h2>,
  h3: ({ node, children }) => <h3 id={idByLine.get(node?.position?.start.line ?? 0)}>{children}</h3>,
  // A wide table scrolls inside its box, never the page.
  table: ({ children }) => (
    <div className="help__table">
      <table>{children}</table>
    </div>
  ),
}

export default function Help() {
  const { hash } = useLocation()

  // The browser looks for the anchor before the app has drawn the page, so scroll here.
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.()
  }, [hash])

  return (
    <main className="help">
      <Breadcrumb crumbs={trailFor('/ajuda')} />
      <Link to="/" className="back-link">
        <ChevronLeftIcon size={20} />
        {text.back}
      </Link>
      <h1>{title}</h1>
      <nav aria-label={text.contents} className="card help__contents">
        <h2 className="t-heading">{text.contents}</h2>
        <ul>
          {headings.map((heading) => (
            <li key={heading.id} className={heading.level === 3 ? 'help__sub' : undefined}>
              <a href={`#${heading.id}`}>{heading.text}</a>
            </li>
          ))}
        </ul>
      </nav>
      <article className="help__body">
        <Markdown remarkPlugins={[remarkGfm]} components={components}>
          {body}
        </Markdown>
      </article>
    </main>
  )
}
