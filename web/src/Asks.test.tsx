import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Note, type Project, type Status } from './api'
import { Frame } from './Bar'
import { Chat, useChat } from './Chat'
import { hour } from './i18n'
import HomePage from './pages/Home'
import { HereContext } from './parts'

const now = Math.floor(Date.now() / 1000)
let changes: object[]
let decisions: object[]
let queue: object
const sent: string[] = []
beforeEach(() => {
  changes = []
  decisions = []
  queue = { items: [], checked: now - 1500, checkedBy: 'Claude (Ada)', next: 0 }
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') sent.push(url)
    const [path] = url.split('?')
    const data = path.endsWith('/queue')
      ? queue
      : path.endsWith('/decisions')
        ? decisions
        : url.endsWith('/changes')
          ? changes
          : path.endsWith('/flow')
            ? { came: 0, out: 0 }
            : path.endsWith('/factory')
              ? { counts: { features: 1 } }
              : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const project = { slug: 'factory', key: 'FAC' } as Project
const inside = (page: ReactNode) =>
  render(
    <HereContext value={{ status: { me: { name: 'Ada' } } as Status, project, edit: true }}>
      <Frame>{page}</Frame>
    </HereContext>,
  )
function Entry({ talk = [] }: { talk?: Note[] }) {
  return <Chat chat={useChat({ of: 'FAC-3', talk, decisions: decisions as Decision[] })} />
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const waiting = {
  id: 1,
  by: 'Ada',
  byKind: 'human',
  at: now,
  text: 'And at night?',
  wish: '',
  waits: true,
  read: 0,
  readBy: '',
} as Note
const change = (more: object) => ({
  ref: 'FAC-3',
  title: 'Quieter',
  stage: 'next',
  links: [],
  waits: [],
  updated: 1,
  ...more,
})
const question = {
  ref: 'FAC-8',
  question: 'How loud?',
  state: 'open',
  refs: ['FAC-3'],
  accepts: [],
  options: [],
  recommended: 0,
  by: 'Claude',
  byKind: 'agent',
  created: 1,
}

test('nobody works: Factory says so at once, when one last looked and how much is in line, and asks no agent', async () => {
  queue = {
    ...queue,
    items: [
      { ref: 'FAC-3', waits: [] },
      { ref: 'FAC-4', waits: [] },
    ],
  }
  inside(<HomePage />)
  await screen.findByRole('heading', { name: 'What would you like to change?' })
  press('Are you working?')
  const said = (await screen.findByText('No agent is at work now.')).closest('li')!
  expect(said.textContent).toContain('Factory')
  expect(said.textContent).toContain('2 things are in line.')
  expect(said.textContent).toMatch(/Claude looked 25/)
  within(said).getByRole('button', { name: 'Copy what to tell Claude' })
  expect(sent).toEqual([])
})

test('somebody works: the entry says so, and Home names what on', async () => {
  const work = { who: 'Claude, thread One', note: '', started: now - 60, beat: now, quiet: false }
  changes = [change({ stage: 'building', work, tasks: 4, done: 1 })]
  inside(<Entry />)
  press('Are you working?')
  const said = (await screen.findByText('Yes, on this.')).closest('li')!
  expect(said.textContent).toContain('step 2 of 4')
  cleanup()
  inside(<HomePage />)
  await screen.findByRole('complementary')
  press('Are you working?')
  expect((await screen.findByText('Yes, on one thing.')).closest('li')!.textContent).toContain('Quieter')
})

test('what is needed here: the one thing that waits on the entry, or that nothing does', async () => {
  changes = [change({})]
  inside(<Entry />)
  press('What do you need from me?')
  await screen.findByText('Nothing here waits for you.')
  cleanup()
  forget()
  decisions = [question]
  inside(<Entry />)
  press('What do you need from me?')
  const said = (await screen.findByText('This:')).closest('li')!
  expect(within(said).getByRole('link', { name: 'How loud?' }).getAttribute('href')).toBe('/factory/decisions/FAC-8')
  expect(sent).toEqual([])
})

test('agents look every hour: a message that waits says about when they look next', async () => {
  queue = { ...queue, next: now + 2100 }
  inside(<Entry talk={[waiting]} />)
  await screen.findByText(`Agents usually look around ${hour(now + 2100)}`)
  screen.getByRole('button', { name: 'Copy what to tell Claude' })
})

test('no rhythm: it says when an agent last looked, and promises no time', async () => {
  inside(<Entry talk={[waiting]} />)
  await screen.findByText(/Claude looked 25/)
  expect(screen.queryByText(/usually look/)).toBeNull()
})
