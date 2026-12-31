// The line of the factory: the five places from what came in to what was released. On Home with how much stands at each,
// on a change with how far it got, and in small in the list of what happened.
import type { ReactNode } from 'react'
import { useData, type Change, type Flow, type FullChange, type Input, type Stage, type Trace } from './api'
import { ago, many, t } from './i18n'
import { signOf } from './List'
import { held } from './need'
import { STAGE, useHere, useMinute } from './parts'
import { plain } from './plain'
import { Link } from './router'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

export const PLACES: { name: string; icon: IconName; hue: Hue }[] = [
  { name: 'Came in', icon: 'message-square', hue: 'violet' },
  { name: 'Accepted', icon: 'check', hue: 'blue' },
  { name: 'Being built', icon: STAGE.building.icon, hue: STAGE.building.hue },
  { name: 'In review', icon: STAGE.review.icon, hue: STAGE.review.hue },
  { name: 'Released', icon: 'rocket', hue: STAGE.shipped.hue },
]
const AT: Record<Stage, number> = {
  proposed: 0,
  backlog: 1,
  next: 1,
  building: 2,
  review: 3,
  release: 3,
  shipped: 4,
  dropped: 0,
}

/** The place where something stands: an idea or feedback has no stage. */
export const placeOf = (stage: Stage | '') => (stage ? AT[stage] : 0)

/** How much of the place it stands at is behind it, from 0 to 1. */
const part = (c: Pick<Change, 'stage' | 'done' | 'tasks'>) =>
  c.stage === 'release' ? 1 : c.stage === 'building' && c.tasks ? c.done / c.tasks : 0

const Bar = ({ full }: { full: number }) => (
  <span
    aria-hidden="true"
    className="absolute top-[17px] right-2 left-11 h-0.5 overflow-hidden rounded-full bg-stat-track"
  >
    <span className="block h-full rounded-full bg-hue-solid" style={{ width: `${full * 100}%` }} />
  </span>
)

function Station({ n, full, look, children }: { n: number; full: number; look: string; children: ReactNode }) {
  return (
    <li data-hue={PLACES[n].hue} className="relative min-w-0 pe-4 max-sm:pe-0">
      {n < PLACES.length - 1 && <Bar full={full} />}
      <span className={`grid size-9 place-items-center rounded-full ${look}`}>
        <Icon name={PLACES[n].icon} size="md" />
      </span>
      {children}
    </li>
  )
}

const midnight = () => new Date().setHours(0, 0, 0, 0) / 1000

/** Home: how much stands at each place and the newest of it; what came in and went out, of today. */
export function HomeLine({ open }: { open: Change[] }) {
  const { project } = useHere()
  const { data: flow } = useData<Flow>(`/projects/${project.slug}/flow?since=${midnight()}`)
  if (!flow) return null
  const at = (stage: Stage) => open.filter((c) => c.stage === stage && !c.left && !held(c))
  const newest = (all: Change[]) => all.toSorted((a, b) => b.updated - a.updated)[0]?.title
  const to = (stage: string) => `/${project.slug}/pipeline?stage=${stage}`
  const [next, building, review] = [at('next'), at('building'), at('review')]
  const left = open.filter((c) => c.left)
  const wait = open.filter(held).length
  const [later, ready] = [at('backlog').length, at('release').length]
  const places: { n: number; name: string; of?: string; href: string; also?: ([string, string] | false)[] }[] = [
    {
      n: flow.came,
      name: many('Came in today|Came in today', flow.came),
      of: flow.newest && plain(flow.newest).title,
      href: `/${project.slug}/activity`,
    },
    {
      n: next.length,
      name: many('Accepted|Accepted', next.length),
      of: next[0]?.title, // the first to be taken
      href: to('next'),
      also: [later > 0 && [t('{n} for later', { n: later }), to('backlog')]],
    },
    {
      n: building.length + left.length,
      name: t('Being built'),
      of: newest(building) ?? newest(left),
      href: to('building'),
      also: [
        wait > 0 && [many('{n} built, waiting|{n} built, waiting', wait), to('waiting')],
        left.length > 0 && [many('{n} with nobody on it|{n} with nobody on them', left.length), to('left')],
      ],
    },
    {
      n: review.length,
      name: t('In review'),
      of: newest(review),
      href: to('review'),
      also: [ready > 0 && [many('{n} ready to go out|{n} ready to go out', ready), to('release')]],
    },
    { n: flow.out, name: many('Released today|Released today', flow.out), of: flow.shipped, href: to('shipped') },
  ]
  return (
    <section aria-label={t('The line')} className="panel px-5 pt-5 pb-4 max-sm:px-4">
      <ol className="grid grid-cols-5">
        {places.map((p, n) => (
          <Station key={n} n={n} full={0} look={p.n ? 'bg-hue-soft text-hue-solid' : 'bg-sunken text-faint'}>
            <Link href={p.href} className="group mt-2 block max-sm:pe-2 after:absolute after:inset-0" data-tip={p.name}>
              <span className="flex items-baseline gap-x-2 max-sm:flex-col">
                <span className={`text-h1 tabular-nums ${p.n ? 'text-strong' : 'text-muted'}`}>{p.n}</span>
                <span className="text-body text-muted group-hover:text-accent max-sm:text-hint">{p.name}</span>
              </span>
              {p.of && (
                <span className="mt-1 line-clamp-2 text-meta text-default wrap-anywhere max-sm:hidden">{p.of}</span>
              )}
            </Link>
            {p.also?.map(
              (a) =>
                a && (
                  <Link
                    key={a[1]}
                    href={a[1]}
                    className="relative z-raised mt-1 block w-fit text-meta text-muted hover:text-accent hover:underline max-sm:hidden"
                  >
                    {a[0]}
                  </Link>
                ),
            )}
          </Station>
        ))}
      </ol>
    </section>
  )
}

