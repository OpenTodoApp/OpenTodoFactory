// The team of agents: who is on what, who waits, what they handed in, and what to give out next.
import { useState } from 'react'
import { ask, useData, type Change, type Decision, type Ready } from '../api'
import { AgentCard, WorkRow } from '../Cards'
import { Deck, useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { Page, run, Section, TeamTabs, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { Button } from '../ui/Button'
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
  const waits = (c: Change) => waiting.find((d) => d.refs.includes(c.ref))
  const rank = (c: Change) => (waits(c) ? 0 : c.work!.quiet ? 2 : 1)
  const busy = open.filter((c) => c.work).toSorted((a, b) => rank(a) - rank(b) || b.work!.beat - a.work!.beat)
  const people = new Set(busy.map((c) => c.work!.who)).size
  const stuck = busy.filter(waits).length
  const review = open.filter((c) => c.stage === 'review')
  const release = open.filter((c) => c.stage === 'release')
  const next = ready.ready.slice(0, 5)
  const taken = new Set<string>()
  const together = ready.ready
    .filter((c) => {
      if (c.beside.length || c.features.some((f) => taken.has(f))) return false
      c.features.forEach((f) => taken.add(f))
      return true
    })
    .slice(0, 3)
  const lead = [
    people ? many('One agent is at work.|{n} agents are at work.', people) : t('Nobody is at work.'),
    stuck ? many('One waits for your answer.|{n} wait for your answer.', stuck) : '',
    many('One change can start now.|{n} changes can start now.', ready.ready.length),
  ]
  return (
    <Page
      title={t('Your team')}
      lead={lead.filter(Boolean).join(' ')}
      actions={
        edit &&
        together.length > 0 && (
          <Button variant="primary" onClick={() => setHanding(together.map((c) => c.ref))}>
            <Icon name="bot" />
            {t('Give out the next work')}
          </Button>
        )
      }
    >
      <TeamTabs at="now" />
      <div className="grid grid-cols-1 gap-12">
        {busy.length > 0 ? (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2 min-[1700px]:grid-cols-3">
            {busy.map((c) => (
              <AgentCard key={c.ref} change={c} asks={waits(c)} />
            ))}
          </div>
        ) : (
          <div className="stage-lit flex flex-wrap items-center gap-x-8 gap-y-5 rounded-popover border border-default p-7 sm:p-9">
            <span className="grid size-14 shrink-0 place-items-center rounded-card bg-accent-soft text-accent">
              <Icon name="bot" size="lg" />
            </span>
            <div className="min-w-0 flex-1 basis-72">
              <h2 className="text-title text-strong">{t('Nobody is at work')}</h2>
              <p className="mt-1 max-w-xl text-prose text-muted">
                {together.length
                  ? t('Give the next changes to an agent. They touch different features, so several can work at once.')
                  : t('Nothing is ready to build.')}
              </p>
            </div>
          </div>
        )}
        {trials.length > 0 && (
          <Section title={t('Out, to be tried')}>
            <Deck turns={trials.map(make.trial)} />
          </Section>
        )}
        <div className="grid grid-cols-1 items-start gap-x-10 gap-y-12 lg:grid-cols-2">
          {next.length > 0 && (
            <Section title={t('Next in line')} count={ready.ready.length}>
              <ul className="panel px-5 py-1.5">
                {next.map((c, n) => (
                  <WorkRow key={c.ref} change={c} n={n + 1}>
                    {edit && (
                      <Button size="sm" onClick={() => setHanding([c.ref])}>
                        <Icon name="play" size="xs" />
                        {t('Start')}
                      </Button>
                    )}
                  </WorkRow>
                ))}
              </ul>
            </Section>
          )}
          <div className="grid grid-cols-1 gap-12">
            {review.length > 0 && (
              <Section
                title={t('Built, to be looked at')}
                count={review.length}
                action={
                  review.length > 5 && (
                    <Link
                      href={`/${project.slug}/pipeline?stage=review`}
                      className="text-body text-accent hover:underline"
                    >
                      {t('Show all {n}', { n: review.length })}
                    </Link>
                  )
                }
              >
                <ul className="panel px-5 py-1.5">
                  {review.slice(0, 5).map((c) => (
                    <WorkRow key={c.ref} change={c} icon="eye" />
                  ))}
                </ul>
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
                <ul className="panel px-5 py-1.5">
                  {release.slice(0, 5).map((c) => (
                    <WorkRow key={c.ref} change={c} icon="rocket" />
                  ))}
                </ul>
              </Section>
            )}
          </div>
        </div>
      </div>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
