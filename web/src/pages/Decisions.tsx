import { useState } from 'react'
import { ask, useData, type Decision } from '../api'
import { Bar, Stands } from '../Bar'
import { Confirm } from '../Confirm'
import { Decided } from '../Decide'
import { many, t } from '../i18n'
import { Dialog, Empty, Page, ProductTabs, run, TextArea, useHere, Waiting } from '../parts'
import { Question } from '../Question'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** What was chosen, by whom and where; or one choice, to answer it. */
export default function DecisionsPage({ open }: { open?: string }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}/decisions`
  const { data, error } = useData<Decision[]>(base)
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const crumbs = [{ name: t('Decisions'), href: `/${project.slug}/decisions` }]
  if (!data)
    return (
      <Page title={t('Decisions')}>
        <Waiting error={error} />
      </Page>
    )
  if (open === 'confirm') return <Confirm all={data.filter((d) => d.state === 'heard')} />
  if (open) {
    const d = data.find((x) => x.ref === open)
    return (
      <Page title={d?.question ?? open} head={<></>} crumbs={d ? undefined : crumbs}>
        {d ? (
          <Question key={d.ref} of={d} />
        ) : (
          <Waiting error={Object.assign(new Error(), { code: '', status: 404 })} />
        )}
      </Page>
    )
  }
  const waiting = data.filter((d) => d.state === 'open' || d.state === 'heard').length
  const words = filter.toLowerCase()
  const shown = data.filter(
    (d) => !words || [d.question, d.answer, d.decidedBy, ...d.refs].join(' ').toLowerCase().includes(words),
  )
  return (
    <Page
      title={t('Features')}
      tools={
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('Filter')}
          aria-label={t('Filter')}
          className="ui-input w-48 max-sm:w-full"
        />
      }
    >
      <ProductTabs at="decisions" />
      {shown.length ? (
        <div className="panel overflow-hidden">
          <Decided all={shown} />
        </div>
      ) : (
        <Empty icon="check" title={filter ? t('Nothing fits the filter') : t('No decision yet')}>
          {!filter && t('What you choose here is kept, and agents write down what you choose elsewhere.')}
        </Empty>
      )}
      {edit && (
        <Bar
          state={
            <Stands icon="circle-help" hue={waiting ? 'orange' : 'slate'}>
              {waiting ? many('One waits for your answer|{n} wait for your answer', waiting) : t('None waits for you')}
            </Stands>
          }
        >
          <Button size="lg" variant="primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('Record a decision')}
          </Button>
        </Bar>
      )}
      {adding && <Add base={base} onClose={() => setAdding(false)} />}
    </Page>
  )
}

function Add({ base, onClose }: { base: string; onClose: () => void }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  return (
    <Dialog
      title={t('Record a decision')}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          disabled={!question.trim() || !answer.trim()}
          onClick={async () => {
            if (await run(() => ask('POST', base, { question, answer }))) onClose()
          }}
        >
          {t('Save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextArea
          label={t('What was to be decided')}
          rows={2}
          data-focus
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <TextArea
          label={t('What you chose, and why')}
          rows={3}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          hint={t('Agents read this before they ask or choose.')}
        />
      </div>
    </Dialog>
  )
}
