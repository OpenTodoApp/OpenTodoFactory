import { useState } from 'react'
import { ask, useData, type Feature } from './api'
import { t } from './i18n'
import { Dialog, run, TextArea, useHere } from './parts'
import { go } from './router'
import { Button } from './ui/Button'
import { SegmentedControl } from './ui/SegmentedControl'
import { Select } from './ui/Select'

/** Keeps what someone thinks, in their own words. */
export function AddInput({
  onClose,
  feature = '',
  change,
  kind: first,
  open,
}: {
  onClose: () => void
  feature?: string
  change?: string
  kind?: 'idea' | 'feedback'
  /** Goes to its page once it is kept, to take it on from there. */
  open?: boolean
}) {
  const { project } = useHere()
  const { data: features } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const [kind, setKind] = useState<'idea' | 'feedback'>(first ?? (feature ? 'feedback' : 'idea'))
  const [about, setAbout] = useState(feature)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const got = await run(
      () =>
        ask<{ ref: string }>('POST', `/projects/${project.slug}/inputs`, {
          kind,
          feature: about,
          text: change ? `${text}\n\n(${change})` : text,
        }),
      open ? undefined : t('It is kept.'),
    )
    setBusy(false)
    if (!got) return
    onClose()
    if (open) go(`/${project.slug}/inbox/${got.ref}`)
  }
  return (
    <Dialog
      title={feature || first === 'feedback' ? t('Give feedback') : t('New idea')}
      onClose={onClose}
      footer={
        <Button variant="primary" disabled={!text.trim() || busy} onClick={save}>
          {t('Add')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <TextArea
          label={t('In your own words')}
          data-focus
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && void save()}
          hint={t('As rough as you like: it is turned into requirements later, and what you wrote stays with them.')}
        />
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            label={t('What it is')}
            value={kind}
            onChange={setKind}
            options={[
              { id: 'idea', label: t('Idea') },
              { id: 'feedback', label: t('Feedback') },
            ]}
          />
          <Select
            aria-label={t('Feature')}
            className="max-w-64"
            value={about}
            onChange={(e) => setAbout(e.target.value)}
          >
            <option value="">{t('About the whole product')}</option>
            {features?.map((f) => (
              <option key={f.slug} value={f.slug}>
                {f.title}
              </option>
            ))}
          </Select>
        </div>
      </div>
    </Dialog>
  )
}
