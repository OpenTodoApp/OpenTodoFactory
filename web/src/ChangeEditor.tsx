import { useState } from 'react'
import {
  ask,
  Refused,
  useData,
  type Feature,
  type FeatureDelta,
  type FullChange,
  type FullFeature,
  type Op,
  type Priority,
} from './api'
import { t } from './i18n'
import { Dialog, OP, PRIORITIES, PRIORITY, run, TextArea, useHere } from './parts'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Icon } from './ui/Icon'
import { Notice } from './ui/Notice'
import { Select } from './ui/Select'

type Row = Pick<FeatureDelta, 'feature' | 'op' | 'name' | 'newName' | 'text'> & { id: number }
export const TEMPLATE = 'The app SHALL …\n\n#### Scenario: …\n- **WHEN** …\n- **THEN** …'
let ids = 0

/** Writes a change by hand, or alters one. */
export function ChangeEditor({
  change: c,
  feature,
  onClose,
  onSaved,
}: {
  change?: FullChange
  feature?: string
  onClose: () => void
  onSaved?: (ref: string) => void
}) {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const { data: features } = useData<Feature[]>(base + '/features')
  const [title, setTitle] = useState(c?.title ?? '')
  const [summary, setSummary] = useState(c?.summary ?? '')
  const [why, setWhy] = useState(c?.why ?? '')
  const [design, setDesign] = useState(c?.design ?? '')
  const [tasks, setTasks] = useState(c?.taskList ?? '')
  const [priority, setPriority] = useState<Priority>(c?.priority ?? 'none')
  const [waits, setWaits] = useState(c?.waits.join(', ') ?? '')
  const [rows, setRows] = useState<Row[]>(
    c?.requirements.map(({ feature, op, name, newName, text }) => ({
      feature,
      op,
      name,
      newName,
      text,
      id: ids++,
    })) ?? [{ feature: feature ?? '', op: 'add', name: '', text: TEMPLATE, id: ids++ }],
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const alter = (id: number, more: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...more } : r)))
  const save = async () => {
    setBusy(true)
    setError('')
    const body = {
      title,
      summary,
      why,
      design,
      tasks,
      priority,
      waits: waits.split(/[\s,]+/).filter(Boolean),
      requirements: rows.map(({ id: _id, ...r }) => ({ ...r, text: r.op === 'rename' ? '' : r.text })),
    }
    try {
      let ref = c?.ref
      if (ref) await ask('PUT', `${base}/changes/${ref}`, body)
      else ref = (await ask<{ changes: string[] }>('POST', base + '/propose', { changes: [body] })).changes[0]
      await run(async () => {}, t('Saved.'))
      onClose()
      onSaved?.(ref)
    } catch (e) {
      setError(e instanceof Refused ? e.message : String(e))
    }
    setBusy(false)
  }
  return (
    <Dialog
      wide
      title={c ? t('Edit {ref}', { ref: c.ref }) : t('New change')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" disabled={busy || !title.trim()} onClick={save}>
            {t('Save')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5">
        <Field label={t('Title')} data-focus value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea
          label={t('What people get')}
          rows={2}
          maxLength={280}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          hint={t('One or two plain sentences, for someone who never saw the code.')}
        />
        <TextArea
          label={t('Why')}
          value={why}
          onChange={(e) => setWhy(e.target.value)}
          hint={t('The problem, who has it and what gets better.')}
        />
        <fieldset className="grid grid-cols-1 gap-3">
          <legend className="mb-2 text-h3 text-strong">{t('Requirements')}</legend>
          {rows.map((r) => (
            <DeltaFields
              key={r.id}
              row={r}
              features={features ?? []}
              set={(more) => alter(r.id, more)}
              remove={() => setRows(rows.filter((x) => x.id !== r.id))}
            />
          ))}
          <Button
            size="sm"
            className="justify-self-start"
            onClick={() =>
              setRows([
                ...rows,
                { feature: rows.at(-1)?.feature ?? feature ?? '', op: 'add', name: '', text: TEMPLATE, id: ids++ },
              ])
            }
          >
            <Icon name="plus" />
            {t('Another requirement')}
          </Button>
        </fieldset>
        <TextArea
          label={t('Design')}
          value={design}
          onChange={(e) => setDesign(e.target.value)}
          hint={t('How to build it, when that is not plain.')}
        />
        <TextArea
          label={t('Tasks')}
          className="ui-input field-sizing-content min-h-20 font-mono text-meta"
          value={tasks}
          onChange={(e) => setTasks(e.target.value)}
          placeholder="- [ ] 1.1 …"
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="grid grid-cols-1 gap-1.5 text-meta font-medium">
            {t('Priority')}
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(PRIORITY[p].name)}
                </option>
              ))}
            </Select>
          </label>
          <Field
            label={t('Waits for')}
            value={waits}
            onChange={(e) => setWaits(e.target.value)}
            placeholder={`${project.key}-12, ${project.key}-15`}
          />
        </div>
        {error && (
          <Notice tone="danger">
            <span className="whitespace-pre-line">{error}</span>
          </Notice>
        )}
      </div>
    </Dialog>
  )
}

