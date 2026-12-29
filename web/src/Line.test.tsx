import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Change, type Flow, type FullChange, type Project, type Status, type Trace } from './api'
import { ChangeLine, HomeLine } from './Line'
import { HereContext } from './parts'

let flow: Flow
let trace: Trace
beforeEach(() => {
  flow = { came: 2, newest: 'Faster search', out: 1, shipped: 'Dark mode' }
  trace = { inputs: [], changes: [] }
  vi.stubGlobal(
    'fetch',
    async (url: string) =>
      new Response(JSON.stringify(url.includes('/flow') ? flow : trace), {
        headers: { 'Content-Type': 'application/json' },
      }),
  )
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const change = (c: Partial<Change>) =>
  ({
    ref: 'FAC-1',
    title: 'A',
    stage: 'building',
    left: false,
    done: 0,
    tasks: 0,
    updated: 1,
    created: 1,
    ...c,
  }) as Change
const show = (what: React.ReactNode) =>
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }}>
      {what}
    </HereContext>,
  )

test('Home counts what stands at each place, and apart what was left', async () => {
  show(
    <HomeLine
      open={[
        change({ ref: 'FAC-1', title: 'On it' }),
        change({ ref: 'FAC-2', title: 'Given up', left: true }),
        change({ ref: 'FAC-3', title: 'First in line', stage: 'next' }),
        change({ ref: 'FAC-4', title: 'Not yet', stage: 'backlog' }),
        change({ ref: 'FAC-5', title: 'Nobody said yes', stage: 'proposed' }),
      ]}
    />,
  )
  const places = await screen.findAllByRole('listitem')
  expect(places.map((p) => within(p).getAllByRole('link')[0].textContent)).toEqual([
    '2Came in todayFaster search',
    '1AcceptedFirst in line',
    '1Being builtOn it',
    '0In review',
    '1Released todayDark mode',
  ])
  expect(screen.getByText('1 left unfinished').getAttribute('href')).toBe('/factory/pipeline?stage=left')
  expect(screen.getByText('1 for later')).toBeTruthy()
})

test('a change says who asked, who said yes and how many tasks are done', async () => {
  const c = change({ stage: 'building', done: 3, tasks: 5, by: 'Claude (Ada)' }) as FullChange
  const event = { byKind: 'human', ref: 'FAC-1', title: '', note: '' }
  trace = {
    inputs: [{ by: '@jo', created: 5 }],
    changes: [
      {
        ...c,
        events: [
          { ...event, id: 1, at: 6, by: 'Ada', verb: 'accepted' },
          { ...event, id: 2, at: 7, by: 'Claude (Ada)', verb: 'started' },
        ],
      },
    ],
  } as unknown as Trace
  show(<ChangeLine c={c} />)
  await screen.findByText('@jo')
  const places = screen.getAllByRole('listitem')
  expect(places[0].textContent).toContain('Came in@jo')
  expect(places[1].textContent).toContain('AcceptedAda')
  expect(places[2].textContent).toBe('Being built3 of 5 tasks')
  expect(places[2].querySelector('[aria-current=step]')).toBeTruthy()
  expect(places[3].textContent).toBe('In review')
})
