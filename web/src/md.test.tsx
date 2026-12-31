import { fireEvent, render } from '@testing-library/react'
import type { Project, Status } from './api'
import { HereContext } from './parts'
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

test('a text shows its pictures, and leads to the entries it names', () => {
  const here = { status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }
  const { container, getAllByRole } = render(
    <HereContext value={here}>
      <Markdown>{'See FAC-3, not UTF-8\n![The window](image:12)\nafter\n\n![](image:13)'}</Markdown>
    </HereContext>,
  )
  expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/factory/FAC-3'])
  expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['See FAC-3, not UTF-8', 'after'])
  expect(container.querySelector('img')!.getAttribute('src')).toBe('/api/v1/projects/factory/images/12')
  fireEvent.click(getAllByRole('button')[0])
  expect(container.querySelector('dialog')!.textContent).toContain('1 of 2')
})
