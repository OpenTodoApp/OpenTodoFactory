import type { Change, Project } from './api'

/** What a change needs next, and so from whom: the first five wait for a person, the others do not. */
export type Need = 'decide' | 'try' | 'look' | 'release' | 'start' | 'wait' | 'agents' | 'merge' | 'unclear' | 'nothing'

export const openPull = (c: Change) => c.links.findLast((l) => l.kind === 'pr' && l.state === 'open')

/** The open tasks that are the agents'. */
export const theirs = (c: Change) => Math.max(0, c.tasks - c.done - (c.asks?.length ?? 0) - (c.unclear?.length ?? 0))

export function need(c: Change, project: Pick<Project, 'agentsMerge'>): Need {
  if (c.stage === 'proposed') return 'decide'
  if (c.stage === 'dropped') return 'nothing'
  if (c.stage === 'shipped') return c.trial || c.asks?.length ? 'try' : 'nothing'
  if (c.stage === 'next' || c.stage === 'backlog') return c.waits.length ? 'wait' : 'start'
  if (c.stage === 'building') return c.left ? 'start' : 'agents'
  if (c.asks?.length) return 'try'
  if (openPull(c) && !project.agentsMerge) return 'look'
  if (theirs(c)) return 'agents'
  if (openPull(c) && c.checkCode) return 'look' // a person asked to see it, once the agents are done
  if (openPull(c) && !c.unclear?.length) return 'merge'
  if (c.work) return 'agents'
  return c.unclear?.length ? 'unclear' : 'release'
}
