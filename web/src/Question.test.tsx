import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Decision, type Project, type Status } from './api'
import { HereContext } from './parts'
import { Question } from './Question'

const asked: Decision = {
  ref: 'FAC-5',
  question: 'Does this describe the product?',
  context: 'It lists what is there.',
  options: [
    { label: 'Yes, keep it', effect: 'The sentence is corrected.', accepts: ['FAC-3'] },
    { label: 'Not quite', effect: 'Nothing is accepted.' },
  ],
  recommended: 0,
  reason: 'It was checked.',
  refs: ['FAC-3'],
  accepts: [],
  state: 'open',
  answer: '',
  picked: -1,
  decidedBy: '',
  place: '',
  decided: 0,
  by: 'Claude (Ada)',
  byKind: 'agent',
  created: 1,
  takes: '',
  kind: '',
  chosen: '',
  ruled: false,
  undone: 0,
}
const change = {
  ref: 'FAC-3',
  title: 'Correct a sentence',
  summary: 'Only the text changes.',
  gist: '',
  requirements: [
    {
      feature: 'line',
      op: 'modify',
      name: 'People first',
      before: 'People come first.',
      text: 'People come first always.',
    },
  ],
}
const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`.trim())
    if (init?.method === 'PUT') return new Response(null, { status: 204 })
    const body = url.endsWith('/changes/FAC-3')
      ? change
      : url.endsWith('/features')
        ? [{ slug: 'line', title: 'The line' }]
        : null
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const show = (d: Decision, edit = true) =>
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit }}>
      <Question of={d} />
    </HereContext>,
  )

test('what an answer accepts opens on the same page, with what is new marked', async () => {
  const { container } = show(asked)
  fireEvent.click(await screen.findByRole('button', { name: /Correct a sentence/ }))
  expect(await screen.findByText('The line')).toBeTruthy()
  expect(container.querySelector('mark')?.textContent?.trim()).toBe('always')
  expect(screen.getAllByText(/recommends this/)).toHaveLength(1)
})

test('the bar takes the answer that is picked, the recommended one to begin with', async () => {
  show(asked)
  const bar = within(screen.getByRole('region', { name: 'What to do now' }))
  expect(bar.getByRole('button', { name: 'Choose “Yes, keep it”' })).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Not quite' }))
  expect(calls.some((c) => c.startsWith('PUT'))).toBe(false)
  fireEvent.click(bar.getByRole('button', { name: 'Choose “Not quite”' }))
  await vi.waitFor(() => expect(calls).toContain('PUT /api/v1/projects/factory/decisions/FAC-5 {"option":1,"text":""}'))
})

test('one’s own words are written in the bar', async () => {
  show(asked)
  fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
  fireEvent.change(screen.getByLabelText('Answer in your own words'), { target: { value: 'Half of it' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await vi.waitFor(() =>
    expect(calls).toContain('PUT /api/v1/projects/factory/decisions/FAC-5 {"option":-1,"text":"Half of it"}'),
  )
  await vi.waitFor(() => expect(screen.queryByLabelText('Answer in your own words')).toBeNull())
})

test('once answered, it says what was chosen and by whom, and asks nothing', () => {
  show({ ...asked, state: 'decided', answer: 'Not quite', decidedBy: 'Ada', decided: 2 })
  const mark = screen.getByText('Chosen').closest('section')!
  expect(mark.textContent).toContain('Not quite')
  expect(mark.textContent).toContain('Ada')
  expect(screen.queryByRole('button', { name: /Choose|Send/ })).toBeNull()
})

test('an answer in one’s own words is shown as it was given', () => {
  show({ ...asked, state: 'decided', answer: 'Half of it', decidedBy: 'Ada', decided: 2 })
  expect(screen.getByText('Chosen').closest('section')!.textContent).toContain('Half of it')
})

test('A question that needs a step elsewhere has a link to that exact page, also once it is answered', async () => {
  const href = 'https://github.com/OpenTodoApp/OpenTodo/actions/runs/52565691376'
  for (const state of ['open', 'decided'] as const) {
    show({ ...asked, state, answer: 'Yes, keep it', context: `It waits for your approval here: ${href}.` })
    expect((await screen.findByRole('link', { name: 'Open on GitHub' })).getAttribute('href')).toBe(href)
    const said = screen.getByRole('link', { name: 'OpenTodoApp/OpenTodo/actions/runs/52565691376' })
    expect(said.getAttribute('href')).toBe(href)
    expect(said.className).toContain('underline')
    cleanup()
  }
})
