import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Note, type Point, type Project, type Status } from './api'
import { HereContext } from './parts'
import { Understood, understood } from './Understood'

const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET')
      calls.push(`${init.method} ${url.replace(/^.*\/factory/, '')} ${init.body}`)
    return new Response('null', { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const note = (id: number, more: Partial<Note>): Note => ({
  id,
  by: 'Claude (Ada)',
  byKind: 'agent',
  at: id,
  marks: null,
  text: '',
  wish: '',
  waits: false,
  read: 0,
  readBy: '',
  ...more,
})
const sure: Point = { text: 'It opens under its row.' }
const asks: Point = { text: 'Which column?', answers: ['Only this', 'All'] }
const show = (talk: Note[], open = true, edit = true) =>
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit }}>
      <Understood talk={talk} open={open} />
    </HereContext>,
  )

test('One line is wrong: only that one is set right, in own words', async () => {
  show([note(7, { points: [sure, asks] })])
  fireEvent.click(screen.getByRole('button', { name: 'Not so' }))
  fireEvent.change(screen.getByLabelText('How is it instead?'), { target: { value: 'On a page beside it' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(calls).toEqual(['POST /talk/7/points/0 {"text":"On a page beside it"}']))
})

test('A point is unclear: one press answers it, and then nothing keeps it from a yes', async () => {
  const talk = [note(7, { points: [sure, asks] })]
  expect(understood(talk)).toMatchObject({ unclear: 1, waits: false })
  show(talk)
  fireEvent.click(screen.getByRole('button', { name: 'Only this' }))
  await waitFor(() => expect(calls).toEqual(['POST /talk/7/points/1 {"answer":"Only this"}']))
  expect(understood([note(7, { points: [sure, { ...asks, answer: 'All' }] })])).toMatchObject({ unclear: 0 })
})

test('A correction waits for the agent, and what it says anew counts', () => {
  const old = note(7, { points: [{ ...sure, wrong: 'Beside it', said: 8 }, asks] })
  const mine = note(8, { byKind: 'human', waits: true })
  expect(understood([old, mine])).toMatchObject({ waits: true })
  expect(understood([old, { ...mine, waits: false }, note(9, { points: [sure] })])).toMatchObject({
    waits: false,
    unclear: 0,
  })
})

test('Once there is a yes, or for whoever may only read, there is nothing to press', () => {
  show([note(7, { points: [sure, { ...asks, answer: 'All' }] }), note(8, { byKind: 'human', wish: 'go' })])
  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.getByText('All')).toBeTruthy()
  cleanup()
  show([note(7, { points: [sure, asks] })], true, false)
  expect(screen.queryAllByRole('button')).toEqual([])
})
