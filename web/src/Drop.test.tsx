import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, type Project, type Status } from './api'
import { DropPictures } from './Drop'
import { HereContext, Messages } from './parts'

const sent: string[] = []
beforeEach(() => {
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') sent.push(url)
    return new Response('{"image": 3}', { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})

const page = (edit = true) =>
  render(
    <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit }}>
      <main id="page">
        <textarea aria-label="words" />
      </main>
      <DropPictures of="FAC-10" />
      <Messages />
    </HereContext>,
  )
const file = (type: string) => new File(['x'], 'a', { type })
const carried = (...files: File[]) => ({
  types: ['Files'],
  items: files.map((f) => ({ kind: 'file', type: f.type })),
  files,
})

test('two pictures dropped anywhere are added, in their order', async () => {
  page()
  const dataTransfer = carried(file('image/png'), file('image/jpeg'))
  fireEvent.dragOver(screen.getByLabelText('words'), { dataTransfer })
  expect(screen.getByRole('status').textContent).toContain('Drop to add 2 pictures')
  expect(screen.getByRole('status').textContent).toContain('FAC-10')
  fireEvent.drop(screen.getByLabelText('words'), { dataTransfer })
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[0]).toBe('/api/v1/projects/factory/images?ref=FAC-10&kind=&label=')
  expect(screen.queryByText(/Drop to add/)).toBeNull()
})

test('what is no picture is not taken, and the page says why', async () => {
  page()
  const dataTransfer = carried(file('application/pdf'))
  fireEvent.dragOver(document.body, { dataTransfer })
  screen.getByText('This is no picture')
  fireEvent.drop(document.body, { dataTransfer })
  await screen.findByText(/Only PNG/)
  expect(sent).toEqual([])
})

test('a pasted picture is added, and pasted words stay words', async () => {
  page()
  const at = screen.getByLabelText('words')
  const words = createEvent.paste(at, { clipboardData: { files: [file('image/png')], getData: () => 'words' } })
  fireEvent(at, words)
  expect(words.defaultPrevented).toBe(false)
  fireEvent.paste(at, { clipboardData: { files: [file('image/png')], getData: () => '' } })
  await waitFor(() => expect(sent).toHaveLength(1))
})

test('who may only read adds nothing', () => {
  page(false)
  fireEvent.drop(document.body, { dataTransfer: carried(file('image/png')) })
  expect(sent).toEqual([])
})
