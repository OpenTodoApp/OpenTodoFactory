import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type FullChange, type Project, type Status } from './api'
import { HereContext } from './parts'
import { Words } from './Words'
import { ChangeBar } from './Yours'

const change = {
  ref: 'FAC-3',
  title: 'Correct a sentence',
  stage: 'proposed',
  summary: 'It says what is there.',
  gist: '',
  by: 'Claude',
  byKind: 'agent',
  wordsOnly: true,
  tasks: 0,
  done: 0,
  taskList: '',
  links: [],
  waits: [],
  images: [],
  split: null,
  talk: [],
  decisions: [],
  requirements: [
    { feature: 'line', op: 'modify', name: 'First', before: 'People come first.', text: 'People come last.' },
  ],
} as unknown as FullChange
const chat = { count: 0, can: true, open: () => {} }
const calls: string[] = []

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`.trim())
    return new Response(JSON.stringify(null), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

test('a correction of words says that the product stays, and shows old and new', async () => {
  const { container } = render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }}>
      <Words c={change} />
      <ChangeBar c={change} chat={chat} menu={[]} hand={() => {}} release={() => {}} />
    </HereContext>,
  )
  expect(screen.getByText(/The product stays as it is/)).toBeTruthy()
  expect([...container.querySelectorAll('mark')].map((m) => m.textContent?.trim())).toEqual(['first', 'last'])
  expect(screen.queryByRole('button', { name: 'Build it' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Put these words in place' }))
  await waitFor(() => expect(calls.some((c) => c.startsWith('POST') && c.includes('"stage":"next"'))).toBe(true))
})
