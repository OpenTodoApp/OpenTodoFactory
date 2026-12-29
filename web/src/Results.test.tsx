import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Image, type Project, type Status } from './api'
import { Frame } from './Bar'
import ChangePage from './pages/ChangePage'
import ChangesPage from './pages/Changes'
import { HereContext } from './parts'

const shot = (id: number, kind: 'before' | 'after') => ({ id, kind, label: '', ref: 'FAC-3' }) as Image
const said = (ref: string, by: string, byKind: string, text: string, refs: string[] = []) => ({
  ref,
  by,
  byKind,
  text,
  refs,
  notes: [],
})
const out = (ref: string, title: string, shipped: number, more = {}) => ({
  ref,
  title,
  shipped,
  summary: '',
  gist: '',
  stage: 'shipped',
  by: 'Claude',
  byKind: 'agent',
  priority: 'none',
  before: 0,
  after: 0,
  updated: 1,
  created: 1,
  tasks: 0,
  done: 0,
  taskList: '',
  why: '',
  design: '',
  trial: '',
  links: [],
  waits: [],
  talk: [],
  decisions: [],
  features: ['pictures'],
  requirements: [],
  quality: {},
  images: [],
  said: [],
  ...more,
})

let images: Image[]
let waits: object[]
let trials: object[]
let more: object
let inputs: object[]
const sent: string[] = []
beforeEach(() => {
  sent.length = 0
  images = [shot(7, 'before'), shot(8, 'after')]
  inputs = []
  waits = []
  trials = []
  more = {}
  Element.prototype.scrollBy = () => {} // jsdom has none
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') sent.push(`${init.method} ${url} ${init.body ?? ''}`)
    const one = { images, said: [said('FAC-1', 'Ada', 'human', 'I want them large.')], ...more }
    const data = url.endsWith('/changes/FAC-3')
      ? out('FAC-3', 'Pictures open large', 30, one)
      : url.includes('/changes?stage=shipped')
        ? [
            out('FAC-2', 'Oldest', 10, { after: 5 }),
            out('FAC-3', 'Pictures open large', 30, { before: 7, after: 8 }),
            out('FAC-4', 'In words', 20, { summary: 'Nothing to see.' }),
          ]
        : url.includes('/changes?stage=trial')
          ? trials
          : url.endsWith('/changes')
            ? waits
            : url.includes('/trace/')
              ? { inputs: [], changes: [] }
              : url.includes('/inputs')
                ? inputs
                : url.endsWith('/queue')
                  ? { items: [{ ref: 'FAC-9' }], checked: 0, checkedBy: '' }
                  : url.endsWith('/ready')
                    ? { ready: [], blocked: [] }
                    : url.endsWith('/factory')
                      ? { counts: { stages: { shipped: 3 } } }
                      : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})
async function show(page = <ChangePage name="FAC-3" />, edit = true) {
  render(
    <HereContext
      value={{
        status: { me: { name: 'Ada' } } as Status,
        project: { slug: 'factory', key: 'FAC' } as Project,
        edit,
      }}
    >
      <Frame>{page}</Frame>
    </HereContext>,
  )
  return screen.findByRole('region', { name: 'What to do now' })
}

test('Both pictures: the line follows the keys and the pointer, and shows more of the one and less of the other', async () => {
  await show()
  const line = screen.getByRole('slider', { name: 'How much of before is seen' }) as HTMLInputElement
  const before = screen.getByAltText('Before')
  expect(before.style.clipPath).toContain(' 50% ')
  fireEvent.change(line, { target: { value: '80' } })
  expect(before.style.clipPath).toContain(' 20% ')
  const box = line.parentElement!
  box.setPointerCapture = () => {} // it wants a real pointer
  box.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect
  fireEvent(box, new MouseEvent('pointerdown', { bubbles: true, clientX: 150, buttons: 1 }))
  expect(before.style.clipPath).toContain(' 75% ')
  fireEvent(box, new MouseEvent('pointermove', { bubbles: true, clientX: 900, buttons: 1 }))
  expect(before.style.clipPath).toContain(' 0% ')
})

test('The words of the person who began it stand beside the pictures', async () => {
  await show()
  expect(screen.getByText('You said').parentElement!.textContent).toContain('I want them large.')
})

test('Only one picture: it is shown without a line', async () => {
  images = [shot(8, 'after')]
  await show()
  expect(screen.getByAltText('After')).toBeTruthy()
  expect(screen.queryByRole('slider')).toBeNull()
})

