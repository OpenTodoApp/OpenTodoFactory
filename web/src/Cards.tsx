// The team at work and the work itself, as cards and rows that Today, Team and the page of a change share.
import type { ReactNode } from 'react'
import type { Change, Decision, Input } from './api'
import { ago, t } from './i18n'
import { inline } from './md'
import { Ago, LinkMark, useHere, Who } from './parts'
import { Link } from './router'
import { Icon, type IconName } from './ui/Icon'

export function Ring({ done, all }: { done: number; all: number }) {
  if (!all) return null
  return (
    <svg
      viewBox="0 0 44 44"
      className="size-14 shrink-0"
      role="img"
      aria-label={t('{done} of {all} tasks done', { done, all })}
    >
      <circle cx="22" cy="22" r="18" fill="none" stroke="var(--ot-border)" strokeWidth="4" />
      {done > 0 && (
        <circle
          cx="22"
          cy="22"
          r="18"
          fill="none"
          stroke="var(--ot-accent-text)"
          strokeWidth="4"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${(100 * done) / all} 100`}
          transform="rotate(-90 22 22)"
        />
      )}
      <text x="22" y="25.6" textAnchor="middle" fontSize="10.5" fontWeight="620" fill="var(--ot-text-strong)">
        {done}/{all}
      </text>
    </svg>
  )
}

/** Someone at work: on what, how far, what they do now, and whether they wait for an answer. */
export function AgentCard({ change: c, asks, title = true }: { change: Change; asks?: Decision; title?: boolean }) {
  const { project } = useHere()
  const w = c.work!
  const done = c.steps?.filter((s) => s.done) ?? []
  const todo = c.steps?.filter((s) => !s.done) ?? []
  const state = asks
    ? t('Waits for your answer')
    : w.quiet
      ? t('Quiet since {time}', { time: ago(w.beat) })
      : t('At work, last sign {time}', { time: ago(w.beat) })
  return (
    <article className="panel p-5 sm:p-6">
      <div className="flex items-center gap-3.5">
        <span className="relative grid size-11 shrink-0 place-items-center rounded-[0.8rem] bg-accent-soft text-accent">
          <Icon name="bot" size="md" />
          <span
            aria-hidden="true"
            className={`absolute -right-1 -bottom-1 size-3.5 rounded-full border-3 border-(--ot-surface) ${asks || w.quiet ? 'bg-warning' : 'pulse-dot bg-success'}`}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-h3 text-strong">{w.who}</span>
          <span className={`block text-meta ${asks || w.quiet ? 'text-warning' : 'text-muted'}`}>{state}</span>
        </span>
        <Ring done={c.done} all={c.tasks} />
      </div>
      {title && (
        <>
          <Link
            href={`/${project.slug}/changes/${c.ref}`}
            className="mt-4 block text-title text-strong wrap-anywhere hover:underline"
          >
            {c.title}
          </Link>
          <p className="mt-0.5 line-clamp-2 text-body text-muted">{inline(c.summary || c.gist)}</p>
        </>
      )}
      {asks && (
        <Link
          href={`/${project.slug}/decisions/${asks.ref}`}
          className="mt-4 flex items-center gap-3 rounded-control bg-warning/10 px-4 py-3 text-body font-medium text-warning inset-ring inset-ring-warning/30 hover:bg-warning/15"
        >
          <span className="min-w-0 flex-1">{asks.question}</span>
          <Icon name="arrow-right" />
        </Link>
      )}
      {!!c.steps?.length && (
        <ol className="mt-4 grid grid-cols-1 gap-2.5 border-t border-soft pt-4 text-body">
          {done.map((s, n) => (
            <li key={n} className="flex gap-3 text-muted">
              <Icon name="check" className="mt-0.5 text-accent" />
              <span className="min-w-0 truncate">{inline(s.text)}</span>
            </li>
          ))}
          {todo.map((s, n) => (
            <li key={n} className={`flex gap-3 ${n ? 'text-muted' : 'font-medium text-strong'}`}>
              <span
                aria-hidden="true"
                className={`mt-1 size-4 shrink-0 rounded-full border-2 ${n ? 'scale-75 border-default' : `border-default border-t-(--ot-accent-text) ${w.quiet || asks ? '' : 'animate-spin motion-reduce:animate-none'}`}`}
              />
              <span className="min-w-0 truncate">{inline(s.text)}</span>
            </li>
          ))}
        </ol>
      )}
      {w.note && (
        <details className="group mt-3.5 text-body text-muted">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 hover:text-default">
            <Icon name="chevron-right" size="xs" className="transition-transform group-open:rotate-90" />
            {t('Last word from the agent')}
          </summary>
          <p className="mt-2 wrap-anywhere">{inline(w.note)}</p>
        </details>
      )}
    </article>
  )
}

/** Why something is in the line: who asked, or how pressing it is. */
export const Origin = ({ change: c }: { change: Change }) => {
  const issue = c.links.find((l) => l.kind === 'issue')
  if (issue) return <LinkMark link={issue} />
  if (c.inputs.length) return <span className="text-meta text-muted">{t('People asked')}</span>
  return null
}

/** One piece of work in a line: its place, what it gives, and what can be done with it. */
export function WorkRow({
  change: c,
  n,
  icon,
  children,
}: {
  change: Change
  n?: number
  icon?: IconName
  children?: ReactNode
}) {
  const { project } = useHere()
  return (
    <li className="flex items-center gap-4 border-t border-soft px-1 py-3.5 first:border-0">
      {n !== undefined && <span className="w-4 shrink-0 text-body text-muted tabular-nums">{n}</span>}
      {icon && (
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent">
          <Icon name={icon} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <Link
          href={`/${project.slug}/changes/${c.ref}`}
          className="block text-body font-medium text-strong hover:underline"
        >
          {c.title}
        </Link>
        <span className="line-clamp-2 text-body text-muted">{inline(c.summary || c.gist)}</span>
      </span>
      <span className="shrink-0 max-sm:hidden">
        <Origin change={c} />
      </span>
      {children}
    </li>
  )
}

/** How many people spoke up in each of the last eight weeks. */
export function Weeks({ of }: { of: Input[] }) {
  const week = 7 * 86400
  const now = Date.now() / 1000
  const n = Array.from({ length: 8 }, (_, k) => of.filter((i) => Math.floor((now - i.created) / week) === 7 - k).length)
  const most = Math.max(...n)
  if (!most) return null
  return (
    <span
      role="img"
      aria-label={t('{n} this week', { n: n[7] })}
      data-tip={t('{n} this week', { n: n[7] })}
      className="flex h-10 shrink-0 items-end gap-1"
    >
      {n.map((x, k) => (
        <span
          key={k}
          className={`w-2 rounded-full ${k === 7 ? 'bg-(--ot-accent-text)' : 'bg-stat-mid'}`}
          style={{ height: `${Math.max(12, (100 * x) / most)}%`, opacity: x ? 1 : 0.3 }}
        />
      ))}
    </span>
  )
}

/** What someone said, in their words. */
export function Quote({ i, children }: { i: Input; children?: ReactNode }) {
  const { project } = useHere()
  return (
    <Link href={`/${project.slug}/inbox/${i.ref}`} className="panel flex flex-col px-5 py-4">
      <span className="line-clamp-4 flex-1 text-prose text-default wrap-anywhere">{i.text}</span>
      <span className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta text-muted">
        <Who name={i.by} kind={i.byKind} />
        <Ago at={i.created} />
        {children}
      </span>
    </Link>
  )
}
