import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Project, type Queue, type Queued, type Status } from './api'
import { useInLine } from './Hand'
import { HereContext } from './parts'

const item = (n: number, q: Partial<Queued> = {}): Queued => ({
  ref: `FAC-${n}`,
  title: 'A',
  input: false,
  stage: 'next',
  why: 'build',
  for: '',
  since: 1,
  waits: [],
  ...q,
})
let queue: Queue
beforeEach(() => {
  queue = { items: [1, 2, 3, 4].map((n) => item(n)), checked: Date.now() / 1000 - 300, checkedBy: 'Claude', next: 0 }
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
function Line({ q }: { q: Queued & { place: number } }) {
  const { state, acts } = useInLine(q, [])!
  return (
    <>
      {state}
      {acts}
    </>
  )
}
const show = (q: Queued, at: number) =>
  render(
    <HereContext
      value={{ status: { me: { name: 'Ada' } } as Status, project: { slug: 'factory' } as Project, edit: true }}
    >
      <Line q={{ ...q, place: at }} />
    </HereContext>,
  )

test('what is accepted shows its number among the others, and when an agent last looked', async () => {
  show(queue.items[2], 3)
  await screen.findByText('3')
  const line = screen.getByRole('link', { name: 'See the whole line' })
  expect(line.querySelectorAll('span')).toHaveLength(4)
  expect(line.dataset.tip).toMatch(/^Claude looked .*5/)
  expect(screen.getByText('number 3 in line')).toBeTruthy()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Not now', 'Do it sooner'])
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

test('it says for what it waits', () => {
  show(item(1, { why: 'finish' }), 1)
  expect(screen.getByText(/to be finished/)).toBeTruthy()
})
