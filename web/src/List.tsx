// Lists and what stands on a page about one thing: rows with a state, labels and counts; comments; and the box that asks.
import { type ReactNode } from 'react'
import { useData, type Change, type Feature, type Hold, type Input, type Work } from './api'
import { ago, many, t } from './i18n'
import { held, need, theirs } from './need'
import { inline } from './md'
import { Num, PriorityMark, STAGE, STAGE_SAYS, useHere, useMinute } from './parts'
import { plain } from './plain'
import { isAlert, place, useQueue } from './queue'
import { Link } from './router'
import { hueOf, type Hue } from './ui/Chip'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'

export function Box({
  icon,
  hue,
  title,
  count,
  action,
  children,
  none,
}: {
  /** With a colour, its head is tinted and its icon stands on a tile. */
  icon?: IconName
  hue?: Hue
  title: ReactNode
  count?: number
  action?: ReactNode
  children?: ReactNode
  /** What it says when there is nothing in it. */
  none?: ReactNode
}) {
  return (
    <section className="panel overflow-hidden">
      <header
        data-hue={hue}
        className={`panel-head ${hue ? 'bg-[color-mix(in_oklab,var(--hue-solid)_7%,var(--ot-surface))]!' : ''}`}
      >
        {icon && (
          <span className="grid size-7 place-items-center rounded-control bg-hue-soft text-hue-solid">
            <Icon name={icon} />
          </span>
        )}
        <h2 className="font-semibold text-strong">{title}</h2>
        <Num n={count} />
        {action && <div className="ms-auto flex flex-wrap items-center gap-2">{action}</div>}
      </header>
      {none ? <p className="px-4 py-4 text-body text-muted">{none}</p> : <ul>{children}</ul>}
    </section>
  )
}

export const Label = ({ children, hue }: { children: string; hue?: Hue }) => (
  <span
    data-hue={hue ?? hueOf(children)}
    className="inline-block max-w-48 truncate rounded-full border border-hue-solid/35 bg-hue-soft px-1.5 align-middle text-hint whitespace-nowrap text-hue"
  >
    {children}
  </span>
)

/** The parts of the product something is about: the areas of its features, or the features while they have none. */
export function useAreas(): (features: string[]) => string[] {
  const { project } = useHere()
  const { data } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const of = new Map(data?.map((f) => [f.slug, f.area]))
  return (features) => (data ? [...new Set(features.filter(Boolean).map((f) => of.get(f) || f))] : [])
}

/** The sign of where a change stands: its stage, or what is said apart from it. */
export function signOf(c: Pick<Change, 'stage'> & Partial<Pick<Change, 'left' | 'work'>>): {
  name: string
  says: string
  icon: IconName
  hue: Hue
} {
  if (held(c))
    return {
      name: 'Built and waiting',
      says: 'Built, waiting: it goes on once what it waits for is there',
      icon: 'hourglass',
      hue: 'teal',
    }
  if (c.left)
    return { name: 'Unfinished', says: 'Unfinished: begun, and nobody is on it', icon: 'circle-dashed', hue: 'yellow' }
  return { ...STAGE[c.stage], says: STAGE_SAYS[c.stage] }
}

export function StageIcon({ of }: { of: Parameters<typeof signOf>[0] }) {
  const s = signOf(of)
  const says = t(s.says)
  return (
    <span data-hue={s.hue} data-tip={says} className="z-raised mt-[3px] shrink-0 text-hue-solid">
      <Icon name={s.icon} label={says} />
    </span>
  )
}

/** Whether someone is at work: “now” only with a sign of the last minutes, otherwise when the last one was. */
export function Sign({ of: w }: { of: Work }) {
  useMinute()
  return Date.now() / 1000 - w.beat < 10 * 60 ? (
    <span className="inline-flex items-center gap-1.5 font-medium text-success">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
      {t('at work now')}
    </span>
  ) : (
    <span className={w.quiet ? 'text-warning' : 'text-muted'}>{t('last sign {time}', { time: ago(w.beat) })}</span>
  )
}

