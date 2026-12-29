// The team of agents: who is on what, who waits, what can go out, and what to give out next.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Decision, type Ready } from '../api'
import { Deck, useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { ago, t } from '../i18n'
import { ChangeRow, Empty, Page, Progress, run, Section, TeamTabs, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { Button } from '../ui/Button'
import { Face } from '../ui/Face'
import { Icon } from '../ui/Icon'

export default function TeamPage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: open, error } = useData<Change[]>(base + '/changes')
  const { data: ready } = useData<Ready>(base + '/ready')
  const { data: trials } = useData<Change[]>(base + '/changes?stage=trial')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const [handing, setHanding] = useState<string[]>()
  const make = useMake()
  if (!open || !ready || !trials || !waiting)
    return (
      <Page title={t('Team')}>
        <Waiting error={error} />
      </Page>
    )
  const busy = open.filter((c) => c.work)
  const people = [...new Set(busy.map((c) => c.work!.who))]
  const review = open.filter((c) => c.stage === 'review')
  const release = open.filter((c) => c.stage === 'release')
  const next = ready.ready.slice(0, 3)
  const taken = new Set<string>()
  const together = ready.ready
    .filter((c) => {
      if (c.beside.length || c.features.some((f) => taken.has(f))) return false
      c.features.forEach((f) => taken.add(f))
      return true
    })
    .slice(0, 3)
  return (
    <Page
      title={t('Team')}
      actions={
        edit &&
        next.length > 0 && (
          <Button size="sm" variant="primary" onClick={() => setHanding(together.map((c) => c.ref))}>
            <Icon name="bot" />
            {t('Give out the next work')}
          </Button>
        )
      }
    >
      <TeamTabs at="now" />
      <div className="grid grid-cols-1 gap-9">
        {!people.length && (
          <Empty icon="bot" title={t('Nobody is at work')}>
            {next.length > 0 ? (
              <p>
                {t('Give the next changes to an agent. They touch different features, so several can work at once.')}
              </p>
            ) : (
              <p>{t('Nothing is ready to build.')}</p>
            )}
          </Empty>
        )}
        {people.length > 0 && (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {people.map((who) => {
              const mine = busy.filter((c) => c.work!.who === who)
              const asks = waiting.filter((d) => d.refs.some((r) => mine.some((c) => c.ref === r)))
              const quiet = mine.every((c) => c.work!.quiet)
              const last = Math.max(...mine.map((c) => c.work!.beat))
              return (
                <li key={who} className="rounded-popover border border-default bg-surface p-4">
                  <div className="flex items-center gap-2.5">
                    <Face name={who} kind="agent" />
                    <span className="min-w-0 flex-1 truncate text-h3 text-strong">{who}</span>
                    <State tone={asks.length ? 'warning' : quiet ? 'muted' : 'success'} live={!asks.length && !quiet}>
                      {asks.length
                        ? t('Waits for you')
                        : quiet
                          ? t('Quiet since {time}', { time: ago(last) })
                          : t('At work')}
                    </State>
                  </div>
                  {mine.slice(0, 4).map((c) => (
                    <div key={c.ref} className="mt-3">
                      <Link
                        href={`/${project.slug}/changes/${c.ref}`}
                        className="block truncate text-body font-medium text-default hover:underline"
                      >
                        {c.title}
                      </Link>
                      {c.work!.note && <p className="mt-0.5 line-clamp-2 text-body text-muted">{c.work!.note}</p>}
                      <span className="mt-1 block">
                        <Progress done={c.done} all={c.tasks} />
                      </span>
                    </div>
                  ))}
                  {asks.slice(0, 1).map((d) => (
                    <Link
                      key={d.ref}
                      href={`/${project.slug}/decisions/${d.ref}`}
                      className="mt-3 flex items-center gap-2 rounded-control bg-warning-soft px-3 py-2 text-body text-on-warning-soft hover:underline"
                    >
                      <span className="min-w-0 flex-1">{d.question}</span>
                      <Icon name="arrow-right" size="xs" />
                    </Link>
                  ))}
                </li>
              )
            })}
          </ul>
        )}
        {trials.length > 0 && (
          <Section title={t('Out, to be tried')}>
            <Deck turns={trials.map(make.trial)} />
          </Section>
        )}
        {release.length > 0 && (
          <Section
            title={t('Ready, waiting for the release')}
            count={release.length}
            action={
              edit && (
                <Button
                  size="sm"
                  onClick={() =>
                    run(
                      () => ask('POST', base + '/move', { refs: release.map((c) => c.ref), stage: 'shipped' }),
                      t('Released. What they do is part of the features.'),
                    )
                  }
                >
                  <Icon name="rocket" />
                  {t('They are out')}
                </Button>
              )
            }
          >
            {release.map((c) => (
              <ChangeRow key={c.ref} change={c} stage={false} />
            ))}
          </Section>
        )}
        {review.length > 0 && (
          <Section title={t('To review')} count={review.length}>
            {review.slice(0, 6).map((c) => (
              <ChangeRow key={c.ref} change={c} stage={false} />
            ))}
            {review.length > 6 && (
              <Link href={`/${project.slug}/pipeline?stage=review`} className="ui-btn ui-btn--link px-2 text-meta">
                {t('Show all {n}', { n: review.length })}
              </Link>
            )}
          </Section>
        )}
        {next.length > 0 && (
          <Section title={t('Next')} count={ready.ready.length}>
            {next.map((c) => (
              <ChangeRow key={c.ref} change={c} stage={false}>
                {edit && (
                  <Button size="sm" onClick={() => setHanding([c.ref])}>
                    {t('Give out')}
                  </Button>
                )}
              </ChangeRow>
            ))}
          </Section>
        )}
      </div>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}

function State({
  tone,
  live,
  children,
}: {
  tone: 'warning' | 'muted' | 'success'
  live: boolean
  children: ReactNode
}) {
  const dot = { warning: 'bg-warning', muted: 'bg-stat-rest', success: 'bg-success' }[tone]
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-meta text-muted">
      <span aria-hidden="true" className={`size-2 rounded-full ${dot} ${live ? 'pulse-dot' : ''}`} />
      {children}
    </span>
  )
}
