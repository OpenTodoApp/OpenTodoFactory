import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Project, type Status } from './api'
import { HereContext } from './parts'
import { Question } from './Question'

const url = 'https://github.com/a/b/actions/runs/7'
const step: Decision = {
  ref: 'FAC-5',
  question: 'Approve the upload of 1.33.0',
  context: 'Everything else is out.',
  options: [
    { label: 'Done', effect: '' },
    { label: 'Not now', effect: 'The iPhone gets the next version.' },
  ],
  recommended: 0,
  reason: '',
  refs: [],
  accepts: [],
  state: 'open',
  answer: '',
  picked: -1,
  decidedBy: '',
  place: '',
  decided: 0,
  by: 'Claude (Ada)',
  byKind: 'agent',
  created: 1,
  takes: '',
  kind: '',
  chosen: '',
  ruled: false,
  undone: 0,
  step: { pages: [{ label: 'Approve on GitHub', url }], watched: true, seen: false },
}
const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${to} ${init?.body ?? ''}`.trim())
    if (init?.method === 'PUT') return new Response(null, { status: 204 })
    return new Response('null', { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const show = (d: Decision, edit = true) => {
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit }}>
      <Question of={d} />
    </HereContext>,
  )
  return within(screen.getByRole('region', { name: 'What to do now' }))
}

test('a release waits: why, what happens without it, and the page is the first thing to press', () => {
  const bar = show(step)
  expect(screen.getByText('Everything else is out.')).toBeTruthy()
  expect(screen.getByText('The iPhone gets the next version.')).toBeTruthy()
  const to = bar.getByRole('link', { name: 'Approve on GitHub' })
  expect(to.getAttribute('href')).toBe(url)
  expect(to.className).toContain('primary')
  expect(bar.getByRole('button', { name: 'Done' }).className).not.toContain('primary')
  fireEvent.click(to)
  expect(bar.getByRole('button', { name: 'Done' }).className).toContain('primary')
})

test('done and not now are answers', async () => {
  const bar = show(step)
  fireEvent.click(bar.getByRole('button', { name: 'Not now' }))
  await vi.waitFor(() => expect(calls).toContain('PUT /api/v1/projects/factory/decisions/FAC-5 {"option":1,"text":""}'))
  cleanup()
  fireEvent.click(show(step).getByRole('button', { name: 'Done' }))
  await vi.waitFor(() => expect(calls).toContain('PUT /api/v1/projects/factory/decisions/FAC-5 {"option":0,"text":""}'))
})

test('once it is over, it says how and by whom, and asks nothing', () => {
  const over = { ...step, state: 'decided' as const, decidedBy: 'ada', decided: 2 }
  show({ ...over, answer: 'Rejected', step: { ...step.step!, seen: true } })
  expect(screen.getAllByText('Rejected on GitHub').length).toBeGreaterThan(0)
  expect(screen.getByText('as GitHub says', { exact: false })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Done|Not now/ })).toBeNull()
})

test('who may only read sees the page and cannot answer', () => {
  const bar = show(step, false)
  expect(bar.getByRole('link', { name: 'Approve on GitHub' })).toBeTruthy()
  expect(bar.queryByRole('button', { name: /Done|Not now/ })).toBeNull()
})
