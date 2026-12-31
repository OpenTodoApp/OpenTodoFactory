import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Event, type Note, type Project, type Status } from './api'
import { Bar, Frame } from './Bar'
import { Chat, exchange, useChat } from './Chat'
import { HereContext } from './parts'

const note = (n: Partial<Note>): Note => ({
  id: 1,
  by: 'Ada',
  byKind: 'human',
  marks: null,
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

function Entry({ talk, closed }: { talk: Note[]; closed: boolean }) {
  const chat = useChat({ of: 'FAC-3', talk, decisions: [], closed })
  return (
    <>
      <Chat chat={chat} />
      <Bar state="" chat={chat}>
        <button onClick={chat.open}>Change something</button>
      </Bar>
    </>
  )
}
function show(talk: Note[], closed = false) {
  const here = {
    project: { slug: 'factory', key: 'FAC' } as Project,
    status: { me: { name: 'Ada' } } as Status,
    edit: true,
  }
  return render(
    <HereContext value={here as never}>
      <Frame>
        <Entry talk={talk} closed={closed} />
      </Frame>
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

test('On a phone a button in the bar says how many messages there are, and opens the whole chat', () => {
  show([note({ text: 'First' }), note({ id: 2, at: 2, text: 'Is it done?' })])
  const chat = screen.getByRole('complementary', { hidden: true })
  expect(chat.classList).toContain('hidden')
  const button = screen.getByRole('button', { name: 'Chat, 2 messages' })
  expect(button.textContent).toBe('2')
  fireEvent.click(button)
  expect(chat.classList).not.toContain('hidden')
  expect(screen.getByLabelText('Write to the agents')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(chat.classList).toContain('hidden')
})

test('Ask for something else: the chat is open and one can write at once', async () => {
  show([])
  fireEvent.click(screen.getByText('Change something'))
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Write to the agents')))
  expect(screen.getByRole('complementary').classList).not.toContain('hidden')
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
