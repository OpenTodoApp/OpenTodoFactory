import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, refresh, type Project, type Status } from './api'
import { Bar, Frame } from './Bar'
import { HereContext } from './parts'

let waiting: string[]
beforeEach(() => {
  history.replaceState(null, '', '/factory/decisions/FAC-1')
  Element.prototype.scrollTo = () => {} // jsdom has none
  vi.stubGlobal('fetch', async (url: string) => {
    const data = url.includes('/decisions')
      ? waiting.map((ref, n) => ({
          ref,
          question: `Question ${ref}`,
          state: 'open',
          refs: [],
          accepts: [],
          options: [],
          recommended: 0,
          by: 'Claude',
          created: n,
        }))
      : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
const page = (here: string) => (
  <HereContext value={{ status: {} as Status, project: { slug: 'factory', key: 'FAC' } as Project, edit: true }}>
    <Frame>
      <Bar key={here} here={here} state="Decided" undo={<button>Take it back</button>}>
        <button>Choose</button>
      </Bar>
    </Frame>
  </HereContext>
)
/** The person answers it: the server no longer has it among what waits. */
async function answer(left: string[]) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })
  waiting = left
  await act(async () => {
    refresh()
  })
}

test('Another one waits: the bar names it and how many are left, and N opens it', async () => {
  waiting = ['FAC-1', 'FAC-2', 'FAC-3']
  render(page('FAC-1'))
  expect(await screen.findByText('Choose')).toBeTruthy()
  await answer(['FAC-2', 'FAC-3'])
  const next = await screen.findByRole('link', { name: /Next: Question FAC-2/ })
  expect(next.getAttribute('href')).toBe('/factory/decisions/FAC-2')
  expect(screen.getByText('2 more wait for you')).toBeTruthy()
  expect(screen.getByText('Take it back')).toBeTruthy()
  expect(screen.queryByText('Choose')).toBeNull()
  expect(location.pathname).toBe('/factory/decisions/FAC-1')
  fireEvent.keyDown(document.body, { key: 'n' })
  expect(location.pathname).toBe('/factory/decisions/FAC-2')
})

test('It was the last: the bar says so and leads to Home', async () => {
  waiting = ['FAC-1']
  render(page('FAC-1'))
  await screen.findByText('Choose')
  await answer([])
  expect((await screen.findByRole('link', { name: /To Home/ })).getAttribute('href')).toBe('/factory')
  expect(screen.getByText('nothing else waits for you')).toBeTruthy()
})

test('Nothing was answered: no next one is offered', async () => {
  waiting = ['FAC-2']
  render(page('FAC-1'))
  await waitFor(() => expect(screen.getByText('Choose')).toBeTruthy())
  await answer(['FAC-2'])
  expect(screen.queryByRole('link', { name: /Next/ })).toBeNull()
})
