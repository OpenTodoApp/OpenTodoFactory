// What users say, put together by what they mean, with something to do about it.
import { useState } from 'react'
import { AddInput } from '../AddInput'
import { useData, type Decision, type Input } from '../api'
import { TurnCard, useMake } from '../Decide'
import { many, t } from '../i18n'
import { Ago, Empty, Page, Section, Tabs, useHere, Waiting, Who } from '../parts'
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
  const fresh = said.filter((i) => i.state === 'new' && !i.held)
  const over = said.filter((i) => i.state !== 'new')
  const groups = waiting.map((d) => ({ d, of: fresh.filter((i) => d.refs.includes(i.ref)) })).filter((g) => g.of.length)
  const loose = fresh.filter((i) => !groups.some((g) => g.of.includes(i)))
  const features = [...new Set(loose.map((i) => i.feature))].sort()
  return (
    <Page
      title={t('Feedback')}
      actions={
        edit && (
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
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
          <ul>
            {over.map((i) => (
              <Quote key={i.ref} i={i} />
            ))}
          </ul>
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
        <div className="mx-auto grid max-w-3xl grid-cols-1 gap-8">
          {groups.map(({ d, of }) => (
            <TurnCard
              key={d.ref}
              turn={{ ...make.decision(d), kind: many('One person says|{n} people say', of.length) }}
            >
              <ul className="mt-4 grid gap-2">
                {of.slice(0, 3).map((i) => (
                  <li key={i.ref} className="line-clamp-2 border-s-2 border-default ps-3 text-body text-default">
                    {i.text}
                  </li>
                ))}
              </ul>
            </TurnCard>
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
                <div key={f} className="mb-4">
                  {f && (
                    <Link href={`/${project.slug}/features/${f}`} className="text-meta text-muted hover:underline">
                      {f}
                    </Link>
                  )}
                  <ul>
                    {loose
                      .filter((i) => i.feature === f)
                      .map((i) => (
                        <Quote key={i.ref} i={i} />
                      ))}
                  </ul>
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

function Quote({ i }: { i: Input }) {
  const { project } = useHere()
  return (
    <li className="border-b border-soft last:border-0">
      <Link href={`/${project.slug}/inbox/${i.ref}`} className="block rounded-control px-2 py-3 hover:bg-hover">
        <span className="line-clamp-2 text-body text-default wrap-anywhere">{i.text}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
          <Who name={i.by} kind={i.byKind} />
          <Ago at={i.created} />
          {i.changes.map((c) => (
            <Chip key={c} hue="green">
              {c}
            </Chip>
          ))}
          {i.outcome && <span className="min-w-0 truncate">{i.outcome}</span>}
        </span>
      </Link>
    </li>
  )
}
