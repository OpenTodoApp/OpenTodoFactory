import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Tasks } from './Reading'

afterEach(cleanup)

test('where the repository is behind, the tasks say so and name them', () => {
  render(<Tasks md="- [x] 1.1 One" yours={[]} repo={{ done: 0, tasks: 1, here: ['1.1 One'], there: [] }} />)
  expect(screen.getByText('In the repository: 0 of 1 done')).toBeTruthy()
  expect(screen.getByText('Done here, still open there').parentElement?.textContent).toContain('1.1 One')
  expect(screen.queryByText('Done there, still open here')).toBeNull()
})
