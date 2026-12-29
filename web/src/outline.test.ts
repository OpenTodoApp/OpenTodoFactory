import { expect, test } from 'vitest'
import { checklist, outline, pieces } from './outline'

test('a text is taken apart by its headings, not those in code', () => {
  const o = outline(
    '# Design\n\n## Context\n\nA\n\n```\n# no heading\n```\n\n## Decisions\n\n### D1. `x`\n\nWhy\n\n### D2\n',
  )
  expect(o.parts.map((p) => [p.title, p.parts.map((x) => x.title)])).toEqual([
    ['Context', []],
    ['Decisions', ['D1. x', 'D2']],
  ])
  expect(o.parts[0].body).toContain('# no heading')
})

test('a task is what to do, then how it is checked', () => {
  const [g] = checklist('## 1. Do\n\n- [x] 1.1 @person Try it. With care. Expect: it rings.\n  1. Step\n- [ ] Plain')
  expect(g.title).toBe('1. Do')
  expect(g.tasks[0]).toMatchObject({ number: '1.1', done: true, owner: 'person', check: 'it rings.' })
  expect(g.tasks[0].text + ' ' + g.tasks[0].more).toMatch(/^Try it\. With care\.\s*$/)
  expect(g.tasks[0].under).toContain('1. Step')
  expect(g.tasks[1]).toMatchObject({ number: '', text: 'Plain', done: false })
})

test('a long paragraph loses nothing in pieces', () => {
  const text = Array.from({ length: 12 }, (_, n) => `Sentence ${n} says something of some length (see 1. That).`).join(
    ' ',
  )
  const all = pieces(text)
  expect(all.length).toBeGreaterThan(1)
  expect(all.join(' ')).toBe(text)
})
