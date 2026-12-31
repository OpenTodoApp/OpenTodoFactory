// Answering one thing after the other, of those that take the same of a person: a minute, a phone, a computer, some calm.
// Only in such a round, which the person began, the next question comes by itself.
import { useEffect, useSyncExternalStore } from 'react'
import { ask, keeping, refresh, useData, type Takes } from './api'
import type { Turn } from './Decide'
import { t } from './i18n'
import { run, useHere } from './parts'
import { go } from './router'
import type { Hue } from './ui/Chip'
import type { IconName } from './ui/Icon'

export const TAKES: Record<Takes, { name: string; icon: IconName; hue: Hue }> = {
  minute: { name: 'In a minute', icon: 'zap', hue: 'green' },
  phone: { name: 'With the phone in hand', icon: 'smartphone', hue: 'violet' },
  computer: { name: 'At a computer', icon: 'monitor', hue: 'blue' },
  calm: { name: 'With some calm', icon: 'lightbulb', hue: 'orange' },
}

interface Step {
  /** The entry it is answered on, and what waits there. */
  here: string
  key: string
  href: string
  /** The entries it is about, when it is several at once. */
  of?: string[]
}
interface Round {
  project: string
  all: Step[]
  /** What was answered last, for as long as it can be taken back. */
  last?: Step
}

const KEY = 'otf.round'
const ears = new Set<() => void>()
let kept: { raw: string | null; round?: Round } = { raw: null }
function read(): Round | undefined {
  let raw: string | null = null
  try {
    raw = sessionStorage.getItem(KEY)
    if (raw !== kept.raw) kept = { raw, round: raw ? (JSON.parse(raw) as Round) : undefined }
  } catch {
    return undefined
  }
  return kept.round
}
function write(round?: Round) {
  if (round) sessionStorage.setItem(KEY, JSON.stringify(round))
  else sessionStorage.removeItem(KEY)
  ears.forEach((ear) => ear())
}

export function begin(project: string, turns: Turn[]) {
  write({ project, all: turns.map((d) => ({ here: d.key.replace(/\?$/, ''), key: d.key, href: d.href, of: d.of })) })
  go(turns[0].href)
}
export const leave = () => read() && write()

/** The round, on the page of an entry that is in it. */
export function useRound(here: string | undefined, turns: Turn[] | undefined) {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const round = useSyncExternalStore((ear) => {
    ears.add(ear)
    return () => ears.delete(ear)
  }, read)
  const at = round?.project === project.slug ? round.all.findIndex((s) => s.here === here) : -1
  const on = !!round && at >= 0
  const { data: answer } = useData<{ refs: string[] }>(on && round.last ? base + '/answer' : null)
  useEffect(() => {
    if (!on) return
    keeping.on = true
    return () => void (keeping.on = false)
  }, [on])
  if (!on || !turns) return undefined
  const waits = (s: Step) => turns.some((d) => d.key === s.key)
  // First those after this one, then what was left out before it.
  const next = [...round.all.slice(at + 1), ...round.all.slice(0, at)].find(waits)
  const { last } = round
  const about = last && answer?.refs.find((ref) => ref === last.here || last.of?.includes(ref))
  return {
    all: round.all.length,
    done: round.all.filter((s) => !waits(s)).length,
    next,
    /** This one is answered: it can be taken back from now on, and the next is there. */
    on: () => {
      write({ ...round, last: round.all[at] })
      if (next) go(next.href)
    },
    answered: last?.here === here,
    back:
      last && about
        ? () =>
            run(async () => {
              await ask('DELETE', `${base}/answer/${about}`)
              write({ ...round, last: undefined })
              refresh()
              go(last.href)
            }, t('Taken back.'))
        : undefined,
  }
}
