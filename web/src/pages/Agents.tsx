// The agents: who is on what and how far, who waits for an answer, and what to give out next.
import { useState } from 'react'
import { ask, useData, type Change, type Decision, type Ready } from '../api'
import { useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { AtWork, Box, Row } from '../List'
import { Page, run, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const FEW = 8

export default function AgentsPage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: open, error } = useData<Change[]>(base + '/changes')
  const { data: ready } = useData<Ready>(base + '/ready')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const [handing, setHanding] = useState<string[]>()
  const make = useMake()
  if (!open || !ready || !waiting)
    return (
      <Page title={t('Agents')}>
        <Waiting error={error} />
      </Page>
    )
  const waits = (c: Change) => waiting.find((d) => d.refs.includes(c.ref))
  const rank = (c: Change) => (waits(c) ? 0 : c.work!.quiet ? 2 : 1)
  const busy = open.filter((c) => c.work).toSorted((a, b) => rank(a) - rank(b) || b.work!.beat - a.work!.beat)
  const taken = new Set<string>()
  const together = ready.ready
    .filter((c) => {
      if (c.beside.length || c.features.some((f) => taken.has(f))) return false
      c.features.forEach((f) => taken.add(f))
      return true
    })
    .slice(0, 3)
  const list = (of: Change[], stage: string, name: string, action?: React.ReactNode) =>
    of.length > 0 && (
      <Box title={name} count={of.length} action={action}>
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
        {of.length > FEW && (
          <li className="border-t border-soft px-4 py-2 text-meta">
            <Link href={`/${project.slug}/pipeline?view=list&stage=${stage}`} className="text-accent hover:underline">
              {t('Show all {n}', { n: of.length })}
            </Link>
          </li>
        )}
      </Box>
    )
  const release = open.filter((c) => c.stage === 'release')
  return (
    <Page
      title={t('Agents')}
      actions={
        <>
          <Link href={`/${project.slug}/settings/connect`} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect an agent')}
          </Link>
          {edit && together.length > 0 && (
            <Button variant="primary" onClick={() => setHanding(together.map((c) => c.ref))}>
              <Icon name="play" />
              {t('Give out the next work')}
            </Button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-6">
        {busy.length > 0 ? (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {busy.map((c) => {
              const d = waits(c)
              return (
                <AtWork
                  key={c.ref}
                  change={c}
                  asks={
                    d && (
                      <Link
                        href={make.decision(d).href}
                        className="flex gap-2.5 border-b border-soft bg-warning-soft px-4 py-2.5 text-body text-on-warning-soft hover:underline"
                      >
                        <Icon name="circle-help" className="mt-[3px]" />
                        <span className="min-w-0 wrap-anywhere">
                          <strong className="font-semibold">{t('Waits for your answer:')}</strong> {d.question}
                        </span>
                      </Link>
                    )
                  }
                />
              )
            })}
          </div>
        ) : (
          <div className="panel px-4 py-4">
            <h2 className="text-body font-semibold text-strong">{t('Nobody is at work')}</h2>
            <p className="text-body text-muted">
              {together.length
                ? t('Give the next changes to an agent. They touch different features, so several can work at once.')
                : t('Nothing is ready to build.')}
            </p>
          </div>
        )}
        {list(
          open.filter((c) => c.stage === 'review' && !c.left),
          'review',
          t('Built, to be checked'),
        )}
        {list(
          release,
          'release',
          t('Ready, waiting for the release'),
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
        {list(ready.ready, 'ready', t('Next in line'))}
      </div>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
