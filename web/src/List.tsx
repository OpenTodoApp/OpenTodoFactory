// Lists and what stands on a page about one thing: rows with a state, labels and counts; comments; and the box that asks.
import { useState, type ReactNode } from 'react'
import { useData, type Change, type Feature, type Input, type Stage } from './api'
import { ago, t } from './i18n'
import { inline } from './md'
import { Ago, Num, PriorityMark, STAGE, useHere, Who } from './parts'
import { plain } from './plain'
import { Link } from './router'
import { Button } from './ui/Button'
import { hueOf, type Hue } from './ui/Chip'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'

export function Box({
  title,
  count,
  action,
  children,
  none,
}: {
  title: ReactNode
  count?: number
  action?: ReactNode
  children?: ReactNode
  /** What it says when there is nothing in it. */
  none?: ReactNode
}) {
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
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

export function StageIcon({ stage, left }: { stage: Stage; left?: boolean }) {
  const s = left ? { name: 'Unfinished', hue: 'yellow', icon: 'circle-dashed' as const } : STAGE[stage]
  return (
    <span data-hue={s.hue} data-tip={t(s.name)} className="mt-[3px] shrink-0 text-hue-solid">
      <Icon name={s.icon} label={t(s.name)} />
    </span>
  )
}

/** Where a change stands, in a few words. */
export function Standing({ of: c }: { of: Change }) {
  if (c.work)
    return (
      <>
        <span className="text-default">{c.work.who}</span>,{' '}
        <span className={c.work.quiet ? 'text-warning' : ''}>{t('last sign {time}', { time: ago(c.work.beat) })}</span>
      </>
    )
  if (c.left) return t('begun, and nobody is on it')
  if (c.waits.length && c.stage !== 'shipped') return t('waits for {refs}', { refs: c.waits.join(', ') })
  if (c.stage === 'shipped')
    return c.trial ? (
      <span className="text-warning">{t('out, to be tried')}</span>
    ) : c.shipped ? (
      t('released {time}', { time: ago(c.shipped) })
    ) : (
      t('released')
    )
  return {
    proposed: t('proposed {time} by {who}', { time: ago(c.created), who: c.by }),
    backlog: t('in the backlog'),
    next: t('ready for an agent'),
    building: t('being built'),
    review: t('built, waits for your check'),
    release: t('ready, waits for the release'),
    dropped: t('dropped'),
  }[c.stage]
}

export function Tally({ done, all }: { done: number; all: number }) {
  if (!all) return null
  return (
    <span
      className="inline-flex items-center gap-1 text-meta whitespace-nowrap text-muted tabular-nums"
      data-tip={t('{done} of {all} tasks done', { done, all })}
    >
      <Icon name="list-checks" />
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
    <div className="flex items-start gap-2.5 px-4 py-2 hover:bg-hover">
      {lead}
      {icon}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <Link href={href} className="text-body font-semibold text-strong wrap-anywhere hover:text-accent">
            {title}
          </Link>
          {labels}
        </p>
        <p className="mt-px text-meta text-muted wrap-anywhere">{sub}</p>
      </div>
      {children}
    </div>
  )
}

/** A change as a row of a list. */
export function Row({ change: c, lead, children }: { change: Change; lead?: ReactNode; children?: ReactNode }) {
  const { project } = useHere()
  const areas = useAreas()
  const pulls = c.links.filter((l) => l.kind === 'pr').length
  const who = c.work
    ? { name: c.work.who, kind: 'agent' }
    : c.stage === 'proposed'
      ? { name: c.by, kind: c.byKind }
      : null
  return (
    <Shape
      lead={lead}
      icon={<StageIcon stage={c.stage} left={c.left} />}
      href={`/${project.slug}/changes/${c.ref}`}
      title={c.title}
      labels={
        <>
          {areas(c.features)
            .slice(0, 3)
            .map((a) => (
              <Label key={a}>{a}</Label>
            ))}
          {c.priority !== 'none' && <PriorityMark value={c.priority} />}
        </>
      }
      sub={
        <>
          {c.ref} <Standing of={c} />
        </>
      }
    >
      <span className="flex h-5.5 shrink-0 items-center gap-3">
        {c.stage !== 'shipped' && <Tally done={c.done} all={c.tasks} />}
        <span className="flex w-8 items-center gap-1 text-meta text-muted tabular-nums max-md:hidden">
          {pulls > 0 && (
            <span className="inline-flex items-center gap-1" data-tip={t('Pull requests')}>
              <Icon name="git-pull-request" />
              {pulls}
            </span>
          )}
        </span>
        <span className="w-5 max-md:hidden" data-tip={who?.name}>
          {who && <Face {...who} />}
        </span>
      </span>
      {children}
    </Shape>
  )
}

export const isPull = (url: string) => /[/]pull[/]/.test(url)

/** An idea or feedback as a row of a list. */
export function InputRow({ input: i, children }: { input: Input; children?: ReactNode }) {
  const { project } = useHere()
  const areas = useAreas()
  const number = /\/(?:pull|issues)\/(\d+)/.exec(i.source)?.[1]
  const closed = i.state !== 'new'
  return (
    <Shape
      icon={
        <span data-hue={closed ? 'slate' : i.kind === 'idea' ? 'yellow' : 'cyan'} className="mt-[3px] text-hue-solid">
          <Icon name={i.kind === 'idea' ? 'lightbulb' : 'message-square'} />
        </span>
      }
      href={`/${project.slug}/inbox/${i.ref}`}
      title={plain(i.text).title}
      labels={
        <>
          {areas([i.feature]).map((a) => (
            <Label key={a}>{a}</Label>
          ))}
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
        <span className="inline-flex h-5.5 items-center gap-1 text-meta text-muted tabular-nums">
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
        <h1 className="min-w-0 flex-1 text-h1 font-semibold text-strong wrap-anywhere">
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
  children,
}: {
  facts: ([string, ReactNode] | false | null | undefined)[]
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="grid min-w-0 grid-cols-1 gap-4">{children}</div>
      <dl className="min-w-0">
        {facts.map(
          (f) =>
            f && (
              <div key={f[0]} className="border-t border-soft py-3 first:border-0 lg:first:pt-0">
                <dt className="mb-1 text-meta font-semibold text-muted">{f[0]}</dt>
                <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body wrap-anywhere">{f[1]}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  )
}

/** Something someone wrote. */
export function Comment({
  by,
  kind,
  at,
  said,
  children,
}: {
  by: string
  kind: string
  at: number
  said?: string
  children: ReactNode
}) {
  return (
    <article className="panel overflow-hidden">
      <header className="panel-head min-h-9! gap-x-1.5 text-muted">
        <span className="font-medium text-strong">
          <Who name={by} kind={kind} />
        </span>
        {said}
        <Ago at={at} />
      </header>
      <div className="grid grid-cols-1 gap-4 px-4 py-3.5">{children}</div>
    </article>
  )
}

export interface Check {
  tone: 'good' | 'warn' | 'bad' | 'open'
  title: ReactNode
  said?: ReactNode
}
const TONE: Record<Check['tone'], [IconName, string]> = {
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

/** A field to answer in one's own words, always there. */
export function Talk({
  label,
  hint,
  send,
}: {
  label: string
  hint?: string
  send: (text: string) => Promise<unknown>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    if ((await send(text)) !== undefined) setText('')
    setBusy(false)
  }
  return (
    <form
      className="grid grid-cols-1 gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void go()
      }}
    >
      <label htmlFor="talk" className="text-body font-semibold text-strong">
        {label}
      </label>
      <textarea
        id="talk"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void go()}
        className="ui-input field-sizing-content max-h-[50dvh] min-h-20"
      />
      <div className="flex items-start gap-4">
        <p className="flex-1 text-meta text-muted">{hint}</p>
        <Button type="submit" disabled={!text.trim() || busy}>
          {t('Comment')}
        </Button>
      </div>
    </form>
  )
}

/** Someone at work: on what, how far, and the tasks around where they are. */
export function AtWork({ change: c, title = true, asks }: { change: Change; title?: boolean; asks?: ReactNode }) {
  const w = c.work!
  const { project } = useHere()
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <span className="min-w-0 font-semibold text-strong">
          <Who name={w.who} kind="agent" />
        </span>
        <span className={w.quiet ? 'text-warning' : 'text-muted'}>{t('last sign {time}', { time: ago(w.beat) })}</span>
        <span className="ms-auto flex items-center gap-3">
          {c.tasks > 0 && (
            <span aria-hidden="true" className="h-1.5 w-24 overflow-hidden rounded-full bg-stat-track">
              <span className="block h-full bg-accent" style={{ width: `${(100 * c.done) / c.tasks}%` }} />
            </span>
          )}
          <Tally done={c.done} all={c.tasks} />
        </span>
      </header>
      {title && (
        <p className="border-b border-soft px-4 py-2.5">
          <Link
            href={`/${project.slug}/changes/${c.ref}`}
            className="text-body font-semibold text-strong hover:text-accent"
          >
            {c.title}
          </Link>
          <span className="block text-meta text-muted">{inline(c.summary || c.gist)}</span>
        </p>
      )}
      {asks}
      {!!c.steps?.length && (
        <ol>
          {c.steps.map((s, n) => (
            <li key={n} className="flex gap-2.5 border-t border-soft px-4 py-2 text-body first:border-0">
              <Icon
                name={s.done ? 'circle-check' : 'circle-dashed'}
                className={`mt-[3px] ${s.done ? 'text-success' : 'text-muted'}`}
              />
              <span className={`line-clamp-2 min-w-0 ${s.done ? 'text-muted' : 'text-default'}`}>{inline(s.text)}</span>
            </li>
          ))}
        </ol>
      )}
      {w.note && (
        <details className="group border-t border-soft px-4 py-2 text-body text-muted">
          <summary className="flex cursor-pointer list-none items-center gap-2 hover:text-default">
            <Icon name="chevron-right" size="xs" className="mx-0.5 transition-transform group-open:rotate-90" />
            {t('Last word from the agent')}
          </summary>
          <p className="ms-6 mt-1 wrap-anywhere">{inline(w.note)}</p>
        </details>
      )}
    </section>
  )
}