const short = (name: string) => name.replace(/ \([^)]*\)$/, '')

/** A change: how far it got, who took it through each place and when. */
export function ChangeLine({ c }: { c: FullChange }) {
  useMinute()
  const { project } = useHere()
  const { data } = useData<Trace>(`/projects/${project.slug}/trace/${encodeURIComponent(c.ref)}`)
  if (c.stage === 'dropped') return null
  const now = placeOf(c.stage)
  const events = data?.changes[0]?.events ?? []
  const said = data?.inputs.toSorted((a, b) => a.created - b.created)[0]
  const last = (fits: (verb: string, note: string) => boolean) => {
    const e = events.findLast((x) => fits(x.verb, x.note))
    return e && { by: e.by, at: e.at }
  }
  const took = [
    said ? { by: said.by, at: said.created } : { by: c.by, at: c.created },
    last((v, to) => v === 'accepted' || (v === 'moved' && to === 'next')),
    last((v) => v === 'started') ?? last((v, to) => v === 'moved' && to === 'building'),
    last((v, to) => v === 'moved' && to === 'review'),
    last((v) => v === 'shipped') ?? (c.shipped ? { by: '', at: c.shipped } : undefined),
  ]
  return (
    <Far
      now={now}
      took={took}
      full={part(c)}
      name={c.left || held(c) ? t(signOf(c).name) : c.stage === 'release' ? t('Ready to go out') : undefined}
      count={c.stage === 'building' && c.tasks > 0 ? `${c.done}/${c.tasks}` : undefined}
    />
  )
}

/** An idea or feedback: where it came in, or how far the first of what was made of it is. */
export function InputLine({ i, made }: { i: Input; made: Pick<Change, 'stage'>[] }) {
  useMinute()
  const on = made.filter((c) => c.stage !== 'dropped').map((c) => placeOf(c.stage))
  return <Far now={Math.max(0, ...on)} took={[{ by: i.by, at: i.created }]} />
}

/** The five places on one row, filled as far as it is; who and when show when one points at a place. */
function Far({
  now,
  took,
  full = 0,
  name,
  count,
}: {
  now: number
  took: ({ by: string; at: number } | false | undefined)[]
  /** How much of the place it stands at is done. */
  full?: number
  /** What the place it stands at is called instead. */
  name?: string
  count?: string
}) {
  return (
    <div className="@container">
      <ol aria-label={t('How far it is')} className="flex items-center gap-2 text-meta">
        {PLACES.map((p, n) => {
          const here = n === now
          const by = n <= now && took[n]
          const tip = [t(p.name), by && short(by.by), by && ago(by.at)].filter(Boolean).join(', ')
          return (
            <li
              key={p.name}
              data-hue={p.hue}
              data-tip={tip}
              aria-current={here ? 'step' : undefined}
              className={`flex items-center gap-2 whitespace-nowrap ${n < PLACES.length - 1 ? 'flex-1' : ''}`}
            >
              <span className={`flex items-center gap-1.5 ${n <= now ? 'text-hue-solid' : 'text-faint'}`}>
                <Icon name={p.icon} size="sm" />
                <span
                  className={
                    here ? 'font-semibold text-strong' : `@max-lg:sr-only ${n < now ? 'text-default' : 'text-muted'}`
                  }
                >
                  {(here && name) || t(p.name)}
                  {here && count && <span className="ms-1.5 font-normal text-muted tabular-nums">{count}</span>}
                </span>
              </span>
              {n < PLACES.length - 1 && (
                <span aria-hidden="true" className="h-0.5 min-w-2 flex-1 overflow-hidden rounded-full bg-stat-track">
                  <span
                    className="block h-full rounded-full bg-hue-solid"
                    style={{ width: `${(n < now ? 1 : here ? full : 0) * 100}%` }}
                  />
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** The line in small: five pieces, filled as far as it is. */
export function Road({ stage, of: c }: { stage: Stage | ''; of?: Change }) {
  const now = placeOf(stage)
  return (
    <span data-hue={PLACES[now].hue} aria-hidden="true" className="flex w-full gap-1">
      {PLACES.map((p, n) => {
        const full = n < now ? 1 : n > now ? 0 : stage === 'building' && c?.tasks ? Math.max(0.12, part(c)) : 1
        return (
          <span key={p.name} className="h-1.5 flex-1 overflow-hidden rounded-full bg-stat-track">
            <span className="block h-full rounded-full bg-hue-solid" style={{ width: `${full * 100}%` }} />
          </span>
        )
      })}
    </span>
  )
}