/** That an agent takes it in its turn, and which. */
const Spot = ({ n }: { n: number }) => (
  <span data-tip={t('Waits for an agent')}>
    <Icon name="bot" size="xs" className="me-1 inline align-[-1px] text-info" />
    {place(n)}
  </span>
)

/** Why something built waits, in a few words. */
export const whyHeld = (h: Hold) =>
  ({
    branch: t('the branch is closed'),
    pull: t('for pull request #{n}', { n: h.pull.split('/').at(-1)! }),
    person: t('for you'),
    other: h.note,
  })[h.why]

/** Where a change stands, in a few words. */
export function Standing({ of: c }: { of: Change }) {
  const { project } = useHere()
  const { find } = useQueue()
  useMinute()
  const wait = held(c)
  if (wait)
    return (
      <>
        <span className="text-default">{c.work!.who}</span>,{' '}
        {t('built {time}, waits: {why}', { time: ago(wait.since), why: whyHeld(wait) })}
      </>
    )
  if (c.work && !c.work.hold)
    return (
      <>
        <span className="text-default">{c.work.who}</span>, <Sign of={c.work} />
      </>
    )
  const n = need(c, project)
  const line = find(c.ref)
  if (line && c.waiting) return <Spot n={line.place} />
  if (n === 'try')
    return (
      <span className="text-warning">
        {c.asks?.length
          ? many('one thing for you to try|{n} things for you to try', c.asks.length)
          : t('out, to be tried')}
      </span>
    )
  if (line && project.starts && !line.waits.length && ['start', 'agents', 'unclear'].includes(n))
    return <Spot n={line.place} />
  if (n === 'merge') return t('built, the agents merge it')
  if (c.work?.hold) return t('built, and what it waited for is there')
  if (c.left) return t('begun, and nobody is on it')
  if (c.waits.length && c.stage !== 'shipped') return t('waits for {refs}', { refs: c.waits.join(', ') })
  if (c.stage === 'shipped') return c.shipped ? t('released {time}', { time: ago(c.shipped) }) : t('released')
  return {
    proposed: t('proposed {time} by {who}', { time: ago(c.created), who: c.by }),
    backlog: t('in the backlog'),
    next: t('ready for an agent'),
    building: t('being built'),
    review:
      n === 'look'
        ? t('built, its pull request waits for you')
        : n === 'agents'
          ? many(
              'nothing for you, one task left for the agents|nothing for you, {n} tasks left for the agents',
              theirs(c),
            )
          : n === 'unclear'
            ? t('the steps for its tries are missing')
            : t('built, nothing left to do'),
    release: t('ready, waits for the release'),
    dropped: t('dropped'),
  }[c.stage]
}

/** How far something is, as a small ring. */
export function Ring({ part }: { part: number }) {
  const round = 2 * Math.PI * 6
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2.5" className="stroke-stat-track" />
      {part > 0 && (
        <circle
          cx="8"
          cy="8"
          r="6"
          fill="none"
          strokeWidth="2.5"
          strokeDasharray={`${round * part} ${round}`}
          className="stroke-accent"
        />
      )}
    </svg>
  )
}

export function Tally({ done, all }: { done: number; all: number }) {
  if (!all) return null
  return (
    <span
      className="inline-flex items-center gap-1.5 text-meta whitespace-nowrap text-muted tabular-nums"
      data-tip={t('{done} of {all} tasks done', { done, all })}
    >
      <Ring part={done / all} />
      {done}/{all}
    </span>
  )
}

function Shape({
  icon,
  href,
  title,
  labels,
  sub,
  lead,
  children,
}: {
  icon: ReactNode
  href: string
  title: string
  labels?: ReactNode
  sub: ReactNode
  lead?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="relative flex items-start gap-3 px-4 py-2.5 hover:bg-hover">
      {lead}
      {icon}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <Link
            href={href}
            className="text-body font-semibold text-strong wrap-anywhere after:absolute after:inset-0 hover:text-accent"
          >
            {title}
          </Link>
          {labels}
        </p>
        <p className="mt-px text-meta text-muted wrap-anywhere">{sub}</p>
      </div>
      {children && <div className="z-raised flex items-start gap-3">{children}</div>}
    </div>
  )
}

