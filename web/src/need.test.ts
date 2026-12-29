import { expect, test } from 'vitest'
import type { Change } from './api'
import { need } from './need'

const change = (more: Partial<Change>) =>
  ({ stage: 'review', tasks: 4, done: 2, links: [], waits: [], trial: '', left: false, ...more }) as unknown as Change
const asks = [{ number: '1', text: '', expect: '', steps: [], line: '' }]

test('what is needed of a change, and from whom', () => {
  expect(need(change({ stage: 'proposed' }))).toBe('decide')
  expect(need(change({ asks }))).toBe('try')
  expect(need(change({}))).toBe('agents')
  expect(need(change({ links: [{ kind: 'pr', state: 'open', url: '', title: '' }] }))).toBe('look')
  expect(need(change({ unclear: asks }))).toBe('agents')
  expect(need(change({ unclear: asks, done: 3 }))).toBe('unclear')
  expect(need(change({ done: 4 }))).toBe('release')
  expect(need(change({ stage: 'building', left: true }))).toBe('start')
  expect(need(change({ stage: 'next', waits: ['OT-1'] }))).toBe('wait')
  expect(need(change({ stage: 'shipped', trial: 'on an iPhone' }))).toBe('try')
  expect(need(change({ stage: 'shipped' }))).toBe('nothing')
})
