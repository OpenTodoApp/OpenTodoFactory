import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Project, type Rule, type Rules, type Status } from './api'
import RulesPage from './pages/Rules'
import { HereContext } from './parts'
import { CameBack, Offer } from './Rules'

const decided: Decision = {
  ref: 'FAC-9',
  question: 'It is solved. Shall the reply go out?',
  context: '',
  options: [
    { label: 'Post and close', effect: '', is: 'close' },
    { label: 'Only post', effect: '', is: 'open' },
  ],
  recommended: 0,
  reason: '',
  refs: ['FAC-2'],
  accepts: [],
  state: 'decided',
  answer: 'Post and close',
  picked: -1,
  decidedBy: 'Ada',
  place: '',
  decided: 2,
  by: 'Claude (Ada)',
  byKind: 'agent',
  created: 1,
  takes: '',
  kind: 'solved',
  chosen: 'close',
  ruled: false,
  undone: 0,
}
const rule: Rule = {
  kind: 'solved',
  answer: 'close',
  from: 'anyone',
  on: true,
  by: 'Ada',
  made: 'FAC-9',
  at: 3,
  except: [],
  decided: [],
  spared: {},
}
const both = { answers: ['close', 'open'] }
const asked = {
  solved: [
    { ref: 'FAC-9', about: 'FAC-2', trusted: true, ...both },
    { ref: 'FAC-8', about: 'FAC-1', trusted: false, ...both },
  ],
}
let has: Rules
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  has = { rules: [], proposals: [], asked }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      calls.push(`${init.method} ${url} ${init.body ?? ''}`.trim())
      return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify(url.endsWith('/rules') ? has : []), {
      headers: { 'Content-Type': 'application/json' },
    })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const show = (what: React.ReactNode, role: Project['role'] = 'admin') =>
  render(
    <HereContext
      value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC', role } as Project, edit: true }}
    >
      {what}
    </HereContext>,
  )

test('an answer becomes a rule, after its words are chosen and what it saves is said', async () => {
  show(<Offer of={decided} />)
  fireEvent.click(await screen.findByText('Make a rule of it'))
  screen.getByText('In the last 7 days it would have saved you one question: FAC-2.')
  fireEvent.click(screen.getByText('only from people you trust'))
  fireEvent.click(screen.getByRole('radio', { name: 'from anyone' }))
  screen.getByText('In the last 7 days it would have saved you 2 questions: FAC-2, FAC-1.')
  expect(calls).toEqual([])
  fireEvent.click(screen.getByText('Switch the rule on'))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toContain('PUT /api/v1/projects/factory/rules/solved')
  expect(calls[0]).toContain('"from":"anyone"')
})

test('no rule is offered to who may not make one, for other questions, or when a rule is on', async () => {
  const none = async (d: Decision, role?: Project['role']) => {
    show(<Offer of={d} />, role)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByText('Make a rule of it')).toBeNull()
    cleanup()
    forget()
  }
  await none(decided, 'editor')
  await none({ ...decided, kind: '', chosen: '' })
  await none({ ...decided, ruled: true })
  has.rules = [rule]
  await none(decided)
})

test('the page shows what a rule decided, takes it back, and switches the rule off', async () => {
  const one = { ...decided, ruled: true }
  has.rules = [{ ...rule, decided: [one, { ...one, ref: 'FAC-10', question: 'Another', state: 'open', undone: 5 }] }]
  has.proposals = [
    {
      ...rule,
      kind: 'look',
      answer: 'designs',
      from: '',
      because: [{ ref: 'FAC-7', about: 'FAC-5', trusted: true, ...both }],
    },
  ]
  show(<RulesPage />)
  await screen.findByText('Factory proposes')
  fireEvent.click(screen.getByText('Undo it'))
  await waitFor(() => expect(calls).toEqual(['POST /api/v1/projects/factory/decisions/FAC-9/undo']))
  fireEvent.click(screen.getByText('Always ask me from now on'))
  await waitFor(() => expect(calls).toHaveLength(2))
  expect(calls[1]).toContain('"on":false')
  fireEvent.click(screen.getByText('Not now'))
  await waitFor(() => expect(calls[2]).toBe('PUT /api/v1/projects/factory/rules/look {"none":true}'))
})

test('the page counts what rules answered, and an answer of long ago is one press away', async () => {
  const now = Math.floor(Date.now() / 1000)
  const all = [1, 2, 3, 4].map((n) => ({
    ...decided,
    ref: `FAC-${n}`,
    question: `Question ${n}`,
    ruled: true,
    decided: now,
  }))
  has.rules = [{ ...rule, decided: all }]
  show(<RulesPage />)
  await screen.findByRole('heading', { name: '4 questions less for you today' })
  screen.getByText('Question 3')
  expect(screen.queryByText('Question 4')).toBeNull()
  fireEvent.click(screen.getByText('Show all 4'))
  screen.getByText('Question 4')
})

test('a rule can be switched on without a question, after its words are chosen', async () => {
  show(<RulesPage />)
  await screen.findByRole('heading', { name: 'Everything is asked of you' })
  fireEvent.click(screen.getByText('show me designs first'))
  fireEvent.click(screen.getByRole('radio', { name: 'build it without designs' }))
  expect(calls).toEqual([])
  const card = screen.getByText('build it without designs').closest('li')!
  fireEvent.click(within(card).getByText('Switch the rule on'))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toContain('PUT /api/v1/projects/factory/rules/look')
  expect(calls[0]).toContain('"answer":"build"')
})

test('who may not make rules sees them without their buttons', async () => {
  has.rules = [rule]
  show(<RulesPage />, 'editor')
  await screen.findByText('Your rules answer for you')
  expect(screen.queryByText('Switch the rule on')).toBeNull()
  expect(screen.getByRole('switch')).toHaveProperty('disabled', true)
})

test('a reply brings a decision back, and the exception shows first what it would have changed', async () => {
  const reply = {
    by: 'eve',
    at: 4,
    text: 'It still happens.',
    url: 'https://github.com/a/b/issues/1#c',
    did: 'Post and close',
    then: 2,
  }
  const one = { ...decided, state: 'open' as const, ruled: true, undone: 5, reply }
  has.rules = [
    {
      ...rule,
      decided: [{ ...decided, ref: 'FAC-10', question: 'Another', ruled: true }, one],
      spared: { again: ['FAC-9'] },
    },
  ]
  show(<CameBack of={one} />)
  screen.getByText('It still happens.')
  fireEvent.click(await screen.findByText('Add an exception'))
  expect(
    screen
      .getAllByRole('listitem')
      .map((x) => x.textContent)
      .slice(-2),
  ).toEqual(['It is solved. Shall the reply go out?comes to you', 'Anotherstays with the rule'])
  fireEvent.click(screen.getByRole('button', { name: 'it speaks of something that is lost' }))
  expect(calls).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Change the rule' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toContain('"except":["again","data"]')
  await screen.findByText('Add an exception')
})