/** A change as a row of a list. */
export function Row({ change: c, lead, children }: { change: Change; lead?: ReactNode; children?: ReactNode }) {
  const { project } = useHere()
  const areas = useAreas()
  return (
    <Shape
      lead={lead}
      icon={<StageIcon of={c} />}
      href={`/${project.slug}/changes/${c.ref}`}
      title={c.title}
      labels={
        <>
          {areas(c.features)
            .slice(0, 3)
            .map((a) => (
              <Label key={a}>{a}</Label>
            ))}
        </>
      }
      sub={
        <>
          {c.ref} <Standing of={c} />
        </>
      }
    >
      <Marks c={c} />
      {children}
    </Shape>
  )
}

/** What there is to say about a change in signs, each always in its own place: priority, tasks, pull requests, who. */
function Marks({ c }: { c: Change }) {
  const pulls = c.links.filter((l) => l.kind === 'pr')
  const open = pulls.some((l) => l.state === 'open')
  const merged = !open && pulls.some((l) => l.state === 'merged')
  const who = c.work
    ? { name: c.work.who, kind: 'agent' }
    : c.stage === 'proposed'
      ? { name: c.by, kind: c.byKind }
      : null
  return (
    <span className="z-raised grid h-5.5 shrink-0 grid-cols-[1.125rem_3.5rem_2rem_1.25rem] items-center gap-x-4 text-meta text-muted tabular-nums max-md:grid-cols-[3.25rem]">
      <span className="flex justify-center max-md:hidden">
        {c.priority !== 'none' && <PriorityMark value={c.priority} />}
      </span>
      <span>{c.stage !== 'shipped' && <Tally done={c.done} all={c.tasks} />}</span>
      <span className="max-md:hidden">
        {pulls.length > 0 && (
          <span
            data-hue={merged ? 'violet' : open ? 'green' : 'slate'}
            className="inline-flex items-center gap-1.5"
            data-tip={
              many('One pull request|{n} pull requests', pulls.length) +
              (open ? ', ' + t('open') : merged ? ', ' + t('merged') : '')
            }
          >
            <Icon name="git-pull-request" className="text-hue-solid" />
            {pulls.length}
          </span>
        )}
      </span>
      <span
        className="max-md:hidden"
        data-tip={
          who &&
          t(c.work?.hold ? '{name} built it' : c.work ? '{name} is on it' : 'Proposed by {name}', { name: who.name })
        }
      >
        {who && <Face {...who} />}
      </span>
    </span>
  )
}

export const isPull = (url: string) => /[/]pull[/]/.test(url)

/** An idea or feedback as a row of a list. */
/** Says that a list has only the entries with one tag, and shows all of them again. */
export const OnlyTag = ({ tag, href }: { tag: string; href: string }) => (
  <p className="mb-3 flex items-center gap-2 text-body text-muted">
    {t('Only with the tag')} <Label>{tag}</Label>
    <Link href={href} className="text-accent hover:underline">
      {t('Show all')}
    </Link>
  </p>
)

