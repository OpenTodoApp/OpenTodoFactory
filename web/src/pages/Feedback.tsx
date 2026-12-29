// What users say, put together by what they mean, with something to do about it.
import { useState } from 'react'
import { useData, type Decision, type Input } from '../api'
import { Bar, Stands } from '../Bar'
import { TurnCard, useMake } from '../Decide'
import { InputList } from '../Hand'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { Box, InputRow, OnlyTag } from '../List'
import { Empty, Page, Tabs, useHere, Waiting } from '../parts'
import { isAlert } from '../queue'
import { go, Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

export default function FeedbackPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const done = query.get('state') === 'done'
  const base = `/projects/${project.slug}`
  const { data: inputs, error } = useData<Input[]>(base + '/inputs')
  const { data: waiting } = useData<Decision[]>(base + '/decisions?state=waiting')
  const tag = query.get('tag')
  const make = useMake()
  const [handing, setHanding] = useState<string[]>()
  const here = `/${project.slug}/feedback`
  if (!inputs || !waiting)
    return (
      <Page title={t('Feedback')}>
        <Waiting error={error} />
      </Page>
    )
  const said = inputs.filter((i) => i.kind === 'feedback' && (!tag || i.tags.includes(tag)))
  const fresh = said.filter((i) => i.state === 'new' && !i.held).toSorted((a, b) => b.created - a.created)
  const over = said.filter((i) => i.state !== 'new')
  const groups = waiting.map((d) => ({ d, of: fresh.filter((i) => d.refs.includes(i.ref)) })).filter((g) => g.of.length)
  const rest = fresh.filter((i) => !groups.some((g) => g.of.includes(i)))
  const loose = rest.filter((i) => !isAlert(i))
  const alerts = rest.filter(isAlert)
  const list = (of: Input[]) =>
    of.map((i) => (
      <li key={i.ref} className="border-t border-soft first:border-0">
        <InputRow input={i} />
      </li>
    ))
  return (
    <Page title={t('Feedback')}>
      <Tabs
        at={done ? 'done' : ''}
        tabs={[
          { id: '', name: t('To hear'), href: here, count: fresh.length },
          { id: 'done', name: t('What became of it'), href: here + '?state=done', count: over.length },
        ]}
      />
      {tag && <OnlyTag tag={tag} href={`/${project.slug}/feedback`} />}
      {done ? (
        over.length ? (
          <Box title={t('What became of it')} count={over.length}>
            {list(over)}
          </Box>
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
        <div className="grid grid-cols-1 gap-6">
          {groups.map(({ d, of }) => (
            <TurnCard key={d.ref} turn={make.decision(d)}>
              <div className="border-t border-soft">
                <p className="px-4 pt-2.5 text-meta font-semibold text-muted">
                  {many('One person says it|{n} people say it', new Set(of.map((i) => i.by)).size)}
                </p>
                <ul>{list(of)}</ul>
              </div>
            </TurnCard>
          ))}
          {loose.length > 0 && (
            <InputList title={t('Not looked at yet')} inputs={loose} hand={edit ? setHanding : undefined} />
          )}
          {alerts.length > 0 && (
            <InputList title={t('Automatic alerts')} inputs={alerts} hand={edit ? setHanding : undefined} />
          )}
        </div>
      )}
      {edit && (
        <Bar
          state={
            !done &&
            fresh.length > 0 && (
              <Stands icon="message-square" hue="blue">
                {t('{n} to hear', { n: fresh.length })}
              </Stands>
            )
          }
        >
          <Button size="lg" variant="primary" onClick={() => go(`/${project.slug}/new?kind=feedback`)}>
            <Icon name="plus" />
            {t('Add feedback')}
          </Button>
        </Bar>
      )}
      {handing && <HandOff refs={handing} inputs onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
