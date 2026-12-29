import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { Project } from './api'
import { Enlarge } from './Large'
import { HereContext } from './parts'

afterEach(cleanup)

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