test('Something is missing: it is an idea in line, linked to the change, which stays released', async () => {
  const bar = await show()
  fireEvent.click(within(bar).getByRole('button', { name: 'More' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Something is missing/, hidden: true }))
  fireEvent.change(screen.getByRole('textbox', { name: 'What is still missing?' }), { target: { value: 'Zoom too' } })
  inputs = [said('FAC-9', 'Ada', 'human', 'Zoom too', ['FAC-3'])]
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toContain('POST /api/v1/projects/factory/inputs')
  expect(JSON.parse(sent[0].slice(sent[0].indexOf('{')))).toEqual({
    kind: 'idea',
    feature: 'pictures',
    refs: ['FAC-3'],
    text: 'Zoom too',
    look: true,
  })
  const missing = await screen.findByRole('region', { name: 'Still missing' })
  expect(missing.textContent).toContain('Zoom too')
  expect(missing.textContent).toContain('first in line')
})

test('From one result to the one before it that can be looked at', async () => {
  history.replaceState(null, '', '/factory/changes/FAC-3?look')
  const bar = await show(undefined, false)
  const next = await within(bar).findByRole('link', { name: /^Next/ })
  expect(next.getAttribute('href')).toBe('/factory/changes/FAC-2?look')
  expect(screen.queryByRole('menuitem', { name: /Something is missing/, hidden: true })).toBeNull()
})

test('What came out is listed with its pictures, the newest first', async () => {
  history.replaceState(null, '', '/factory/pipeline?stage=shipped')
  await show(<ChangesPage />)
  const cards = (await screen.findByRole('link', { name: 'Pictures open large' })).closest('ul')!.children
  expect([...cards].map((c) => c.querySelector('a')!.textContent)).toEqual([
    'Pictures open large',
    'In words',
    'Oldest',
  ])
  expect([...cards].map((c) => c.querySelector('img')?.getAttribute('src') ?? '')).toEqual([
    '/api/v1/projects/factory/images/8',
    '',
    '/api/v1/projects/factory/images/5',
  ])
  expect(cards[1].textContent).toContain('Nothing to see.')
})

test('Nobody tried it: one press says that it works, and the way on is what waits for the person', async () => {
  waits = [out('FAC-8', 'A new idea', 0, { stage: 'proposed' })]
  const bar = await show()
  const next = await within(bar).findByRole('link', { name: /Next: A new idea/ })
  expect(next.getAttribute('href')).toBe('/factory/changes/FAC-8')
  more = { tried: { by: 'Ada', at: 1, works: true } }
  fireEvent.click(within(bar).getByRole('button', { name: 'It works' }))
  await within(bar).findByText('You tried it, and it works')
  expect(sent).toEqual(['POST /api/v1/projects/factory/changes/FAC-3/tried {"works":true}'])
  expect(within(bar).queryByRole('button', { name: 'It works' })).toBeNull()
  expect(within(bar).getByRole('link', { name: /Next: A new idea/ })).toBeTruthy()
})

test('Tried before: it says so, and asks for no words', async () => {
  more = { tried: { by: 'Grace', at: 1, works: true } }
  const bar = await show()
  const home = await within(bar).findByRole('link', { name: /To Home/ })
  expect(home.getAttribute('href')).toBe('/factory')
  expect(home.className).toContain('ui-btn--primary')
  expect(bar.textContent).toContain('Grace tried it, and it works')
  expect(bar.textContent).toContain('nothing else waits for you')
  expect(within(bar).queryByRole('button', { name: /works|missing|wrong/ })).toBeNull()
  expect(within(bar).queryByRole('textbox')).toBeNull()
})

test('Looking through what came out, Next leads to the one before, whatever waits', async () => {
  history.replaceState(null, '', '/factory/changes/FAC-3?look')
  waits = [out('FAC-8', 'A new idea', 0, { stage: 'proposed' })]
  const bar = await show()
  const next = await within(bar).findByRole('link', { name: /^Next/ })
  expect(next.getAttribute('href')).toBe('/factory/changes/FAC-2?look')
})

test('Tried, with a task of an agent still open: it waits for nobody, and the bar leads on, whatever the list says', async () => {
  more = { tried: { by: 'Ada', works: true, at: 1 }, tasks: 9, done: 8 }
  trials = [out('FAC-3', 'Pictures open large', 30, more)]
  await show()
  const home = await screen.findByRole('link', { name: /To Home/ })
  expect(home.getAttribute('href')).toBe('/factory')
  expect(screen.getByText('You tried it, and it works')).toBeTruthy()
})
