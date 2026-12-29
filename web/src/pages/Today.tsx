// Where a person begins: what waits for them, what is being built, what comes next. The strip above is the whole line.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Event, type Finding, type Input, type Ready } from '../api'
import { AddInput } from '../AddInput'
import { t } from '../i18n'
import { Empty, Page, Ref, run, Section, useHere, Waiting, WorkLine } from '../parts'
import { Link } from '../router'
import { EventLine } from '../Trace'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const FEW = 5
const line = 'flex min-h-13 items-center gap-3 border-b border-soft py-1.5 text-body last:border-0'

export default function TodayPage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const inputs = useData<Input[]>(base + '/inputs?state=new')
  const open = useData<Change[]>(base + '/changes')
  const ready = useData<Ready>(base + '/ready')
  const findings = useData<Finding[]>(base + '/findings?state=open')
  const events = useData<Event[]>(base + '/events')
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  if (!inputs.data || !open.data || !ready.data || !findings.data)
    return (
      <Page title={t('Today')}>
        <Waiting error={inputs.error ?? open.error ?? ready.error ?? findings.error} />
      </Page>
    )
  const proposed = open.data.filter((c) => c.stage === 'proposed')
  const live = open.data.filter((c) => c.stage === 'building' && !c.left)
  const review = open.data.filter((c) => c.stage === 'review')
  const next = ready.data.ready
  const accept = (c: Change) =>
    run(() => ask('POST', base + '/move', { refs: [c.ref], stage: 'next' }), t('{ref} is next up.', { ref: c.ref }))
  const mine: { key: string; title: string; to: string; does: string; also?: ReactNode }[] = [
    ...proposed.map((c) => ({
      key: c.ref,
      title: c.title,
      to: at('/changes/' + c.ref),
      does: t('Read it'),
      also: edit && (
        <Button size="sm" variant="primary" onClick={() => accept(c)}>
          {t('Accept')}
        </Button>
      ),
    })),
    ...findings.data
      .filter((f) => f.kind === 'question')
      .map((f) => ({ key: f.ref, title: f.title, to: at('/findings?at=' + f.ref), does: t('Answer') })),
    ...inputs.data
      .filter((i) => i.held || i.notes.at(-1)?.byKind === 'agent')
      .map((i) => ({
        key: i.ref,
        title: i.text,
        to: at('/inbox/' + i.ref),
        does: i.held ? t('Have a look') : t('Answer'),
      })),
    ...open.data
      .filter((c) => c.quality.failing || c.work?.quiet)
      .map((c) => ({
        key: c.ref + '!',
        title: c.title,
        to: at('/changes/' + c.ref),
        does: t('Have a look'),
        also: (
          <span className="shrink-0 text-meta text-warning">
            {c.quality.failing ? t('Tests fail') : t('Gone quiet')}
          </span>
        ),
      })),
  ]
  const empty = !inputs.data.length && !open.data.length && !events.data?.length
  return (
    <Page
      title={t('Today')}
      actions={
        edit && (
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('Add an idea')}
          </Button>
        )
      }
    >
      {empty ? (
        <Empty icon="activity" title={t('Nothing here yet')}>
          <p>{t('Add an idea, or read in what a repository already has.')}</p>
          <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-9 py-2">
          <ol className="flex overflow-x-auto rounded-card border border-default">
            <Step n={inputs.data.length} name={t('Ideas')} to={at('/inbox')} />
            <Step n={proposed.length} name={t('To accept')} to={at('/pipeline?stage=proposed')} />
            <Step n={next.length} name={t('Ready')} to={at('/pipeline?stage=ready')} />
            <Step n={live.length} name={t('Being built')} to={at('/pipeline?stage=building')} />
            <Step n={review.length} name={t('To review')} to={at('/pipeline?stage=review')} />
          </ol>
          <Section title={t('Your turn')}>
            {!mine.length && <p className="text-body text-muted">{t('Nothing waits for you.')}</p>}
            <ul>
              {(all ? mine : mine.slice(0, FEW)).map((m) => (
                <li key={m.key} className={line}>
                  <Link href={m.to} className="min-w-0 flex-1 truncate hover:underline">
                    {m.title}
                  </Link>
                  {m.also}
                  <Link href={m.to} className="ui-btn ui-btn--secondary ui-btn--sm shrink-0">
                    {m.does}
                  </Link>
                </li>
              ))}
            </ul>
            {mine.length > FEW && !all && (
              <button type="button" className="ui-btn ui-btn--link text-meta" onClick={() => setAll(true)}>
                {t('Show all {n}', { n: mine.length })}
              </button>
            )}
          </Section>
          <div className="grid grid-cols-1 gap-x-12 gap-y-9 md:grid-cols-2">
            <Section title={t('Being built now')}>
              {!live.length && <p className="text-body text-muted">{t('Nobody is building.')}</p>}
              {live.slice(0, FEW).map((c) => (
                <div key={c.ref} className={line}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <Link href={at('/changes/' + c.ref)} className="truncate hover:underline">
                      {c.title}
                    </Link>
                    <WorkLine change={c} />
                  </span>
                  {c.tasks > 0 && (
                    <span className="shrink-0 text-meta text-muted tabular-nums">
                      {t('{done} of {all}', { done: c.done, all: c.tasks })}
                    </span>
                  )}
                </div>
              ))}
            </Section>
            <Section title={t('Next')}>
              {!next.length && <p className="text-body text-muted">{t('Nothing is ready to build.')}</p>}
              {next.slice(0, 3).map((c, n) => (
                <div key={c.ref} className={line}>
                  <span className="w-3 text-muted tabular-nums">{n + 1}</span>
                  <Link href={at('/changes/' + c.ref)} className="min-w-0 flex-1 truncate hover:underline">
                    {c.title}
                  </Link>
                  <Ref>{c.ref}</Ref>
                </div>
              ))}
            </Section>
          </div>
          <details className="group">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 text-body text-muted hover:text-default">
              <Icon name="chevron-right" className="transition-transform group-open:rotate-90" />
              {t('What happened')}
            </summary>
            <div className="mt-2">
              {events.data?.slice(0, 10).map((e) => (
                <EventLine key={e.id} e={e} whole />
              ))}
              <Link href={at('/activity')} className="ui-btn ui-btn--link text-meta">
                {t('All activity')}
              </Link>
            </div>
          </details>
        </div>
      )}
      {adding && <AddInput onClose={() => setAdding(false)} />}
    </Page>
  )
}

function Step({ n, name, to }: { n: number; name: string; to: string }) {
  return (
    <li className="min-w-25 flex-1 border-s border-default first:border-0">
      <Link href={to} className="block h-full px-4 py-3 hover:bg-hover">
        <span className="block text-h2 text-strong tabular-nums">{n}</span>
        <span className="block text-body text-muted">{name}</span>
      </Link>
    </li>
  )
}
