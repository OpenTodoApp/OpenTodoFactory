import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Project, type Status } from './api'
import { Frame } from './Bar'
import HomePage from './pages/Home'
import { HereContext } from './parts'

let decisions: object[]
const sent: string[] = []
beforeEach(() => {
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') sent.push(`${init.method} ${url} ${init.body}`)
    const [path] = url.split('?')
    const data = path.endsWith('/decisions')
      ? decisions
      : path.endsWith('/queue')
        ? { items: [], checked: 0, checkedBy: '' }
        : path.endsWith('/flow')
          ? { came: 0, out: 0 }
          : path.endsWith('/factory')
            ? { counts: { features: 1 } }
            : url.endsWith('/changes')
              ? [
                  { ref: 'FAC-3', title: 'Left', stage: 'building', left: true, links: [], waits: [], updated: 1 },
                  {
                    ref: 'FAC-4',
                    title: 'On it',
                    stage: 'building',
                    links: [],
                    waits: [],
                    updated: 1,
                    work: { who: 'Claude', note: '', started: 1, beat: 1, quiet: false },
                  },
                ]
              : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
async function show(more: Partial<Project> = {}) {
  render(
    <HereContext
      value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC', ...more } as Project, edit: true }}
    >
      <Frame>
        <HomePage />
      </Frame>
    </HereContext>,
  )
  return screen.findByRole('region', { name: 'What to do now' })
}
const asked = (ref: string, about: string, created: number) => ({
  ref,
  question: ref,
  state: 'open',
  refs: [about],
  accepts: [],
  options: [],
  recommended: 0,
  by: 'Claude',
  byKind: 'agent',
  created,
})

test('Something waits: the page says how much, and the bar opens what holds others up most', async () => {
  decisions = [asked('FAC-8', 'FAC-1', 1), asked('FAC-9', 'FAC-3', 2)]
  const bar = await show()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2 things wait for you')
  expect(bar.textContent).toContain('First: FAC-9')
  expect([...bar.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Open the first', '/factory/decisions/FAC-9'],
  ])
})

test('A choice between drawings waits first: Home shows them, and one press leads to the choice', async () => {
  const drawn = ['A form', 'A sentence', 'Steps'].map((label, n) => ({ label, detail: '', image: `${n + 7}` }))
  decisions = [{ ...asked('FAC-8', 'FAC-1', 1), options: drawn }]
  await show()
  const waits = screen.getByRole('region', { name: 'Waits for you' })
  expect([...waits.querySelectorAll('figure')].map((f) => f.textContent)).toEqual(['A form', 'A sentence', 'Steps'])
  expect(waits.querySelectorAll('img')).toHaveLength(3)
  expect(within(waits).getByRole('link').getAttribute('href')).toBe('/factory/decisions/FAC-8')
})

test('Nothing waits: the bar says so, and has no button to press', async () => {
  decisions = []
  const bar = await show()
  expect(bar.textContent).toContain('Nothing waits for you')
  expect(within(bar).queryByRole('link')).toBeNull()
})

test('What nobody is on is named after what somebody is on, and counted as being built', async () => {
  decisions = []
  await show()
  const names = (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent)
  expect(names).toEqual(['At work now', 'Unfinished'])
  expect(screen.getByRole('link', { name: 'Left' }).getAttribute('href')).toBe('/factory/changes/FAC-3')
  expect((await screen.findByText('Being built')).parentElement!.textContent).toBe('2Being built')
})

test('The main branch is closed: one line says why and who said so, and opens it', async () => {
  decisions = []
  await show({ closed: 'Version 1.33 goes out.', closedBy: 'Claude, thread One', closedAt: 1 })
  const line = screen.getByText('The main branch is closed').closest('div')!
  expect(line.textContent).toContain('Version 1.33 goes out.')
  expect(line.textContent).toContain('Claude, thread One said so')
  fireEvent.click(screen.getByRole('button', { name: 'It is open again' }))
  await waitFor(() => expect(sent).toEqual(['PUT /api/v1/projects/factory/branch {"closed":false,"why":""}']))
})
