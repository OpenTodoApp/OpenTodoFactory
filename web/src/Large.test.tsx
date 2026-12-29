import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Note, Project } from './api'
import { Chat, useChat } from './Chat'
import { Enlarge } from './Large'
import { Markable } from './Marks'
import { HereContext } from './parts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show() {
  render(
    <HereContext value={{ project: { slug: 'factory' } as Project } as never}>
      <Enlarge
        all={[
          { id: 7, name: 'A: Beside' },
          { id: 8, name: 'B: Inside' },
        ]}
        at={0}
      >
        small
      </Enlarge>
    </HereContext>,
  )
  fireEvent.click(screen.getByText('small'))
}

test('Compare the answers: the next picture is shown with the name of its answer', () => {
  show()
  expect(screen.getByRole('img').getAttribute('src')).toBe('/api/v1/projects/factory/images/7')
  expect(screen.getByText('A: Beside')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('The next one'))
  expect(screen.getByRole('img').getAttribute('src')).toBe('/api/v1/projects/factory/images/8')
  expect(screen.getByText('B: Inside')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' })
  expect(screen.getByText('A: Beside')).toBeTruthy()
})

test('Back to the page: closing it leaves the page as it was', () => {
  show()
  fireEvent.click(screen.getByLabelText('Close'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('small')).toBeTruthy()
})

/** The large picture is 200 by 100 on the screen. */
function markable() {
  const sent: { url: string; body: { points: object[]; strokes: number[][] } }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return new Response('{}')
  })
  render(
    <HereContext value={{ project: { slug: 'factory' } as Project } as never}>
      <Markable value>
        <Enlarge all={[{ id: 7, name: 'After' }]} at={0}>
          small
        </Enlarge>
      </Markable>
    </HereContext>,
  )
  fireEvent.click(screen.getByText('small'))
  return sent
}
const canvas = () => {
  const c = document.querySelector('[data-canvas]')!
  c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
  return c
}
const field = (n: number) => screen.getByLabelText<HTMLTextAreaElement>(`What is wrong at point ${n}?`)
const say = (n: number, value: string) => fireEvent.change(field(n), { target: { value } })
const send = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Send to the agents' })

test('Two points: they go together, in parts of the picture, once each has its words', async () => {
  const sent = markable()
  fireEvent.click(screen.getByRole('button', { name: 'Point' }))
  fireEvent.click(canvas(), { clientX: 50, clientY: 50 })
  say(1, 'too big')
  fireEvent.click(canvas(), { clientX: 150, clientY: 25 })
  expect(send().disabled).toBe(true)
  // Closed and opened again, nothing is lost.
  fireEvent.click(screen.getByLabelText('Close'))
  fireEvent.click(screen.getByText('small'))
  expect(field(1).value).toBe('too big')
  say(2, 'wrong red')
  fireEvent.click(send())
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sent).toEqual([
    {
      url: '/api/v1/projects/factory/images/7/marks',
      body: {
        points: [
          { x: 0.25, y: 0.5, text: 'too big' },
          { x: 0.75, y: 0.25, text: 'wrong red' },
        ],
        strokes: [],
      },
    },
  ])
})

test('A line that is drawn asks what is wrong there, and can be taken back', () => {
  Element.prototype.setPointerCapture = () => {} // jsdom knows no pointer that is down
  markable()
  fireEvent.click(screen.getByRole('button', { name: 'Draw' }))
  const pull = (from: number, to: number) => {
    fireEvent.pointerDown(canvas(), { clientX: from, clientY: 10, isPrimary: true })
    fireEvent.pointerMove(canvas(), { clientX: to, clientY: 10 })
    fireEvent.pointerUp(canvas())
  }
  pull(10, 60)
  pull(60, 90) // the same thing, in two goes
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
  say(1, 'too wide')
  pull(100, 160)
  expect(screen.getAllByRole('textbox')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Take back the last line' }))
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
  expect(field(1).value).toBe('too wide')
})

test('A picture of something one cannot write under is only looked at', () => {
  show()
  expect(screen.queryByRole('button', { name: 'Point' })).toBeNull()
})

const note = (more: Partial<Note>): Note => ({
  id: 1,
  by: 'Ada',
  byKind: 'human',
  at: 1,
  text: '1. too big\n2. wrong red',
  wish: '',
  waits: false,
  read: 0,
  readBy: '',
  marks: null,
  ...more,
})
function Talk() {
  const chat = useChat({
    of: 'FAC-3',
    decisions: [],
    talk: [
      note({
        marks: {
          image: 9,
          points: [
            { x: 0.2, y: 0.5, text: 'too big' },
            { x: 0.7, y: 0.5, text: 'wrong red' },
          ],
        },
      }),
      note({
        id: 2,
        by: 'Claude',
        byKind: 'agent',
        at: 2,
        text: 'Here it is.\n\n1. smaller\n2. the red of the rest',
        marks: { to: 1, image: 8, answers: ['smaller', 'the red of the rest'] },
      }),
    ],
  })
  return <Chat chat={chat} />
}

test('A new version: each point with its answer, and the old and the new picture in one place', () => {
  vi.stubGlobal('fetch', async () => new Response('[]'))
  render(
    <HereContext value={{ project: { slug: 'factory' }, status: { me: { name: 'Ada' } } } as never}>
      <Talk />
    </HereContext>,
  )
  expect(screen.getByText('Here it is.')).toBeTruthy()
  fireEvent.click(screen.getByAltText('New version'))
  const large = within(screen.getByRole('dialog'))
  const shown = () => large.getByRole('img').getAttribute('src')
  expect(shown()).toBe('/api/v1/projects/factory/images/8')
  expect(large.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
    '1too bigsmaller',
    '2wrong redthe red of the rest',
  ])
  fireEvent.click(large.getByRole('radio', { name: 'With the points' }))
  expect(shown()).toBe('/api/v1/projects/factory/images/9')
  expect(large.getAllByRole('listitem')).toHaveLength(2)
})