function DeltaFields({
  row: r,
  features,
  set,
  remove,
}: {
  row: Row
  features: Feature[]
  set: (more: Partial<Row>) => void
  remove: () => void
}) {
  const { project } = useHere()
  const { data: f } = useData<FullFeature>(
    r.op !== 'add' && r.feature ? `/projects/${project.slug}/features/${r.feature}` : null,
  )
  return (
    <div className="grid grid-cols-1 gap-3 rounded-card border border-default p-3">
      <div className="grid items-center gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,2fr)_auto]">
        <Select aria-label={t('What it does')} value={r.op} onChange={(e) => set({ op: e.target.value as Op })}>
          {(Object.keys(OP) as Op[]).map((op) => (
            <option key={op} value={op}>
              {t(OP[op].name)}
            </option>
          ))}
        </Select>
        <Select aria-label={t('Feature')} value={r.feature} onChange={(e) => set({ feature: e.target.value })}>
          <option value="">{t('Which feature?')}</option>
          {features.map((x) => (
            <option key={x.slug} value={x.slug}>
              {x.title}
            </option>
          ))}
        </Select>
        {r.op === 'add' ? (
          <input
            className="ui-input"
            aria-label={t('Name')}
            placeholder={t('Name of the requirement')}
            value={r.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        ) : (
          <Select
            aria-label={t('Requirement')}
            value={r.name}
            onChange={(e) =>
              set({
                name: e.target.value,
                ...(r.op === 'modify' ? { text: f?.requirements.find((x) => x.name === e.target.value)?.text } : {}),
              })
            }
          >
            <option value="">{t('Which requirement?')}</option>
            {r.name && !f?.requirements.some((x) => x.name === r.name) && <option>{r.name}</option>}
            {f?.requirements.map((x) => (
              <option key={x.name}>{x.name}</option>
            ))}
          </Select>
        )}
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Remove')}
          onClick={remove}
        >
          <Icon name="trash-2" />
        </button>
      </div>
      {r.op === 'rename' ? (
        <input
          className="ui-input"
          aria-label={t('New name')}
          placeholder={t('New name')}
          value={r.newName ?? ''}
          onChange={(e) => set({ newName: e.target.value })}
        />
      ) : (
        <textarea
          className="ui-input field-sizing-content max-h-96 min-h-24 font-mono text-meta"
          aria-label={r.op === 'remove' ? t('Why it goes') : t('What it says')}
          placeholder={r.op === 'remove' ? t('Why it goes') : TEMPLATE}
          value={r.text ?? ''}
          onChange={(e) => set({ text: e.target.value })}
        />
      )}
    </div>
  )
}
