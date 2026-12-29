import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { FullChange } from './api'
import { Effects, Noticed } from './Behaviour'

const text = (...names: string[]) =>
  'It SHALL work.\n\n' +
  names.map((n) => `#### Scenario: ${n}\n- **WHEN** ${n} is asked\n- **THEN** ${n} is answered`).join('\n\n')
const change = (...texts: string[]) =>
  ({
    stage: 'review',
    requirements: texts.map((x, n) => ({ feature: 'f', op: 'add', name: 'Rule ' + n, text: x, scenarios: [] })),
  }) as unknown as FullChange

afterEach(cleanup)

test('Several effects: all of them are read without pressing anything', () => {
  const c = change(text('One', 'Two'), text('Three'))
  render(<Effects c={c} />)
  for (const n of ['One', 'Two', 'Three']) expect(screen.getByText(new RegExp(n + ' is answered', 'i'))).toBeTruthy()
  cleanup()
  render(<Noticed c={c} open={false} toggle={() => {}} />)
  expect(screen.getByRole('button').textContent).toContain('3')
})

test('Nothing to notice: the overview has no line for it', () => {
  const { container } = render(<Noticed c={change('It SHALL work.')} open={false} toggle={() => {}} />)
  expect(container.innerHTML).toBe('')
})
