import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Project, type Status } from './api'
import { Frame } from './Bar'
import { Confirm } from './Confirm'
import { HereContext } from './parts'

const heard = (n: number, more: Partial<Decision> = {}) =>
  ({
    ref: `FAC-${n}`,
    question: `Question ${n}`,
    answer: `Yes ${n}`,
    state: 'heard',
    options: [],
    picked: -1,
    refs: [],
    accepts: [`FAC-${n + 10}`],
    decidedBy: 'Ada',
    place: 'chat',
    decided: 1,
    ...more,
  }) as unknown as Decision
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') calls.push(`${init.method} ${url} ${init.body ?? ''}`)
    return new Response(JSON.stringify(url.endsWith('/queue') ? { items: [] } : []), {
      headers: { 'Content-Type': 'application/json' },
    })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const page = (all: Decision[]) => (
  <HereContext
    value={{
      status: { me: { name: 'Ada' } } as Status,
      project: { slug: 'factory', key: 'FAC' } as Project,
      edit: true,
    }}
  >
    <Frame>
      <Confirm all={all} />
    </Frame>
  </HereContext>
)

test('Three wait: each in sight, confirmed with one press; one that came in meanwhile is left out', async () => {
  const view = render(page([heard(1), heard(2), heard(3)]))
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Confirm 3' })).toBeTruthy()
  view.rerender(page([heard(1), heard(2), heard(3), heard(4)]))
  expect((screen.getByRole('checkbox', { name: 'Question 4' }) as HTMLInputElement).checked).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Confirm 3' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toContain('/decisions/confirm ')
  expect(JSON.parse(calls[0].split('confirm ')[1])).toEqual([1, 2, 3].map((n) => ({ ref: `FAC-${n}`, answer: `Yes ${n}` }))) // prettier-ignore
})

test('One is not right: it is left out, or refused by itself', async () => {
  render(page([heard(1), heard(2)]))
  await act(async () => {})
  fireEvent.click(screen.getByRole('checkbox', { name: 'Question 2' }))
  expect(screen.getByRole('button', { name: 'Confirm it' })).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button', { name: 'It was not chosen' })[1])
  await waitFor(() => expect(calls.join()).toContain('PUT /api/v1/projects/factory/decisions/FAC-2 {"withdraw":true'))
})
