// What users say, put together by what they mean, with something to do about it.
import { useState } from 'react'
import { AddInput } from '../AddInput'
import { useData, type Decision, type Input } from '../api'
import { Quote, Weeks } from '../Cards'
import { TurnCard, useMake } from '../Decide'
import { many, t } from '../i18n'
import { Empty, Page, Section, Tabs, useHere, Waiting } from '../parts'
import { Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { JobPanel, NoKey, useJob } from './Inbox'

export default function FeedbackPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const done = query.get('state') === 'done'
  const base = `/projects/${project.slug}`
  const { data: inputs, error } = useData<Input[]>(base + '/inputs')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const [adding, setAdding] = useState(false)
  const make = useMake()
  const job = useJob()
  const here = `/${project.slug}/feedback`
  if (!inputs || !waiting)
    return (
      <Page title={t('Feedback')}>
        <Waiting error={error} />
      </Page>
    )
  const said = inputs.filter((i) => i.kind === 'feedback')
  const fresh = said.filter((i) => i.state === 'new' && !i.held).toSorted((a, b) => b.created - a.created)
  const over = said.filter((i) => i.state !== 'new')
  const groups = waiting.map((d) => ({ d, of: fresh.filter((i) => d.refs.includes(i.ref)) })).filter((g) => g.of.length)
  const loose = fresh.filter((i) => !groups.some((g) => g.of.includes(i)))
  const features = [...new Set(loose.map((i) => i.feature))].sort()
  return (
    <Page
      title={t('What people say')}
      lead={t('What means the same is put together, with what could be done about it. You choose, the team does it.')}
      actions={
        edit && (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('Add feedback')}
          </Button>
        )
      }
    >
      <Tabs
        at={done ? 'done' : ''}
        tabs={[
          { id: '', name: t('To hear'), href: here, count: fresh.length },
          { id: 'done', name: t('What became of it'), href: here + '?state=done', count: over.length },
        ]}
      />
      <JobPanel job={job} />
      {done ? (
        over.length ? (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {over.map((i) => (
              <Quote key={i.ref} i={i}>
                <Became i={i} />
              </Quote>
            ))}
          </div>
        ) : (
          <Empty icon="message-square" title={t('Nothing here now')} />
        )
      ) : !fresh.length ? (
        <Empty icon="message-square" title={t('Nobody waits to be heard')}>
          <p>{t('What users say comes in here. Agents put together what means the same and propose what to do.')}</p>
          {project.issues === 'off' && project.repo && (
            <Link href={`/${project.slug}/settings/automation`} className="ui-btn ui-btn--secondary ui-btn--md">
              {t('Bring in GitHub issues')}
            </Link>
          )}
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-12">
          {groups.map(({ d, of }) => (
            <TurnCard
              key={d.ref}
              turn={{ ...make.decision(d), kind: many('One person says it|{n} people say it', of.length) }}
              side={
                <div className="grid w-full grid-cols-1 content-center gap-4">
                  <div className="flex items-end justify-between gap-4">
                    <span className="text-body text-muted">{t('In their words')}</span>
                    <Weeks of={of} />
                  </div>
                  {of.slice(0, 3).map((i) => (
                    <Quote key={i.ref} i={i} />
                  ))}
                </div>
              }
            />
          ))}
          {loose.length > 0 && (
            <Section
              title={t('Not looked at yet')}
              count={loose.length}
              action={
                edit && (
                  <Button
                    size="sm"
                    disabled={job.running}
                    onClick={() =>
                      job.start(
                        'discuss',
                        loose.slice(0, 40).map((i) => i.ref),
                        t(
                          'In the OpenTodo Factory project “{project}”, look at the feedback {refs}. Put together what means the same. Where the answer is plain, propose the change that answers it; where a person has to choose, use ask, naming all the feedback it is about in refs.',
                          {
                            project: project.slug,
                            refs: loose
                              .slice(0, 40)
                              .map((i) => i.ref)
                              .join(', '),
                          },
                        ),
                      )
                    }
                  >
                    <Icon name="sparkles" />
                    {t('Group it and propose')}
                  </Button>
                )
              }
            >
              {features.map((f) => (
                <div key={f} className="mb-7">
                  {f && (
                    <Link href={`/${project.slug}/features/${f}`} className="text-meta text-muted hover:underline">
                      {f}
                    </Link>
                  )}
                  <div className="mt-2 grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                    {loose
                      .filter((i) => i.feature === f)
                      .map((i) => (
                        <Quote key={i.ref} i={i} />
                      ))}
                  </div>
                </div>
              ))}
            </Section>
          )}
        </div>
      )}
      {adding && <AddInput kind="feedback" onClose={() => setAdding(false)} />}
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
  )
}

function Became({ i }: { i: Input }) {
  return (
    <>
      {i.changes.map((c) => (
        <Chip key={c} hue="green">
          {c}
        </Chip>
      ))}
      {i.outcome && <span className="min-w-0 truncate">{i.outcome}</span>}
    </>
  )
}
