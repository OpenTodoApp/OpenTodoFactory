import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Input, type Note, type Project, type Status } from './api'
import { Frame } from './Bar'
import HomePage from './pages/Home'
import { HereContext } from './parts'

let inputs: Input[]
let decisions: object[]
let working: boolean
let queue: string[]
const sent: { url: string; body: unknown }[] = []
const idea = (more: Partial<Input>): Input => ({
  ref: 'FAC-1',
  kind: 'idea',
  feature: '',
  text: 'Darker at night',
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
  split: null,
  ...more,
})
const said = (more: Partial<Note>): Note => ({
  id: 1,
  by: 'Claude (Ada)',
  byKind: 'agent',
  at: 5,
  text: '',
  wish: '',
  waits: false,
  read: 0,
  readBy: '',
  marks: null,
  ...more,
})
beforeEach(() => {
  history.replaceState(null, '', '/factory')
  inputs = []
  decisions = []
  working = true
  queue = []
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const [path] = url.split('?')
    let data: unknown = []
    if (init?.method === 'POST') {
      sent.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body })
      if (path.endsWith('/images')) data = { image: 7 }
      else {
        const { text } = JSON.parse(init.body as string) as { text: string }
        inputs = [idea({ ref: 'FAC-9', text, created: 9 }), ...inputs]
        queue = ['FAC-9']
        data = { ref: 'FAC-9' }
      }
    } else if (path.endsWith('/inputs')) data = inputs
    else if (path.endsWith('/decisions')) data = decisions
    else if (path.endsWith('/queue'))
      data = { items: queue.map((ref) => ({ ref, waits: [] })), checked: 0, checkedBy: '' }
    else if (path.endsWith('/flow')) data = { came: 0, out: 0 }
    else if (path.endsWith('/factory')) data = { counts: { features: 1 } }
    else if (path.endsWith('/changes') && working) {
      const now = Date.now() / 1000
      const work = { who: 'Claude', note: '', started: now, beat: now, quiet: false }
      data = [{ ref: 'FAC-4', title: 'On it', stage: 'building', links: [], waits: [], updated: 1, work }]
    }
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
async function show(edit = true) {
  render(
    <HereContext
      value={{
        status: { me: { name: 'Ada' } } as Status,
        project: { slug: 'factory', key: 'FAC' } as Project,
        edit,
      }}
    >
      <Frame>
        <HomePage />
      </Frame>
    </HereContext>,
  )
  await screen.findByRole('region', { name: 'What to do now' })
}
const field = () => screen.getByRole('textbox', { name: 'Write a thought' })
const chat = () => screen.getByRole('complementary', { name: 'Chat with the agents' })

test('a line on Home becomes an idea in line, and the chat shows it with its number', async () => {
  await show()
  expect(chat().textContent).toContain('Agents work on one thing')
  fireEvent.change(field(), { target: { value: 'Bigger buttons' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  const link = await within(chat()).findByRole('link', { name: 'FAC-9' })
  expect(link.getAttribute('href')).toBe('/factory/inbox/FAC-9')
  expect(sent).toEqual([
    { url: '/api/v1/projects/factory/inputs', body: { kind: 'idea', text: 'Bigger buttons', look: true } },
  ])
  await waitFor(() => expect(chat().textContent).toContain('first in line'))
  expect(chat().textContent).toContain('Bigger buttons')
  expect((field() as HTMLTextAreaElement).value).toBe('')
})

test('a pasted picture goes with the thought', async () => {
  await show()
  const files = [new File(['x'], 'a.png', { type: 'image/png' })]
  fireEvent.paste(field(), { clipboardData: { files, getData: () => '' } })
  await screen.findByRole('button', { name: 'Take the picture out' })
  expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(field(), { target: { value: 'Like this' } })
  await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[1].body).toMatchObject({ text: 'Like this\n\n![](image:7)' })
})

test('an answer of an agent is named, and leads to the idea; a question leads to itself', async () => {
  inputs = [
    idea({ ref: 'FAC-2', text: 'Of somebody else', by: 'Bob' }),
    idea({ ref: 'FAC-3', text: 'Louder', created: 3 }),
    idea({ notes: [said({ text: 'It can follow the sun.' })] }),
  ]
  decisions = [
    {
      ref: 'FAC-8',
      question: 'How loud?',
      state: 'open',
      refs: ['FAC-3'],
      accepts: [],
      options: [],
      by: 'Claude',
      byKind: 'agent',
      created: 7,
      recommended: 0,
    },
  ]
  await show()
  const read = await within(chat()).findByRole('link', { name: 'Read the answer in FAC-1' })
  expect(read.getAttribute('href')).toBe('/factory/inbox/FAC-1')
  expect(chat().textContent).toContain('It can follow the sun.')
  expect(within(chat()).getByRole('link', { name: 'Answer the question' }).getAttribute('href')).toBe(
    '/factory/decisions/FAC-8',
  )
  expect(chat().textContent).not.toContain('Of somebody else')
})

test('nothing waits and nobody works: the field stands in the middle of the page', async () => {
  working = false
  await show()
  screen.getByRole('heading', { name: 'What would you like to change?' })
  expect(field()).toBeTruthy()
  expect(screen.queryByRole('complementary')).toBeNull()
})

test('nothing waits and nobody works: what is finished is not told again, what is open takes a line', async () => {
  working = false
  inputs = [
    idea({ ref: 'FAC-2', text: 'Finished long ago', state: 'done', changes: ['FAC-9'] }),
    idea({ text: 'Louder' }),
  ]
  await show()
  const mine = await screen.findByRole('list', { name: 'Your thoughts' })
  expect(within(mine).getByRole('link', { name: 'Louder' }).getAttribute('href')).toBe('/factory/inbox/FAC-1')
  expect(screen.queryByText('Finished long ago')).toBeNull()
})

test('somebody who may only read has no field', async () => {
  await show(false)
  expect(screen.queryByRole('textbox')).toBeNull()
  cleanup()
  working = false
  forget()
  await show(false)
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('a divided message is told once, with what was read in it and what it became', async () => {
  const piece = (id: number, became = '') => ({ id, title: 'P' + id, state: '' as const, ask: '', became })
  const split = { by: 'Claude (Ada)', at: 9, version: 1, text: [], pieces: [piece(1), piece(2)] }
  inputs = [
    idea({ ref: 'FAC-3', text: 'The first piece' }),
    idea({ ref: 'FAC-2', text: 'Done', state: 'done', split: { ...split, pieces: [piece(1, 'FAC-3')] } }),
    idea({ ref: 'FAC-1', split }),
  ]
  show()
  expect(await screen.findByText('I read in it: 2 things to do')).toBeTruthy()
  expect(screen.getByText('Became one entry')).toBeTruthy()
  expect(screen.queryByText('The first piece')).toBeNull()
})
