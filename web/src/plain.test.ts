import { expect, test } from 'vitest'
import { plain } from './plain'

test('what people write gets a plain title', () => {
  expect(plain('GitHub #3966 (2026-12-29): "Tasks are not synced" — Watch Series 9\nmore')).toEqual({
    title: 'Tasks are not synced',
    rest: 'Watch Series 9\nmore',
  })
  expect(plain('### fix(android): **notification** stays\n\nBody').title).toBe('Notification stays')
  expect(plain('[Bug]: `x_y` breaks').title).toBe('X_y breaks')
  expect(plain('One thing. ' + 'long '.repeat(40)).title).toBe('One thing. ' + 'long '.repeat(19).trim() + '…')
  expect(plain('Snake_case_name stays').title).toBe('Snake_case_name stays')
  const told = 'From Ada, in the chat, 29 December:\n\n> this is of no use\n\n> I want it'
  expect(plain(told)).toEqual({ title: 'This is of no use', rest: told })
  expect(plain('What I miss:\n\n- a list').title).toBe('What I miss:')
  expect(plain('<!-- form -->\n\n# Ask').title).toBe('Ask')
})
