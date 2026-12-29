// Every word the app says has its Italian.
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { it } from './it'

export function words(): string[] {
  const all = new Set<string>()
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || /\.test\.|it\.ts$/.test(file)) continue
    const code = readFileSync('src/' + file, 'utf8')
    // In t(…) and many(…), also as one of two; and the names in the tables of parts, features and tools.
    for (const m of code.matchAll(/\b(?:t|many)\(/g)) {
      let depth = 1
      let end = m.index + m[0].length
      const from = end
      let quote = ''
      for (; depth && end < code.length; end++) {
        const c = code[end]
        if (quote) {
          if (c === '\\') end++
          else if (c === quote) quote = ''
        } else if (c === "'" || c === '`') quote = c
        else if ('({['.includes(c)) depth++
        else if (')}]'.includes(c)) depth--
        else if (c === ',' && depth === 1) break
      }
      const said = code.slice(from, end)
      for (const s of said.matchAll(/'((?:[^'\\]|\\.)+)'/g))
        if (!/[=!]== $/.test(said.slice(0, s.index))) all.add(s[1].replaceAll("\\'", "'"))
    }
    for (const m of code.matchAll(/'(\{n\}[^'|]*\|[^']*)'/g)) all.add(m[1])
    for (const m of code.matchAll(/\bname: '([^']+)'/g)) all.add(m[1])
  }
  const tables = {
    'src/Rules.tsx': 'WHEN FROM ANSWERS EXCEPT STAYS',
    'src/Trace.tsx': 'VERB',
    'src/parts.tsx': 'STAGE_SAYS',
    'src/pages/ChangePage.tsx': 'AMISS',
    'src/pages/Inbox.tsx': 'TOOL',
    'src/pages/Findings.tsx': 'SEVERITIES',
  }
  for (const [file, names] of Object.entries(tables)) {
    const code = readFileSync(file, 'utf8')
    for (const table of names.split(' ')) {
      const at = code.indexOf('const ' + table)
      for (const m of code.slice(at, code.indexOf('}\n', at)).matchAll(/: '([^']+)'/g)) all.add(m[1])
    }
  }
  for (const m of readFileSync('src/Palette.tsx', 'utf8').matchAll(/\['([A-Z]\w+)', '/g)) all.add(m[1])
  return [...all].filter((w) => /[a-z]{2}/i.test(w)).sort()
}

test('Italian has every word, and none too many', () => {
  const need = words()
  expect(need.filter((w) => !(w in it))).toEqual([])
  for (const [en, other] of Object.entries(it)) {
    expect(other.split('|').length, en).toBe(en.split('|').length)
    const holes = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort()
    expect(holes(other), en).toEqual(holes(en))
  }
})
