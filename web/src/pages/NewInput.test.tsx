import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Input, type Project, type Status } from '../api'
import { Frame } from '../Bar'
import { HereContext, Messages } from '../parts'
import FeedbackPage from './Feedback'
import InboxPage from './Inbox'
import NewInputPage from './NewInput'

const input = (more: Partial<Input>) =>
  ({
    kind: 'feedback',
    feature: '',
    state: 'new',
    outcome: '',
    by: 'Ada',
    byKind: 'human',
    created: 1,
    closed: 0,
    changes: [],
    source: '',
    known: true,
    held: false,
    notes: [],
    tags: [],
    refs: [],
    links: [],
    images: [],
    ...more,
  }) as Input
const inputs = [
  input({ ref: 'FAC-10', text: 'Drag and drop of images', tags: ['pictures'] }),
  input({ ref: 'FAC-6', text: 'The decision page', tags: ['reading'], refs: ['FAC-10'] }),
]
const sent: { url: string; body: unknown }[] = []
let picture = 0

beforeEach(() => {
  sent.length = 0
  picture = 4
  localStorage.clear()
  history.replaceState(null, '', '/factory/new')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json' } })
    if (init?.method === 'POST' && url.includes('/images')) return json({ image: ++picture })
    if (init?.method !== 'GET') {
      sent.push({ url, body: JSON.parse(init!.body as string) })
      return json({ ref: 'FAC-23' })
    }
    return json(/\/inputs/.test(url) ? inputs : /\/queue/.test(url) ? { items: [], checked: 0, checkedBy: '' } : [])
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const show = (page: React.ReactNode) =>
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }}>
      <main id="page">{page}</main>
      <Messages />
    </HereContext>,
  )
const field = () => document.querySelector<HTMLElement>('.editor [contenteditable=true]')!
/** Types at the end of the first paragraph. */
const type = (text: string) => {
  const el = field()
  fireEvent.focus(el)
  el.append(document.createTextNode(text))
  getSelection()!.collapse(el.lastChild, text.length)
  fireEvent.input(el)
}
const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add idea' }))

test('one sentence is an idea', async () => {
  show(<NewInputPage />)
  expect((screen.getByRole('button', { name: 'Add idea' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Snooze a reminder' } })
  add()
  await waitFor(() => expect(location.pathname).toBe('/factory/inbox/FAC-23'))
  expect(sent[0]).toEqual({
    url: '/api/v1/projects/factory/inputs',
    body: { kind: 'idea', text: 'Snooze a reminder', feature: '', tags: [], refs: [], links: [] },
  })
  expect(localStorage.length).toBe(0)
})

test('a pasted picture stands in the text where one was writing', async () => {
  show(<NewInputPage />)
  type('Before after')
  getSelection()!.collapse(field().firstChild, 6)
  const files = [new File(['x'], 'a.png', { type: 'image/png' })]
  fireEvent.paste(field(), { clipboardData: { files, getData: () => '' } })
  fireEvent.change(await screen.findByLabelText('What it shows'), { target: { value: 'The window' } })
  add()
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toMatchObject({ text: 'Before\n\n![The window](image:5)\n\nafter' })
})

test('what was not added is back when the page is opened again', () => {
  const { unmount } = show(<NewInputPage />)
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Half an idea' } })
  type('and its words')
  unmount()
  show(<NewInputPage />)
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Half an idea')
  expect(field().textContent).toBe('and its words')
  fireEvent.click(screen.getByRole('button', { name: 'Start afresh' }))
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('')
  expect(localStorage.length).toBe(0)
})

test('an entry chosen after # is in the text and among the linked ones', async () => {
  show(<NewInputPage />)
  await waitFor(() => expect(field()).toBeTruthy())
  await new Promise((r) => setTimeout(r)) // the entries are read
  type('See #drag')
  screen.getByRole('option', { name: /Drag and drop of images/ })
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(field().textContent).toBe('See FAC-10\u00a0')
  screen.getByRole('button', { name: 'Unlink FAC-10' })
  add()
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toMatchObject({ text: 'See FAC-10', refs: ['FAC-10'] })
})

test('a tag narrows the list down to its entries', async () => {
  history.replaceState(null, '', '/factory/feedback')
  show(<FeedbackPage />)
  await screen.findByText('The decision page')
  fireEvent.click(screen.getByRole('link', { name: 'pictures' }))
  screen.getByText('Drag and drop of images')
  expect(screen.queryByText('The decision page')).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Show all' }))
  screen.getByText('The decision page')
})

test('an entry says which others link to it', async () => {
  show(<InboxPage open="FAC-10" />)
  await screen.findByText('Linked from')
  expect(screen.getByRole('link', { name: /The decision page/ }).getAttribute('href')).toBe('/factory/inbox/FAC-6')
})

test('the buttons to add and to leave are in the bar, not under the text', () => {
  show(
    <Frame>
      <NewInputPage />
    </Frame>,
  )
  const bar = screen.getByRole('region', { name: 'What to do now' })
  for (const name of ['Add idea', 'Cancel']) expect(bar.contains(screen.getByRole('button', { name }))).toBe(true)
  expect(document.querySelector('[data-scroll]')!.contains(bar)).toBe(false)
})
