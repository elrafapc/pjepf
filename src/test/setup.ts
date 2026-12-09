import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})

// jsdom has no layout, so it only logs "not implemented" for this one.
if (typeof window !== 'undefined') window.scrollTo = () => {}
