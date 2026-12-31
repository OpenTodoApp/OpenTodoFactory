import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Change, Decision, Project, Run, Status } from './api'
import { forget } from './api'
import AgentsPage from './pages/Agents'
import { HereContext } from './parts'
import { clock, spanOf, Timeline, tracks } from './Timeline'

afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const now = Date.now() / 1000
const min = (n: number) => now - n * 60
const run = (r: Partial<Run>): Run => ({
  ref: 'FAC-1',
  title: 'Dark mode',
  who: 'Claude, thread Colours',
  started: min(10),
  beat: min(1),
  ended: 0,
  ...r,
})
const change = (c: Partial<Change>) =>
  ({
    ref: 'FAC-1',
    title: 'Dark mode',
    stage: 'building',
    left: false,
    done: 3,
    tasks: 6,
    features: [],
    ...c,
  }) as Change
const show = (runs: Run[], open: Change[] = [change({})]) =>
  render(<Timeline runs={runs} open={open} base="/factory" />)

test('who is at work has a bar up to now, its steps and a running clock', () => {
  const { container } = show([run({})])
  const bar = screen.getByRole('link', { name: 'FAC-1 Dark mode, 3 of 6 tasks' })
  expect(bar.style.right).toBe('0px')
  expect(parseFloat(bar.style.width.slice(4))).toBeCloseTo(100 / 6, 0)
  expect(container.querySelectorAll('[data-full=true]')).toHaveLength(3)
  expect(screen.getByRole('timer').textContent).toMatch(/^10:0\d$/)
  expect(screen.getByText('Colours')).toBeTruthy()
})

test('what was finished is a bar from its begin to its end', () => {
  show([run({}), run({ ref: 'FAC-2', title: 'Search', started: min(45), ended: min(30) })])
  const bar = screen.getByRole('link', { name: 'FAC-2 Search' })
  expect(parseFloat(bar.style.left)).toBeCloseTo(25, 0)
  expect(parseFloat(bar.style.width.slice(4))).toBeCloseTo(25, 0)
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
})

test('who says nothing any more has a dashed bar since the last report, and no clock', () => {
  const { container } = show([run({ started: min(100), beat: min(50) })])
  expect(parseFloat(container.querySelector<HTMLElement>('[data-quiet]')!.style.width)).toBeCloseTo(50, 0)
  expect(screen.queryByRole('timer')).toBeNull()
  expect(screen.getByText(/^last sign 50/)).toBeTruthy()
})

test('two changes at once lie in two lanes, one after the other in one', () => {
  const all = [run({ started: min(50), ended: min(40) }), run({ ref: 'FAC-2' }), run({ ref: 'FAC-3', started: min(5) })]
  expect(tracks(all)[0].lanes.map((l) => l.map((r) => r.ref))).toEqual([['FAC-1', 'FAC-2'], ['FAC-3']])
})

test('the line is as long as what is under way needs, and the clock counts hours', () => {
  expect(spanOf([run({}), run({ started: min(600), ended: min(500) })], now).span).toBe(3600)
  expect(spanOf([run({ started: min(90) })], now).span).toBe(7200)
  expect(spanOf([run({ started: min(300), ended: min(290) })], now).span).toBe(8 * 3600)
  expect(spanOf([run({}), run({ started: min(900), beat: min(800) })], now).span).toBe(3600)
  expect([clock(65), clock(3725)]).toEqual(['01:05', '1:02:05'])
})

test('a question about what is under way stands above the tracks and opens', async () => {
  const work = { who: 'Claude', note: '', started: min(10), beat: min(1), quiet: false }
  const question = { ref: 'FAC-9', question: 'Which blue?', refs: ['FAC-1'], options: [] } as unknown as Decision
  const answers: Record<string, unknown> = {
    changes: [change({ work })],
    runs: [run({})],
    ready: { ready: [], blocked: [] },
    decisions: [question],
    flow: { came: 0, newest: '', out: 0, shipped: '' },
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const name = Object.keys(answers).find((k) => new RegExp(`/${k}(\\?|$)`).test(url))
    return new Response(JSON.stringify(name ? answers[name] : []), { headers: { 'Content-Type': 'application/json' } })
  })
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }}>
      <AgentsPage />
    </HereContext>,
  )
  const link = await screen.findByRole('link', { name: /Which blue\?/ })
  expect(link.getAttribute('href')).toContain('FAC-9')
  expect(within(link).getByText('Waits for your answer:')).toBeTruthy()
})
