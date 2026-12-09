#!/usr/bin/env node
// Fails if Git tracks personal data: spreadsheets, CSV, OFX, .env files or anything under data/ or backups/.
// Only scripts/import/fixtures/ (fake data) and .env.example are allowed.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ALLOWED_PREFIXES = ['scripts/import/fixtures/']
const ALLOWED_FILES = new Set(['.env.example'])
const FORBIDDEN_EXTENSIONS = /\.(xlsx|xls|csv|ods|ofx)$/i

function basename(path) {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function isForbidden(path) {
  const name = basename(path)
  if (ALLOWED_FILES.has(name)) return false
  if (ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))) return false
  if (path.startsWith('data/')) return true
  if (path.startsWith('backups/')) return true
  if (path.startsWith('supabase/.temp/')) return true
  if (name.startsWith('.env')) return true
  return FORBIDDEN_EXTENSIONS.test(name)
}

export function findViolations(paths) {
  return paths.filter(isForbidden)
}

function trackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  return output.split('\0').filter(Boolean)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const violations = findViolations(trackedFiles())
  if (violations.length > 0) {
    console.error('check-private: personal-data files are tracked by Git:')
    for (const path of violations) console.error(`  - ${path}`)
    console.error('Remove them with `git rm --cached <file>` and keep them under data/.')
    process.exit(1)
  }
  console.log('check-private: OK, no personal-data files tracked.')
}