export function InputRow({
  input: i,
  lead,
  queued,
  children,
}: {
  input: Input
  lead?: ReactNode
  /** It stands in the queue already, which need not be said again. */
  queued?: boolean
  children?: ReactNode
}) {
  const { find } = useQueue()
  const { project } = useHere()
  const areas = useAreas()
  const number = /\/(?:pull|issues)\/(\d+)/.exec(i.source)?.[1]
  const closed = i.state !== 'new'
  const line = find(i.ref)
  const alert = isAlert(i)
  return (
    <Shape
      lead={lead}
      icon={
        <span
          data-hue={closed || alert ? 'slate' : i.kind === 'idea' ? 'yellow' : 'cyan'}
          data-tip={t(alert ? 'Automatic alert' : i.kind === 'idea' ? 'An idea' : 'Feedback from someone who uses it')}
          className="z-raised mt-[3px] text-hue-solid"
        >
          <Icon name={alert ? 'bell' : i.kind === 'idea' ? 'lightbulb' : 'message-square'} />
        </span>
      }
      href={`/${project.slug}/inbox/${i.ref}`}
      title={plain(i.text).title}
      labels={
        <>
          {areas([i.feature]).map((a) => (
            <Label key={a}>{a}</Label>
          ))}
          {i.tags.map((x) => (
            <Link
              key={x}
              href={`/${project.slug}/${i.kind === 'feedback' ? 'feedback' : 'inbox'}?tag=${encodeURIComponent(x)}`}
              data-tip={t('Only {tag}', { tag: x })}
              className="z-raised inline-flex hover:underline"
            >
              <Label>{x}</Label>
            </Link>
          ))}
          {line && !queued && <Label hue="blue">{place(line.place)}</Label>}
          {!closed && !line && i.notes.at(-1)?.byKind === 'agent' && !i.notes.at(-1)!.calm && (
            <Label hue="orange">{t('Answered')}</Label>
          )}
          {i.held && <Label hue="orange">{t('Held')}</Label>}
          {children}
        </>
      }
      sub={
        <>
          {number ? `#${number}` : i.ref} {t('by {who}, {time}', { who: i.by, time: ago(i.created) })}
          {i.changes.length > 0 && `. ${t('Became')} ${i.changes.join(', ')}`}
          {i.outcome && `. ${i.outcome}`}
        </>
      }
    >
      {i.notes.length > 0 && (
        <span
          data-tip={many('One comment|{n} comments', i.notes.length)}
          className="inline-flex h-5.5 items-center gap-1.5 text-meta text-muted tabular-nums"
        >
          <Icon name="message-square" />
          {i.notes.length}
        </span>
      )}
    </Shape>
  )
}

// ---- A page about one thing

export function State({ name, icon, hue }: { name: string; icon: IconName; hue: Hue }) {
  return (
    <span
      data-hue={hue}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-hue-solid/50 bg-hue-soft px-2.5 text-meta font-semibold text-hue"
    >
      <Icon name={icon} />
      {name}
    </span>
  )
}

/** Its name in large with its number, where it stands, and what can be done with it. */
export function Head({
  title,
  number,
  state,
  actions,
  children,
}: {
  title: string
  number: string
  state: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="mb-3">
      <div className="flex items-start gap-4 max-sm:flex-col max-sm:gap-2">
        <h1 className="min-w-0 flex-1 text-display max-sm:text-h1 text-strong wrap-anywhere">
          {title} <span className="font-normal text-muted">{number}</span>
        </h1>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-body text-muted">
        {state}
        {children}
      </div>
    </header>
  )
}

/** The text in the wide column, the facts beside it. */
export function Sheet({
  facts,
  wide = [],
  children,
}: {
  facts: ([string, ReactNode] | false | null | undefined)[]
  /** Those that need room, with a button that adds to each; they stand beside the others. */
  wide?: { name: string; action?: ReactNode; value: ReactNode }[]
  children: ReactNode
}) {
  const some = facts.filter((f) => !!f)
  const fact = (name: string, value: ReactNode, action?: ReactNode) => (
    <div key={name} className="min-w-0">
      <dt className="mb-1 flex min-h-5 items-center gap-1 text-meta font-semibold text-muted">
        {name}
        {action}
      </dt>
      <dd className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-body wrap-anywhere">{value}</dd>
    </div>
  )
  const lists = wide.length > 0
  return (
    <div className="grid grid-cols-1 gap-4">
      {children}
      <div
        className={`mt-2 border-t border-default pt-5 ${lists ? 'grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-3' : ''}`}
      >
        {some.length > 0 && (
          <dl className={lists ? 'grid content-start gap-5' : 'grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3'}>
            {some.map((f) => fact(f[0], f[1]))}
          </dl>
        )}
        {lists && (
          <dl className={`grid min-w-0 content-start gap-5 ${some.length ? 'sm:col-span-2' : 'sm:col-span-3'}`}>
            {wide.map((f) => fact(f.name, f.value, f.action))}
          </dl>
        )}
      </div>
    </div>
  )
}

