import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Project, type Queue, type Queued, type Status } from './api'
import { InLine } from './Hand'
import { HereContext } from './parts'

const item = (n: number, q: Partial<Queued> = {}): Queued => ({
  ref: `FAC-${n}`,
  title: 'A',
  input: false,
  stage: 'next',
  why: 'build',
  since: 1,
  waits: [],
  ...q,
})
let queue: Queue
beforeEach(() => {
  queue = { items: [1, 2, 3, 4].map((n) => item(n)), checked: Date.now() / 1000 - 300, checkedBy: 'Claude' }
  vi.stubGlobal(
    'fetch',
    async () => new Response(JSON.stringify(queue), { headers: { 'Content-Type': 'application/json' } }),
  )
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const show = (q: Queued, at: number, children?: React.ReactNode) =>
  render(
    <HereContext
      value={{ status: { me: { name: 'Ada' } } as Status, project: { slug: 'factory' } as Project, edit: true }}
    >
      <InLine item={{ ...q, place: at }} talk={[]}>
        {children}
      </InLine>
    </HereContext>,
  )

test('what is accepted shows its number among the others, and when an agent last looked', async () => {
  show(queue.items[2], 3)
  await screen.findByText('3')
  const line = screen.getByRole('link', { name: 'See the whole line' })
  expect(line.querySelectorAll('span')).toHaveLength(4)
  expect(line.dataset.tip).toMatch(/^Claude looked .*5/)
  expect(screen.getByText('number 3 in line')).toBeTruthy()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Do it sooner', 'Not now'])
})

test('a long line shows the places around this one', async () => {
  queue.items = Array.from({ length: 20 }, (_, n) => item(n + 1))
  show(queue.items[9], 10)
  await screen.findByText('10')
  expect(screen.getByRole('link', { name: 'See the whole line' }).textContent).toBe('…10…')
})

test('it names what has to be out first', () => {
  show(item(3, { waits: ['FAC-9'] }), 3)
  expect(screen.getByText('Waits for FAC-9')).toBeTruthy()
  expect(screen.queryByText('Do it sooner')).toBeNull()
})

test('something for the person besides stays', () => {
  show(item(1, { why: 'finish' }), 1, <button>It works</button>)
  expect(screen.getByRole('button', { name: 'It works' })).toBeTruthy()
  expect(screen.getByText(/to be finished/)).toBeTruthy()
})
