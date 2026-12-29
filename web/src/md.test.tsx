import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { diff } from './diff'
import { Markdown } from './md'

const html = (text: string) => render(<Markdown>{text}</Markdown>).container.innerHTML

test('specs are read as written', () => {
  const got = html(
    'It SHALL **work** with `code`.\nSame line.\n\n#### Scenario: One\n- **WHEN** a\n  goes on\n- [x] 1.1 Done\n  1. deep\n\n| a | b |\n|---|---|\n| 1 | x\\|y |\n\n```\n<b> **raw**\n```',
  )
  expect(got).toContain('<strong>work</strong> with <code>code</code>. Same line.')
  expect(got).toContain('<h4>Scenario: One</h4>')
  expect(got).toContain('<strong>WHEN</strong> a goes on')
  expect(got).toContain('<li>deep</li>')
  expect(got).toContain('<td>x|y</td>')
  expect(got).toContain('&lt;b&gt; **raw**')
})

test('nothing in it runs, and links lead only out', () => {
  const got = html(
    '<script>x</script> [a](javascript:alert(1)) [b](../README.md) ![pic](https://x.y/z.png) https://x.y/z.',
  )
  expect(got).not.toMatch(/<script|<img|javascript:/)
  expect(got.match(/href="[^"]+"/g)).toEqual(['href="https://x.y/z.png"', 'href="https://x.y/z"'])
})

test('a difference keeps what is the same', () => {
  expect(diff(['a', 'b', 'c'], ['a', 'x', 'c']).map((l) => l.op + l.text)).toEqual([' a', '-b', '+x', ' c'])
})
