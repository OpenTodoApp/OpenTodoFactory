import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type FullChange, type Project, type Status } from './api'
import ChangePage from './pages/ChangePage'
import { Frame } from './Bar'
import { HereContext } from './parts'

const now = () => Date.now() / 1000
const change = (more: Partial<FullChange>) =>
  ({
    ref: 'FAC-3',
    title: 'Pictures open large',
    summary: 'One press, and it is large.',
    stage: 'review',
    by: 'Claude',
    byKind: 'agent',
    created: 1,
    updated: 1,
    priority: 'none',
    tasks: 4,
    done: 2,
    taskList: '',
    why: '',
    design: '',
    trial: '',
    links: [],
    waits: [],
    images: [],
    talk: [],
    said: [],
    decisions: [],
    features: [],
    requirements: [],
    quality: {},
    ...more,
  }) as unknown as FullChange
const something = (n: number) => ({
  number: String(n),
  text: `Thing ${n}`,
  expect: `Seen ${n}`,
  steps: [`Press ${n}`],
  line: `- [ ] ${n} @person Thing ${n}`,
})

let c: FullChange
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') calls.push(`${init.method} ${url} ${init.body ?? ''}`)
    const data = url.endsWith('/changes/FAC-3') ? c : url.includes('/trace/') ? { inputs: [], changes: [] } : []
    return new Response(JSON.stringify(url.endsWith('/queue') ? { items: [], checked: 0, checkedBy: '' } : data), {
      headers: { 'Content-Type': 'application/json' },
    })
  })
})
afterEach(() => {
  cleanup()
  forget()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})
async function show(more: Partial<FullChange>, edit = true, project: Partial<Project> = {}) {
  c = change(more)
  render(
    <HereContext
      value={{
        status: { me: { name: 'Ada' } } as Status,
        project: { slug: 'factory', key: 'FAC', ...project } as Project,
        edit,
      }}
    >
      <Frame>
        <ChangePage name="FAC-3" />
      </Frame>
    </HereContext>,
  )
  return screen.findByRole('region', { name: 'What to do now' })
}
/** The buttons in sight, without those that stand behind the dots. */
const acts = (bar: HTMLElement) =>
  [...bar.querySelectorAll<HTMLElement>('button, a')]
    .filter((b) => !b.closest('[popover]') && !b.ariaLabel)
    .map((b) => b.textContent)
const behind = (bar: HTMLElement) => [...bar.querySelectorAll('[role=menuitem]')].map((b) => b.textContent ?? '')

