import { useState } from 'react'
import { ask, useData, type Finding } from '../api'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { Markdown } from '../md'
import { Ago, Dialog, Empty, FINDING, Fold, IdeasTabs, Page, run, TextArea, useHere, Waiting, Who } from '../parts'
import { Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { JobPanel, NoKey, useJob } from './Inbox'

const SEVERITY = { high: 'red', medium: 'orange', low: 'slate' } as const
const SEVERITIES = { high: 'High', medium: 'Medium', low: 'Low' }

export default function FindingsPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const kind = query.get('kind') ?? ''
  const closed = query.get('state') === 'closed'
  const at = query.get('at')
  const { data, error } = useData<Finding[]>(`/projects/${project.slug}/findings${closed ? '' : '?state=open'}`)
  const job = useJob()
  const [settling, setSettling] = useState<Finding>()
  const [outcome, setOutcome] = useState('')
  const all = data?.filter((f) => closed === (f.state !== 'open')) ?? []
  const settle = async (state: 'resolved' | 'dismissed') => {
    await run(() => ask('PUT', `/projects/${project.slug}/findings/${settling!.ref}`, { state, outcome }))
    setSettling(undefined)
    setOutcome('')
  }
  return (
    <Page title={t('Ideas')}>
      <IdeasTabs at="findings" />
      <JobPanel job={job} />
      {!data && <Waiting error={error} />}
      {data && !all.length && (
        <Empty icon="lightbulb" title={closed ? t('Nothing here now') : t('Nothing stands out')}>
          {!closed && t('Contradictions, duplicates and gaps show up here.')}
        </Empty>
      )}
      <div className={all.length ? 'panel overflow-hidden' : ''}>
        {(Object.keys(FINDING) as Finding['kind'][]).map((k) => {
          const some = all.filter((f) => f.kind === k)
          return some.length ? (
            <div key={k} className="border-t border-soft first:border-0">
              <Fold
                open={k === kind || some.length === all.length || some.some((f) => f.ref === at)}
                title={t(FINDING[k].name)}
                aside={<span className="text-meta text-muted tabular-nums">{some.length}</span>}
              >
                <ul className="-mx-4 -mb-5 border-t border-soft">
                  {some.map((f) => (
                    <li key={f.ref}>
                      <details
                        open={f.ref === at}
                        data-hue={FINDING[f.kind].hue}
                        className="group border-t border-soft first:border-0"
                      >
                        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2.5 px-4 py-2 hover:bg-hover">
                          <span className="min-w-0 flex-1 text-body font-medium text-strong wrap-anywhere">
                            {f.title}
                          </span>
                          {f.severity !== 'medium' && (
                            <Chip hue={SEVERITY[f.severity]}>{t(SEVERITIES[f.severity])}</Chip>
                          )}
                          <Icon name="chevron-down" className="text-muted transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="grid grid-cols-1 gap-3 px-4 pt-1 pb-5">
                          <Markdown small>{f.detail}</Markdown>
                          {f.outcome && <p className="text-body text-muted">{f.outcome}</p>}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-meta text-muted">
                            <Who name={f.by} kind={f.byKind} />
                            <Ago at={f.created} />
                            {f.refs.map((r) => (
                              <Link
                                key={r}
                                href={`/${project.slug}/${r.startsWith(project.key + '-') ? 'changes' : 'features'}/${r.split('#')[0]}`}
                                className="text-accent hover:underline"
                              >
                                {r}
                              </Link>
                            ))}
                            {edit &&
                              (f.state === 'open' ? (
                                <Button size="sm" className="ms-auto" onClick={() => setSettling(f)}>
                                  {t('Settle')}
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  className="ms-auto"
                                  onClick={() =>
                                    run(() =>
                                      ask('PUT', `/projects/${project.slug}/findings/${f.ref}`, {
                                        state: 'open',
                                        outcome: '',
                                      }),
                                    )
                                  }
                                >
                                  {t('Open it again')}
                                </Button>
                              ))}
                          </div>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </Fold>
            </div>
          ) : null
        })}
      </div>
      {data && (
        <Link
          href={`/${project.slug}/findings${closed ? '' : '?state=closed'}`}
          className="ui-btn ui-btn--link mt-4 text-meta"
        >
          {closed ? t('Show the open ones') : t('Show the settled ones')}
        </Link>
      )}
      {edit && (
        <Bar
          here={at ?? undefined}
          state={
            !closed &&
            all.length > 0 && (
              <Stands icon="lightbulb" hue="yellow">
                {many('One thing stands out|{n} things stand out', all.length)}
              </Stands>
            )
          }
        >
          <Button
            size="lg"
            disabled={job.running}
            onClick={() =>
              job.start(
                'review',
                [],
                t(
                  'Look over the OpenTodo Factory project “{project}” for contradictions, duplicates, gaps and opportunities: read the map and the features that matter most, then write what you find as findings with propose.',
                  { project: project.slug },
                ),
              )
            }
          >
            <Icon name="sparkles" />
            {t('Look the project over')}
          </Button>
        </Bar>
      )}
      {settling && (
        <Dialog
          title={settling.title}
          onClose={() => setSettling(undefined)}
          footer={
            <>
              <Button onClick={() => settle('dismissed')}>{t('It is fine as it is')}</Button>
              <Button variant="primary" onClick={() => settle('resolved')}>
                {t('It is solved')}
              </Button>
            </>
          }
        >
          <TextArea
            label={settling.kind === 'question' ? t('Your answer') : t('What was decided or done')}
            data-focus
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            hint={t('Agents read this, so the same is not brought up again.')}
          />
        </Dialog>
      )}
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
  )
}
