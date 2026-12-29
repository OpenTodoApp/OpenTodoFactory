import { expect, test } from 'vitest'
import type { Change } from './api'
import { need } from './need'

const change = (more: Partial<Change>) =>
  ({ stage: 'review', tasks: 4, done: 2, links: [], waits: [], trial: '', left: false, ...more }) as unknown as Change
const need_ = (c: Change) => need(c, { agentsMerge: false })
const asks = [{ number: '1', text: '', expect: '', steps: [], line: '' }]

test('what is needed of a change, and from whom', () => {
  expect(need_(change({ stage: 'proposed' }))).toBe('decide')
  expect(need_(change({ asks }))).toBe('try')
  expect(need_(change({}))).toBe('agents')
  expect(need_(change({ links: [{ kind: 'pr', state: 'open', url: '', title: '' }] }))).toBe('look')
  expect(need_(change({ unclear: asks }))).toBe('agents')
  expect(need_(change({ unclear: asks, done: 3 }))).toBe('unclear')
  expect(need_(change({ done: 4 }))).toBe('release')
  expect(need_(change({ stage: 'building', left: true }))).toBe('start')
  const work = (why: string, over = 0) => ({ work: { who: 'Claude', hold: { why, over } } }) as Partial<Change>
  expect(need_(change({ stage: 'building', ...work('branch') }))).toBe('held')
  expect(need_(change({ stage: 'building', asks, ...work('branch') }))).toBe('held')
  expect(need_(change({ stage: 'building', asks, ...work('person') }))).toBe('try')
  expect(need_(change({ stage: 'building', ...work('branch', 5) }))).toBe('start')
  expect(need_(change({ stage: 'next', waits: ['OT-1'] }))).toBe('wait')
  expect(need_(change({ stage: 'shipped', trial: 'on an iPhone' }))).toBe('try')
  expect(need_(change({ stage: 'shipped' }))).toBe('nothing')
})

test('where agents merge, nobody is asked to', () => {
  const links = [{ kind: 'pr', state: 'open', url: '', title: '' }] as Change['links']
  const on = (more: Partial<Change>) => need(change({ links, ...more }), { agentsMerge: true })
  expect(on({ done: 4 })).toBe('merge')
  expect(on({})).toBe('agents')
  expect(on({ checkCode: true })).toBe('agents')
  expect(on({ checkCode: true, done: 4 })).toBe('look')
  expect(on({ asks })).toBe('try')
  expect(on({ unclear: asks, done: 3 })).toBe('unclear')
  expect(on({ stage: 'proposed' })).toBe('decide')
  expect(need(change({ done: 4 }), { agentsMerge: true })).toBe('release')
})
