import { readdirSync, readFileSync, statSync } from 'node:fs'
import { expect, test } from 'vitest'
import { html, join, read, split } from './rich'

const texts: string[] = []
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    if (f === 'node_modules' || f.startsWith('.')) continue
    const at = dir + '/' + f
    if (statSync(at).isDirectory()) walk(at)
    else if (f.endsWith('.md')) texts.push(readFileSync(at, 'utf8'))
  }
}
walk('..')
texts.push(
  '\n\n# A\ntext\n\n\n- [ ] 1.1 `a`: do\n  on\n  1. Step\n- [x] b\n\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```go\n# x\n\n- y\n```\n> said\n> more\n***\n<!-- a\n\nb -->\nend  \n',
  '* one\n+ two\n10) ten\n\r\n   \n#### Scenario: x\n- **WHEN** a\n- **THEN** b',
  '```\nnever closed',
)

test('a text cut into blocks gives the same text again', () => {
  expect(texts.length).toBeGreaterThan(4)
  for (const x of texts) expect(join(split(x))).toBe(x)
})

test('a block that is opened to edit and not altered stays letter by letter', () => {
  const at = document.createElement('div')
  const words = [
    'a **b `c` d** and *e* and _f_, 2 * 3 * 4, snake_case_name <b>x</b> & "q"',
    '[a (b)](https://x.y/z_(w) "t") ![i](p.png) ``a ` b`` https://a.b/c',
    '- **WHEN** the user\n  goes on',
  ]
  for (const x of [
    ...words,
    ...texts
      .flatMap(split)
      .filter((b) => !['code', 'raw', 'hr'].includes(b.kind))
      .map((b) => b.text),
  ]) {
    at.innerHTML = html(x)
    expect(read(at)).toBe(x)
  }
})

test('what is made bold, or typed, is Markdown', () => {
  const at = document.createElement('div')
  at.innerHTML = 'a <b>b </b>c&nbsp;<i>d</i> <code>x</code> <a href="https://a.b">l</a><br>'
  expect(read(at)).toBe('a **b** c *d* `x` [l](https://a.b)')
})

test('a picture on its own line is a block, and entries of the project are marked', () => {
  const x = 'See\n![a b](image:12)\nFAC-3, not XFAC-3 or `FAC-4`'
  expect(split(x).map((b) => b.kind)).toEqual(['p', 'img', 'p'])
  expect(join(split(x))).toBe(x)
  const at = document.createElement('div')
  at.innerHTML = html(split(x)[2].text, 'FAC')
  expect(at.querySelectorAll('[data-raw]')).toHaveLength(1)
  expect(read(at)).toBe('FAC-3, not XFAC-3 or `FAC-4`')
})
