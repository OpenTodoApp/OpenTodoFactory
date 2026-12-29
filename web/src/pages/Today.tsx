// Where a person begins: the one thing that waits for them, the team at work, what people say, what went out.
import { useState } from 'react'
import { useData, type Change, type Counts, type Decision, type Input, type Ready } from '../api'
import { AgentCard, Quote, Weeks, WorkRow } from '../Cards'
import { Compose } from '../Compose'
import { Deck, useTurns } from '../Decide'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { Empty, Page, Section, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const DAY = 86400

export function Open({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-body text-muted hover:text-default">
      {t('See all')}
      <Icon name="arrow-right" size="xs" />
    </Link>
  )
}

export default function TodayPage() {
  const { project, status, edit } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const turns = useTurns()
  const open = useData<Change[]>(base + '/changes')
  const ready = useData<Ready>(base + '/ready')
  const { data: out } = useData<Change[]>(base + '/changes?stage=shipped')
  const { data: inputs } = useData<Input[]>(base + '/inputs?state=new')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const { data: whole } = useData<{ counts: Counts }>(base)
  const [handing, setHanding] = useState<string[]>()
  if (!turns || !open.data || !ready.data || !inputs || !waiting)
    return (
      <Page title={t('Today')}>
        <Waiting error={open.error ?? ready.error} />
      </Page>
    )
  const live = open.data.filter((c) => c.work)
  const next = ready.data.ready.slice(0, 3)
  const now = Date.now() / 1000
  const day = out?.filter((c) => now - c.shipped < DAY) ?? []
  const week = out?.filter((c) => now - c.shipped < 7 * DAY) ?? []
  const said = inputs.filter((i) => i.kind === 'feedback' && !i.held).toSorted((a, b) => b.created - a.created)
  const ideas = inputs
    .filter((i) => i.kind === 'idea' && !i.held)
    .toSorted((a, b) => b.notes.length - a.notes.length || b.created - a.created)
  const groups = waiting
    .map((d) => ({ d, of: said.filter((i) => d.refs.includes(i.ref)) }))
    .filter((g) => g.of.length)
    .toSorted((a, b) => b.of.length - a.of.length)
  const hour = new Date().getHours()
  const who = { name: status.me!.name.split(' ')[0] }
  const hello =
    hour < 5 || hour > 17
      ? t('Good evening, {name}', who)
      : hour < 13
        ? t('Good morning, {name}', who)
        : t('Good afternoon, {name}', who)
  const empty = !open.data.length && !turns.length && !whole?.counts.features && !inputs.length
  const news = [
    turns.length ? many('One thing needs you.|{n} things need you.', turns.length) : t('Nothing waits for you.'),
    live.length ? many('One change is being built.|{n} changes are being built.', live.length) : '',
    day.length ? many('One went out today.|{n} went out today.', day.length) : '',
  ]
  return (
    <Page
      title={t('Today')}
      head={
        <header className="mb-7 flex flex-wrap items-end gap-x-8 gap-y-5">
          <div className="min-w-0 flex-1 basis-80">
            <h1 className="text-display text-strong">{hello}</h1>
            <p className="mt-1.5 text-prose text-muted">{news.filter(Boolean).join(' ')}</p>
          </div>
          {edit && (
            <div className="w-full max-w-md shrink-0 max-md:max-w-none">
              <Compose />
            </div>
          )}
        </header>
      }
    >
      {empty ? (
        <Empty icon="lightbulb" title={t('Nothing here yet')}>
          <p>{t('Write an idea above, or read in what a repository already has.')}</p>
          <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-12">
          {turns.length > 0 && (
            <Deck
              turns={turns}
              all={
                <Link href={at('/pipeline?stage=proposed')} className="text-accent hover:underline">
                  {t('See them as a list')}
                </Link>
              }
            />
          )}
          <div className="grid grid-cols-1 gap-x-9 gap-y-12 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
            <div className="grid grid-cols-1 content-start gap-7">
              <Section title={t('Your team')} action={<Open href={at('/team')} />}>
                {live.length ? (
                  <div className="grid grid-cols-1 gap-4">
                    {live.slice(0, 2).map((c) => (
                      <AgentCard key={c.ref} change={c} asks={waiting.find((d) => d.refs.includes(c.ref))} />
                    ))}
                    {live.length > 2 && (
                      <Link href={at('/team')} className="text-body text-accent hover:underline">
                        {many('and one more at work|and {n} more at work', live.length - 2)}
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="panel flex flex-wrap items-center gap-4 p-6">
                    <span className="min-w-0 flex-1 basis-60 text-prose text-muted">
                      {next.length
                        ? t('Nobody is at work. The next one is ready to be given out.')
                        : t('Nobody is at work, and nothing is ready to build.')}
                    </span>
                    {edit && next.length > 0 && (
                      <Button variant="primary" onClick={() => setHanding([next[0].ref])}>
                        <Icon name="play" />
                        {t('Start the next one')}
                      </Button>
                    )}
                  </div>
                )}
              </Section>
              {next.length > 0 && (
                <div>
                  <h3 className="mb-1 text-body font-medium text-muted">{t('Next in line')}</h3>
                  <ul>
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
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 content-start gap-10">
              <Section title={t('People are saying')} action={<Open href={at('/feedback')} />}>
                {groups.length > 0 ? (
                  <div className="panel p-6">
                    <div className="flex items-start gap-4">
                      <h3 className="min-w-0 flex-1 text-title text-strong wrap-anywhere">{groups[0].d.question}</h3>
                      <Weeks of={groups[0].of} />
                    </div>
                    <p className="mt-2 line-clamp-3 text-prose text-default wrap-anywhere">“{groups[0].of[0].text}”</p>
                    <p className="mt-2 text-meta text-muted">
                      {many('One person says it|{n} people say it', groups[0].of.length)}
                    </p>
                    <Link
                      href={at('/decisions/' + groups[0].d.ref)}
                      className="ui-btn ui-btn--secondary ui-btn--md mt-4"
                    >
                      {t('Choose what to do')}
                      <Icon name="arrow-right" />
                    </Link>
                  </div>
                ) : said.length > 0 ? (
                  <div className="grid gap-3.5">
                    {said.slice(0, 2).map((i) => (
                      <Quote key={i.ref} i={i} />
                    ))}
                    {said.length > 2 && (
                      <Link href={at('/feedback')} className="text-body text-accent hover:underline">
                        {many('and one more|and {n} more', said.length - 2)}
                      </Link>
                    )}
                  </div>
                ) : (
                  <p className="panel p-6 text-prose text-muted">
                    {t('Nobody waits to be heard. What users say about what went out comes in here.')}
                  </p>
                )}
              </Section>
              {week.length > 0 && (
                <Section
                  title={day.length ? t('Out today') : t('Out this week')}
                  action={<Open href={at('/pipeline?stage=shipped')} />}
                >
                  <ul>
                    {(day.length ? day : week).slice(0, 4).map((c) => (
                      <WorkRow key={c.ref} change={c} icon="check" />
                    ))}
                  </ul>
                </Section>
              )}
            </div>
          </div>
          {ideas.length > 0 && (
            <Section
              title={t('Ideas to shape')}
              action={
                <>
                  {ideas.length > 3 && (
                    <span className="text-body text-muted">
                      {many('one more can wait|{n} more can wait', ideas.length - 3)}
                    </span>
                  )}
                  <Open href={at('/inbox')} />
                </>
              }
            >
              <div className="grid gap-3.5 md:grid-cols-3">
                {ideas.slice(0, 3).map((i) => (
                  <Quote key={i.ref} i={i} />
                ))}
              </div>
            </Section>
          )}
        </div>
      )}
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
