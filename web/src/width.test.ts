import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// Before the first project there is no menu and no page: a box in the middle.
const APART = ['FirstProject.tsx']

test('no page has a width or an edge of its own: Page gives both', () => {
  const own = readdirSync('src/pages')
    .filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && !APART.includes(f))
    .filter((f) => /\bmx-auto\b[^"'`]*\bmax-w-(?!xl\b)/.test(readFileSync('src/pages/' + f, 'utf8')))
  expect(own).toEqual([])
})
