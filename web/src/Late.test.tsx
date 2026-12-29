import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Suspense } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { browser, Fence, late, Outline, page } from './Late'

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
let reload: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  reload = vi.spyOn(browser, 'reload').mockImplementation(() => {})
  vi.stubGlobal('fetch', async () => new Response('', { status: 200 }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a page that is gone after an update loads the new version, once', async () => {
  void late(gone)
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  await expect(late(gone)).rejects.toThrow() // the new version does not have it either
  expect(reload).toHaveBeenCalledTimes(1)
  await late(async () => 'a page') // all is well again, so the next update counts anew
  void late(gone)
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2))
})

test('without a connection it does not load again', async () => {
  vi.stubGlobal('fetch', gone)
  await expect(late(gone)).rejects.toThrow()
  expect(reload).not.toHaveBeenCalled()
})

test('when it still cannot be fetched one reads so, with what is around it in place, and can try again', async () => {
  vi.stubGlobal('fetch', gone)
  const Page = page(gone)
  render(
    <>
      <nav>Menu</nav>
      <Fence>
        <Suspense fallback={<Outline />}>
          <Page />
        </Suspense>
      </Fence>
    </>,
  )
  expect(screen.getByLabelText('Loading')).toBeTruthy()
  expect(await screen.findByText('This page could not be loaded')).toBeTruthy()
  expect(screen.getByText('Menu')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(reload).toHaveBeenCalledTimes(1)
})