test('It waits for a yes: the bar says so, with the advised button last, and nothing repeats it', async () => {
  const bar = await show({ stage: 'proposed' })
  expect(bar.textContent).toContain('Waits for your yes')
  expect(acts(bar)).toEqual(['Change something', 'Build it'])
  expect(screen.getAllByRole('button', { name: 'Build it' })).toHaveLength(1)
  for (const x of ['Later', 'No', 'Edit', 'Move', 'Priority', 'Delete'])
    expect(behind(bar).some((b) => b.startsWith(x))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Build it' }))
  await waitFor(() => expect(calls[0]).toContain('"stage":"next"'))
})

test('Nothing to do: the bar says who is at work and how far, with the time, and asks for nothing', async () => {
  const work = { who: 'Claude, thread Chat', note: '', started: now() - 125, beat: now() - 5, quiet: false }
  const bar = await show({ stage: 'building', work })
  expect(bar.textContent).toContain('Claude, thread Chat, step 3 of 4')
  expect(screen.getByRole('timer').textContent).toMatch(/^02:0\d$/)
  expect(acts(bar)).toEqual([])
})

test('An agent stopped reporting: the bar says when its last sign was, and no time runs', async () => {
  const work = { who: 'Claude', note: '', started: now() - 9000, beat: now() - 7200, quiet: true }
  const bar = await show({ stage: 'building', work })
  expect(bar.textContent).toMatch(/last sign 2/)
  expect(screen.queryByRole('timer')).toBeNull()
  expect(bar.querySelector('.pulse-dot')).toBeNull()
})

test('Several things to try: the bar asks for one, and the page shows its steps', async () => {
  const bar = await show({ asks: [something(1), something(2)] })
  expect(bar.textContent).toContain('2 things to try')
  expect(acts(bar)).toEqual(['Something is wrong', 'It works'])
  expect(screen.getByText('Press 1')).toBeTruthy()
  expect(screen.queryByText('Press 2')).toBeNull()
  fireEvent.click(screen.getByText('Thing 2'))
  expect(screen.getByText('Press 2')).toBeTruthy()
  fireEvent.click(screen.getByText('Something is wrong'))
  fireEvent.change(screen.getByLabelText('What did you see?'), { target: { value: 'Nothing' } })
  fireEvent.click(bar.querySelector('[type=submit]')!)
  await waitFor(() =>
    expect(calls).toContain(
      'POST /api/v1/projects/factory/changes/FAC-3/answer ' +
        JSON.stringify({ line: something(2).line, text: 'Nothing' }),
    ),
  )
})

test('Somebody who may only read: how it stands, without buttons that would be refused', async () => {
  const bar = await show({ stage: 'proposed' }, false)
  expect(bar.textContent).toContain('Waits for your yes')
  expect(acts(bar)).toEqual([])
  expect(behind(bar)).toHaveLength(1)
  expect(behind(bar)[0]).toMatch(/^Copy the brief/)
})

test('An open question comes before everything else', async () => {
  const bar = await show({
    decisions: [{ ref: 'FAC-9', state: 'open', question: 'Which?', by: 'Claude', created: 2 }] as never,
  })
  expect(acts(bar)).toEqual(['Answer it'])
  expect(bar.querySelector('a')!.getAttribute('href')).toBe('/factory/decisions/FAC-9')
})

test('What people will notice is a page of its own, with the same bar and a way back', async () => {
  history.replaceState(null, '', '/factory/changes/FAC-3?tab=effects')
  const text = '#### Scenario: One\n- **WHEN** asked\n- **THEN** answered'
  await show({ requirements: [{ feature: 'f', op: 'add', name: 'Rule', text, scenarios: [] }] as never })
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What changes')
  expect(screen.getByRole('link', { name: /Pictures open large/ }).getAttribute('href')).toBe('/factory/changes/FAC-3')
})

const pull = [{ kind: 'pr', state: 'open', url: 'https://github.com/a/b/pull/1', title: '' }]

test('Agents may not merge: one press next to the request lets them, for who runs the project', async () => {
  await show({ done: 4, links: pull }, true, { role: 'admin', afterMerge: 'shipped' })
  fireEvent.click(screen.getByRole('button', { name: 'Let agents merge' }))
  await waitFor(() => expect(calls).toContain('PUT /api/v1/projects/factory {"agentsMerge":true}'))
  cleanup()
  await show({ done: 4, links: pull }, true, { role: 'editor', afterMerge: 'shipped' })
  expect(screen.queryByRole('button', { name: 'Let agents merge' })).toBeNull()
})

test('A person wants to check the code: they are asked before it is merged, and say yes with one press', async () => {
  const on = { role: 'admin', agentsMerge: true } as const
  const none = await show({ done: 4, links: pull, checkCode: false }, true, on)
  expect(none.textContent).toContain('Built, the agents merge it')
  expect(behind(none).some((b) => b.startsWith('I want to check the code'))).toBe(true)
  cleanup()
  const bar = await show({ done: 4, links: pull, checkCode: true }, true, on)
  expect(acts(bar)).toEqual(['Change something', 'Open the pull request', 'Good, merge it'])
  fireEvent.click(screen.getByRole('button', { name: 'Good, merge it' }))
  await waitFor(() => expect(calls).toContain('PUT /api/v1/projects/factory/changes/FAC-3 {"checkCode":false}'))
})

test('Built and waiting: the bar says why, the page where the work is, and nobody is asked or shown as silent', async () => {
  const hold = { why: 'branch', note: 'Main is closed until 1.33 is out.', at: 'commit 1a2b3c4', pull: '', since: now() - 36000, over: 0 } as const // prettier-ignore
  const work = { who: 'Claude, thread One', note: '', started: now() - 40000, beat: now() - 36000, quiet: false, hold }
  const bar = await show({ stage: 'building', work })
  expect(bar.textContent).toContain('Built and waiting')
  expect(bar.textContent).toContain('the branch is closed')
  expect(bar.textContent).not.toContain('last sign')
  expect(acts(bar)).toEqual([])
  const page = screen.getByRole('region', { name: 'Built and waiting' }).textContent!
  for (const x of ['Main is closed until 1.33 is out.', 'commit 1a2b3c4', 'Claude, thread One'])
    expect(page).toContain(x)
  cleanup()
  const free = await show({ stage: 'building', work: { ...work, quiet: true, hold: { ...hold, over: now() } } })
  expect(free.textContent).toContain('What it waited for is there')
  expect(acts(free)).toEqual(['Hand to an agent'])
})
