import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Input, type Piece, type Project, type Split, type Status } from './api'
import { Frame } from './Bar'
import InboxPage from './pages/Inbox'
import { HereContext } from './parts'

let split: Split
const sent: unknown[] = []
const piece = (id: number, title: string, more: Partial<Piece> = {}): Piece => ({
  id,
  title,
  state: '',
  ask: '',
  became: '',
  ...more,
})
const input = (): Input => ({
  ref: 'FAC-1',
  kind: 'idea',
  feature: '',
  text: 'Hello. Darker at night. Larger by day. It is odd.',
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
  split,
})
beforeEach(() => {
  history.replaceState(null, '', '/factory/inbox/FAC-1')
  sent.length = 0
  split = {
    by: 'Claude (Ada)',
    at: 2,
    version: 3,
    pieces: [
      piece(1, 'Dark', { divides: true }),
      piece(2, 'Large'),
      piece(3, 'Odd', { state: 'talk', ask: 'What is odd?' }),
    ],
    text: [
      { id: 0, text: 'Hello. ' },
      { id: 1, text: 'Darker at night.' },
      { id: 0, text: ' ' },
      { id: 2, text: 'Larger by day.' },
      { id: 0, text: ' ' },
      { id: 3, text: 'It is odd.' },
    ],
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const [path] = url.split('?')
    let data: unknown = []
    if (init?.method === 'POST') sent.push(JSON.parse(init.body as string))
    else if (path.endsWith('/inputs')) data = [input()]
    else if (path.endsWith('/queue')) data = { items: [], checked: 0, checkedBy: '' }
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
        project: { slug: 'factory', key: 'FAC' } as Project,
        edit: true,
      }}
    >
      <Frame>
        <InboxPage open="FAC-1" />
      </Frame>
    </HereContext>,
  )

test('the text is whole, a piece lights its words, and what belongs to none is said', async () => {
  show()
  const text = await screen.findByRole('region', { name: 'The message' })
  expect(text.textContent).toContain('Hello. Darker at night. Larger by day. It is odd.')
  const pieces = within(screen.getByRole('region', { name: 'The pieces' }))
  expect(pieces.getByText('Not taken up:').textContent).toContain('“Hello.”')
  expect(pieces.getAllByText('“Hello.”')).toHaveLength(1)
  expect(pieces.getByText('What is odd?')).toBeTruthy()
  fireEvent.click(pieces.getByRole('button', { name: 'Large' }))
  expect(within(text).getByText('Larger by day.').className).toContain('bg-hue-soft')
  expect(within(text).getByText('Darker at night.').className).toContain('opacity-50')
})

test('pieces are joined, divided, dropped and kept, and one yes takes the rest', async () => {
  show()
  const press = async (name: string) => {
    const n = sent.length
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name }))
    await waitFor(() => expect(sent).toHaveLength(n + 1))
  }
  await screen.findByRole('region', { name: 'The pieces' })
  expect(screen.queryByRole('button', { name: 'Join above: Dark' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Divide: Large' })).toBeNull()
  await press('Join above: Large')
  await press('Divide: Dark')
  await press('Drop: Large')
  await press('Talk about it: Dark')
  await press('Build it all the same: Odd')
  await press('Make a piece of it')
  await press('Build these 2')
  expect(sent).toEqual(
    [
      ['join', 2],
      ['divide', 1],
      ['off', 2],
      ['talk', 1],
      ['on', 3],
      ['rest', 0],
      ['yes', 0],
    ].map(([what, piece]) => ({ version: 3, do: what, piece })),
  )
})
