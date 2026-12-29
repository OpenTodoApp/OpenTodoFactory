import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Event, type Note, type Project, type Status } from './api'
import { Chat, exchange } from './Chat'
import { HereContext } from './parts'

const note = (n: Partial<Note>): Note => ({
  id: 1,
  by: 'Ada',
  byKind: 'human',
  at: 1,
  text: '',
  wish: '',
  waits: false,
  read: 0,
  readBy: '',
  ...n,
})
const event = (e: Partial<Event>): Event => ({
  id: 1,
  at: 1,
  by: 'Claude (Ada)',
  byKind: 'agent',
  verb: 'progress',
  ref: 'FAC-3',
  title: '',
  note: '',
  ...e,
})
const decided = {
  ref: 'FAC-5',
  question: 'Which way?',
  state: 'decided',
  answer: 'A: One column',
  decidedBy: 'Ada',
  decided: 4,
  by: 'Claude (Ada)',
  byKind: 'agent',
  created: 2,
} as Decision

const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`.trim())
    return new Response(JSON.stringify(url.endsWith('/queue') ? { items: [], checked: 0, checkedBy: '' } : []), {
      headers: { 'Content-Type': 'application/json' },
    })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

function show(talk: Note[], closed = false) {
  const here = {
    project: { slug: 'factory', key: 'FAC' } as Project,
    status: { me: { name: 'Ada' } } as Status,
    edit: true,
  }
  return render(
    <HereContext value={here as never}>
      <Chat of="FAC-3" talk={talk} decisions={[]} closed={closed} />
    </HereContext>,
  )
}

test('A question was answered: the answer is there once, on the side of the person', () => {
  const again = note({ id: 9, at: 4, text: 'Which way?\n\n**A: One column**', waits: true })
  for (const talk of [[], [again]]) {
    const all = exchange(talk, [decided], [])
    expect(all.map((s) => [s.kind, s.text])).toEqual([
      ['agent', 'Which way?'],
      ['human', 'A: One column'],
    ])
  }
  expect(exchange([again], [decided], [])[1].note?.waits).toBe(true)
})

test('Reports and what happened stand between the messages in order, and say when a person is needed', () => {
  const all = exchange(
    [note({ at: 3, text: 'Go on' })],
    [],
    [
      event({ id: 3, at: 5, note: 'Needed from you: try it on a phone.' }),
      event({ id: 2, at: 4, note: 'Nothing needed from you. It is written.' }),
      event({ id: 1, at: 1, verb: 'started', note: 'Claude, thread Chat' }),
      event({ id: 4, at: 2, verb: 'linked', note: 'https://example.com' }),
    ],
  )
  expect(all.map((s) => [s.kind, s.text, !!s.needs])).toEqual([
    ['line', 'started', false],
    ['human', 'Go on', false],
    ['agent', 'It is written.', false],
    ['agent', 'Try it on a phone.', true],
  ])
})

test('On a phone the last message is a bar that opens the whole chat', () => {
  show([note({ text: 'First' }), note({ id: 2, at: 2, text: 'Is it **done**?' })])
  const bar = screen.getByRole('button', { expanded: false })
  expect(bar.textContent).toContain('Is it done?')
  fireEvent.click(bar)
  expect(bar.getAttribute('aria-expanded')).toBe('true')
})

test('What is written is sent, and says first what becomes of it', async () => {
  show([])
  expect(screen.queryByRole('checkbox')).toBeNull()
  fireEvent.change(screen.getByLabelText('Write to the agents'), { target: { value: 'Fix it' } })
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByLabelText('Send'))
  await vi.waitFor(() =>
    expect(calls).toContain(
      'POST /api/v1/projects/factory/talk ' + JSON.stringify({ refs: ['FAC-3'], text: 'Fix it', wish: 'note' }),
    ),
  )
})

test('The change is closed: its chat is read, and nothing can be written', () => {
  show([note({ text: 'Thanks' })], true)
  expect(screen.getAllByText('Thanks').length).toBeGreaterThan(0)
  expect(screen.queryByLabelText('Write to the agents')).toBeNull()
})
