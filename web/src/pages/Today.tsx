// Where a person begins: one thing at a time that waits for them, a place for the next idea, and the team at a glance.
import { useData, type Change, type Counts, type Event, type Ready } from '../api'
import { Compose } from '../Compose'
import { Deck, useTurns } from '../Decide'
import { many, t } from '../i18n'
import { Empty, Page, Ref, Section, useHere, Waiting, WorkLine } from '../parts'
import { Link } from '../router'

const row = 'flex min-h-13 items-center gap-3 border-b border-soft py-1.5 text-body last:border-0'

export default function TodayPage() {
  const { project, status, edit } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const turns = useTurns()
  const open = useData<Change[]>(base + '/changes')
  const ready = useData<Ready>(base + '/ready')
  const events = useData<Event[]>(base + '/events')
  const { data: whole } = useData<{ counts: Counts }>(base)
  if (!turns || !open.data || !ready.data)
    return (
      <Page title={t('Today')}>
        <Waiting error={open.error ?? ready.error} />
      </Page>
    )
  const live = open.data.filter((c) => c.work && (c.stage === 'building' || c.stage === 'review'))
  const next = ready.data.ready
  const hour = new Date().getHours()
  const hello =
    hour < 5 || hour > 17 ? 'Good evening, {name}' : hour < 13 ? 'Good morning, {name}' : 'Good afternoon, {name}'
  const empty = !open.data.length && !turns.length && !whole?.counts.features && !events.data?.length
  return (
    <Page title={t('Today')}>
      <div className="mx-auto grid max-w-3xl grid-cols-1 gap-8 py-3 sm:py-6">
        <header>
          <h2 className="text-display text-strong">{t(hello, { name: status.me!.name.split(' ')[0] })}</h2>
          <p className="mt-1 text-prose text-muted">
            {turns.length
              ? many('One thing waits for you.|{n} things wait for you.', turns.length)
              : t('Nothing waits for you.')}{' '}
            {live.length > 0 && many('One change is being built.|{n} changes are being built.', live.length)}
          </p>
        </header>
        {turns.length > 0 && (
          <Deck
            turns={turns}
            all={
              turns.length > 3 && (
                <Link href={at('/pipeline?stage=proposed')} className="hover:underline max-sm:hidden">
                  {t('See them as a list')}
                </Link>
              )
            }
          />
        )}
        {edit && <Compose large={!turns.length} />}
        {empty ? (
          <Empty icon="activity" title={t('Nothing here yet')}>
            <p>{t('Write an idea above, or read in what a repository already has.')}</p>
            <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
              {t('Connect a repository')}
            </Link>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
            <Section
              title={t('The team now')}
              action={
                <Link href={at('/team')} className="text-meta text-accent hover:underline">
                  {t('Open the team')}
                </Link>
              }
            >
              {!live.length && <p className="text-body text-muted">{t('Nobody is building.')}</p>}
              {live.slice(0, 3).map((c) => (
                <div key={c.ref} className={row}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <Link href={at('/changes/' + c.ref)} className="truncate hover:underline">
                      {c.title}
                    </Link>
                    <WorkLine change={c} />
                  </span>
                </div>
              ))}
            </Section>
            <Section
              title={t('Next')}
              action={
                <Link href={at('/pipeline')} className="text-meta text-accent hover:underline">
                  {t('Open the plan')}
                </Link>
              }
            >
              {!next.length && <p className="text-body text-muted">{t('Nothing is ready to build.')}</p>}
              {next.slice(0, 3).map((c, n) => (
                <div key={c.ref} className={row}>
                  <span className="w-3 text-muted tabular-nums">{n + 1}</span>
                  <Link href={at('/changes/' + c.ref)} className="min-w-0 flex-1 truncate hover:underline">
                    {c.title}
                  </Link>
                  <Ref>{c.ref}</Ref>
                </div>
              ))}
            </Section>
          </div>
        )}
      </div>
    </Page>
  )
}
