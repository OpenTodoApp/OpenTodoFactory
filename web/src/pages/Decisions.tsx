import { useState } from 'react'
import { ask, useData, type Decision } from '../api'
import { Decided, TurnCard, useMake } from '../Decide'
import { t } from '../i18n'
import { Dialog, Empty, Page, ProductTabs, run, TextArea, useHere, Waiting } from '../parts'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** What was chosen, by whom and where; or one choice, to answer it. */
export default function DecisionsPage({ open }: { open?: string }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}/decisions`
  const { data, error } = useData<Decision[]>(base)
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const make = useMake()
  const crumbs = [{ name: t('Decisions'), href: `/${project.slug}/decisions` }]
  if (!data)
    return (
      <Page title={t('Decisions')}>
        <Waiting error={error} />
      </Page>
    )
  if (open) {
    const d = data.find((x) => x.ref === open)
    return (
      <Page title={open} head={<></>} crumbs={crumbs}>
        <div className="max-w-4xl">
          {!d ? (
            <Waiting error={Object.assign(new Error(), { code: '', status: 404 })} />
          ) : d.state === 'open' || d.state === 'heard' ? (
            <TurnCard turn={make.decision(d)} />
          ) : (
            <div className="panel overflow-hidden">
              <Decided all={[d]} />
            </div>
          )}
        </div>
      </Page>
    )
  }
  const words = filter.toLowerCase()
  const shown = data.filter(
    (d) => !words || [d.question, d.answer, d.decidedBy, ...d.refs].join(' ').toLowerCase().includes(words),
  )
  return (
    <Page
      title={t('Features')}
      actions={
        <>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('Filter')}
            aria-label={t('Filter')}
            className="ui-input w-48"
          />
          {edit && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              {t('Record a decision')}
            </Button>
          )}
        </>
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
