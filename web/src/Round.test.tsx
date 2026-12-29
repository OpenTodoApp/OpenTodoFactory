import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forget, keeping, refresh, type Project, type Status } from './api'
import { Bar, Frame } from './Bar'
import HomePage from './pages/Home'
import { HereContext } from './parts'
import { usePlace } from './router'

let waiting: { ref: string; takes?: string }[]
let refs: string[]
const sent: string[] = []
beforeEach(() => {
  history.replaceState(null, '', '/factory')
  sessionStorage.clear()
  Element.prototype.scrollTo = () => {} // jsdom has none
  refs = []
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      sent.push(url)
      waiting = [{ ref: refs[0] }, ...waiting]
      refs = []
      return new Response(null, { status: 204 })
    }
    const [path] = url.split('?')
    const data = path.endsWith('/decisions')
      ? waiting.map((d, n) => ({
          question: `Question ${d.ref}`,
          state: 'open',
          refs: [],
          accepts: [],
          options: [],
          recommended: 0,
          by: 'Claude',
          byKind: 'agent',
          created: n,
          takes: '',
          ...d,
        }))
      : path.endsWith('/answer')
        ? { refs }
        : path.endsWith('/queue')
          ? { items: [], checked: 0, checkedBy: '', next: 0 }
          : path.endsWith('/flow')
            ? { came: 0, out: 0 }
            : path.endsWith('/factory')
              ? { counts: { features: 1 } }
              : []
    return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  forget()
  vi.unstubAllGlobals()
})
function Places() {
  const here = usePlace().parts[2]
  return here ? <Bar key={here} here={here} state={`On ${here}`} /> : <HomePage />
}
const show = () =>
  render(
    <HereContext
      value={{
        status: { me: { name: 'Ada' } } as Status,
        project: { slug: 'factory', key: 'FAC' } as Project,
        edit: true,
      }}
    >
      <Frame>
        <Places />
      </Frame>
    </HereContext>,
  )
async function answer(ref: string) {
  await act(async () => new Promise((r) => setTimeout(r, 20)))
  expect(keeping.on).toBe(true)
  waiting = waiting.filter((d) => d.ref !== ref)
  refs = [ref]
  await act(async () => refresh())
}

test('a spare minute: the next question of the group comes by itself, and the last answer can be taken back', async () => {
  waiting = [
    { ref: 'FAC-1' },
    { ref: 'FAC-2', takes: 'phone' },
    { ref: 'FAC-3' },
    ...['FAC-4', 'FAC-5', 'FAC-6', 'FAC-7'].map((ref) => ({ ref, takes: 'computer' })),
  ]
  show()
  await screen.findByRole('heading', { name: 'How much time do you have?' })
  expect(screen.queryByRole('heading', { name: /Waits for you/ })).toBeNull()
  within(screen.getByRole('button', { name: /At a computer/ })).getByText('4')
  fireEvent.click(screen.getByRole('button', { name: /^In a minute/ }))
  await screen.findByText('On FAC-1')
  await screen.findByText('1 of 2')
  expect(screen.queryByText('Take the last answer back')).toBeNull()
  await answer('FAC-1')
  await screen.findByText('On FAC-3')
  await screen.findByText('2 of 2')
  fireEvent.click(await screen.findByRole('button', { name: 'Take the last answer back' }))
  await screen.findByText('On FAC-1')
  expect(sent).toEqual(['/api/v1/projects/factory/answer/FAC-1'])
  await screen.findByText('1 of 2')
})

test('the last of the group: it stays there and says so; leaving ends the round', async () => {
  waiting = [
    { ref: 'FAC-1' },
    ...['FAC-2', 'FAC-3', 'FAC-4', 'FAC-5', 'FAC-6', 'FAC-7'].map((ref) => ({ ref, takes: 'calm' })),
  ]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'I have a minute' }))
  await screen.findByText('1 of 1')
  await answer('FAC-1')
  await screen.findByText('All answered')
  expect(location.pathname).toBe('/factory/decisions/FAC-1')
  await screen.findByRole('button', { name: 'Take the last answer back' })
  fireEvent.click(screen.getByRole('link', { name: 'Leave, what you answered stays' }))
  await waitFor(() => expect(location.pathname).toBe('/factory'))
  expect(sessionStorage.length).toBe(0)
  expect(keeping.on).toBe(false)
})

test('three things wait: Home shows them as a plain list', async () => {
  waiting = [{ ref: 'FAC-1' }, { ref: 'FAC-2', takes: 'phone' }, { ref: 'FAC-3' }]
  show()
  await screen.findByRole('heading', { name: /Waits for you/ })
  screen.getByRole('link', { name: 'Question FAC-2' })
  expect(screen.queryByText('How much time do you have?')).toBeNull()
})
