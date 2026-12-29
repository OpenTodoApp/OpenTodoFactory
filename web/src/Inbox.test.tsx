import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Project, type Status } from './api'
import { Frame } from './Bar'
import InboxPage from './pages/Inbox'
import { HereContext } from './parts'

const idea = (ref: string, text: string) => ({
  ref,
  text,
  kind: 'idea',
  state: 'new',
  outcome: '',
  feature: '',
  tags: [],
  refs: [],
  links: [],
  changes: [],
  source: '',
  by: 'Ada',
  byKind: 'human',
  created: 1,
  held: false,
  notes: [{ id: 1, by: 'Claude', byKind: 'agent', at: 2, text: 'It takes two days.' }],
})
const go = { id: 0, by: 'Ada', byKind: 'human', at: 1, text: '', wish: 'go' }
let sent: string[]
let ideas: ReturnType<typeof idea>[]
beforeEach(() => {
  history.replaceState(null, '', '/factory/inbox/FAC-1')
  Element.prototype.scrollTo = () => {} // jsdom has neither
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  sent = []
  ideas = [idea('FAC-1', 'Print a list'), idea('FAC-2', 'Share a list')]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      Object.assign(ideas[0], JSON.parse(String(init.body)))
      return new Response(null, { status: 204 })
    }
    if (init?.method === 'POST') {
      sent.push(url + ' ' + init.body)
      return new Response(null, { status: 204 })
    }
    const data = url.includes('/inputs')
      ? ideas.filter((i) => !url.includes('state=new') || i.state === 'new')
      : url.includes('/queue')
        ? { items: [], checked: 0, checkedBy: '' }
        : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const show = () =>
  render(
    <HereContext
      value={{
        status: { me: { name: 'Ada' } } as Status,
        project: { slug: 'factory', key: 'FAC', role: 'admin' } as Project,
        edit: true,
      }}
    >
      <Frame>
        <InboxPage open="FAC-1" />
      </Frame>
    </HereContext>,
  )

test('An idea is dismissed: its page stays, says so, and offers the next one', async () => {
  show()
  await screen.findByText('Later, show me the next') // what waits is known
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  const all = screen.getAllByRole('button', { name: 'Dismiss', hidden: true })
  fireEvent.click(all.find((b) => b.closest('dialog'))!)
  await waitFor(() => expect(screen.getByRole('link', { name: /Next: Share a list/ })).toBeTruthy())
  expect(screen.getByText('Dismissed')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Open it again' })).toBeTruthy()
  expect(location.pathname).toBe('/factory/inbox/FAC-1')
})

test('An agent answered with a page elsewhere: the bar opens it', async () => {
  ideas[0].notes[0].text = 'Approve it first: https://github.com/o/r/actions/runs/7'
  show()
  const link = await screen.findByRole('link', { name: 'Open on GitHub' })
  expect(link.getAttribute('href')).toBe('https://github.com/o/r/actions/runs/7')
})

test('Answered after Build it: it is closed or not done yet, and is not built again', async () => {
  ideas[0].notes.unshift(go)
  show()
  await screen.findByText('Later, show me the next')
  expect(screen.queryByRole('button', { name: 'Build it' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Not done yet' }))
  const field = screen.getByLabelText('What is not done yet?')
  fireEvent.change(field, { target: { value: 'The margins' } })
  fireEvent.submit(field.closest('form')!)
  await waitFor(() => expect(sent.at(-1)).toContain(JSON.stringify({ refs: ['FAC-1'], text: 'The margins', wish: '' })))
  fireEvent.click(await screen.findByRole('button', { name: 'Close it' }))
  await waitFor(() => expect(screen.getByText('Done')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Not done yet' })).toBeTruthy()
  expect(screen.getByRole('link', { name: /Next: Share a list/ })).toBeTruthy()
})

test('Nothing is needed: the entry does not wait, and the bar leads on', async () => {
  Object.assign(ideas[0].notes[0], { calm: true })
  show()
  await waitFor(() => expect(screen.getByRole('link', { name: /Next: Share a list/ })).toBeTruthy())
  expect(screen.getByText('Nothing is needed from you')).toBeTruthy()
  expect(screen.queryByText('Later, show me the next')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Build it' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Close it' })).toBeTruthy()
})
