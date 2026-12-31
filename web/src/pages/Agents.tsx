// The agents: who is on what since when and how far, and in a line each what waits.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Decision, type Flow, type Ready, type Run } from '../api'
import { Bar, Stands } from '../Bar'
import { useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { Row } from '../List'
import { held } from '../need'
import { Num, Page, run, STAGE, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { Timeline } from '../Timeline'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'

const FEW = 8
const midnight = () => new Date().setHours(0, 0, 0, 0) / 1000

const line = 'flex min-h-12 w-full items-center gap-2.5 px-4 py-2 text-body hover:bg-hover'
const Words = ({ icon, name, n, first }: { icon: IconName; name: string; n: number; first: string }) => (
  <>
    <Icon name={icon} className="text-muted" />
    <span className="font-semibold whitespace-nowrap text-strong">{name}</span>
    <Num n={n} />
    <span className="min-w-0 flex-1 truncate text-muted">{first}</span>
  </>
)

export default function AgentsPage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: open, error } = useData<Change[]>(base + '/changes')
  const { data: runs, error: lost } = useData<Run[]>(base + '/runs')
  const { data: ready } = useData<Ready>(base + '/ready')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const { data: flow } = useData<Flow>(`${base}/flow?since=${midnight()}`)
  const [handing, setHanding] = useState<string[]>()
  const make = useMake()
  if (!open || !runs)
    return (
      <Page title={t('Agents')}>
        <Waiting error={error ?? lost} />
      </Page>
    )
  const asked = (waiting ?? []).filter((d) => open.some((c) => c.work && d.refs.includes(c.ref)))
  const taken = new Set<string>()
  const together = (ready?.ready ?? [])
    .filter((c) => {
      if (c.beside.length || c.features.some((f) => taken.has(f))) return false
      c.features.forEach((f) => taken.add(f))
      return true
    })
    .slice(0, 3)
  const fold = (icon: IconName, name: string, stage: string, of: Change[], action?: ReactNode) =>
    of.length > 0 && (
      <details className="panel group overflow-hidden open:col-span-full">
        <summary className={`${line} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
          <Words icon={icon} name={name} n={of.length} first={of[0].title} />
          <Icon name="chevron-down" className="text-muted group-open:rotate-180" />
        </summary>
        <ul className="border-t border-default">
          {of.slice(0, FEW).map((c) => (
            <li key={c.ref} className="border-t border-soft first:border-0">
              <Row change={c}>
                {edit && stage === 'ready' && (
                  <Button size="sm" onClick={() => setHanding([c.ref])}>
                    {t('Start')}
                  </Button>
                )}
              </Row>
            </li>
          ))}
        </ul>
        {(of.length > FEW || action) && (
          <div className="flex items-center gap-3 border-t border-soft px-4 py-2 text-meta">
            {of.length > FEW && (
              <Link href={`/${project.slug}/pipeline?view=list&stage=${stage}`} className="text-accent hover:underline">
                {t('Show all {n}', { n: of.length })}
              </Link>
            )}
            <span className="ms-auto">{action}</span>
          </div>
        )}
      </details>
    )
  const atWork = open.filter((c) => c.work && !c.work.hold).length
  const release = open.filter((c) => c.stage === 'release')
  return (
    <Page title={t('Agents')}>
      <div className="grid grid-cols-1 gap-4">
        {asked.map((d) => (
          <Link
            key={d.ref}
            href={make.decision(d).href}
            className="flex items-center gap-2.5 rounded-card bg-warning-soft px-4 py-2.5 text-body text-on-warning-soft hover:underline"
          >
            <Icon name="circle-help" />
            <span className="min-w-0 flex-1 wrap-anywhere">
              <strong className="font-semibold">{t('Waits for your answer:')}</strong> {d.question}
            </span>
            <Icon name="chevron-right" />
          </Link>
        ))}
        {runs.length > 0 ? (
          <Timeline runs={runs} open={open} base={`/${project.slug}`} />
        ) : (
          <p className="panel px-4 py-8 text-center text-body text-muted">{t('Nobody is at work')}</p>
        )}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {fold('play', t('Next in line'), 'ready', ready?.ready ?? [])}
          {fold('hourglass', t('Built, waiting'), 'waiting', open.filter(held))}
          {fold(
            STAGE.review.icon,
            t('Built, to be checked'),
            'review',
            open.filter((c) => c.stage === 'review' && !c.left && !c.work),
          )}
          {fold(
            STAGE.release.icon,
            t('Ready, waiting for the release'),
            'release',
            release,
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
                {many('It is out|All {n} are out', release.length)}
              </Button>
            ),
          )}
          {!!flow?.out && (
            <Link href={`/${project.slug}/pipeline?stage=shipped`} className={`panel ${line}`}>
              <Words
                icon="rocket"
                name={many('Released today|Released today', flow.out)}
                n={flow.out}
                first={flow.shipped}
              />
              <Icon name="chevron-right" className="text-muted" />
            </Link>
          )}
        </div>
      </div>
      <Bar
        state={
          <Stands icon="bot" hue={atWork ? 'violet' : 'slate'}>
            {atWork
              ? many('One change is being worked on|{n} changes are being worked on', atWork)
              : t('Nobody is at work')}
          </Stands>
        }
      >
        <Link href={`/${project.slug}/settings/connect`} className="ui-btn ui-btn--secondary ui-btn--lg">
          {t('Connect an agent')}
        </Link>
        {edit && together.length > 0 && (
          <Button size="lg" variant="primary" onClick={() => setHanding(together.map((c) => c.ref))}>
            <Icon name="play" />
            {t('Give out the next work')}
          </Button>
        )}
      </Bar>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