export interface Check {
  tone: 'good' | 'warn' | 'bad' | 'open'
  title: ReactNode
  said?: ReactNode
}
export const TONE: Record<Check['tone'], [IconName, string]> = {
  good: ['circle-check', 'text-success'],
  warn: ['triangle-alert', 'text-warning'],
  bad: ['circle-slash', 'text-danger'],
  open: ['circle-dashed', 'text-muted'],
}

/** Where it stands, what speaks for it and against it, and what to do now. */
export function Verdict({
  title,
  said,
  hue = 'slate',
  checks = [],
  children,
  foot,
}: {
  title: ReactNode
  said?: ReactNode
  hue?: Hue
  checks?: (Check | false | null | undefined | '' | 0)[]
  children?: ReactNode
  foot?: ReactNode
}) {
  return (
    <section data-hue={hue} className="overflow-hidden rounded-card border border-hue-solid/50 bg-surface">
      <div className="px-4 py-3">
        <h2 className="text-title text-strong wrap-anywhere">{title}</h2>
        {said && <div className="mt-0.5 max-w-3xl text-body text-muted wrap-anywhere">{said}</div>}
      </div>
      {checks.some(Boolean) && (
        <ul>
          {checks.map(
            (c, n) =>
              c && (
                <li key={n} className="flex gap-2.5 border-t border-soft px-4 py-2.5">
                  <Icon name={TONE[c.tone][0]} className={`mt-[3px] ${TONE[c.tone][1]}`} />
                  <div className="min-w-0">
                    <p className="text-body font-medium text-strong">{c.title}</p>
                    {c.said && <div className="text-meta text-muted wrap-anywhere">{c.said}</div>}
                  </div>
                </li>
              ),
          )}
        </ul>
      )}
      {children}
      {foot && <div className="border-t border-default bg-raised px-4 py-2.5">{foot}</div>}
    </section>
  )
}

/** The tasks around where someone at work is; the one they are at breathes for as long as they give a sign. */
export function Doing({ change: c }: { change: Change }) {
  const at = c.steps?.findIndex((s) => !s.done) ?? -1
  if (!c.work || c.work.hold || !c.steps?.length) return null
  return (
    <ol data-hue="violet" className="panel">
      {c.steps.map((s, n) => (
        <li
          key={n}
          className={`flex min-h-11 items-center gap-3 border-t border-soft px-4 py-2 text-body first:border-0 ${n === at ? 'font-medium text-strong' : 'text-muted'}`}
        >
          <span className="grid size-4 shrink-0 place-items-center text-hue-solid">
            {s.done ? (
              <Icon name="check" label={t('Done')} />
            ) : (
              <span
                className={`size-2 rounded-full ${n === at && !c.work!.quiet ? 'pulse-dot bg-hue-solid' : 'border border-input'}`}
              />
            )}
          </span>
          <span className="line-clamp-2 min-w-0 wrap-anywhere">{inline(s.text)}</span>
        </li>
      ))}
    </ol>
  )
}

/** What a page is about: its name with its number, and one sentence. */
export const Title = ({ name, number, children }: { name: string; number: string; children?: ReactNode }) => (
  <header className="grid gap-2">
    <h1 className="text-display max-sm:text-h1 text-strong wrap-anywhere">
      {name} <span className="font-normal text-muted">{number}</span>
    </h1>
    {children && <div className="text-prose text-muted wrap-anywhere">{children}</div>}
  </header>
)
