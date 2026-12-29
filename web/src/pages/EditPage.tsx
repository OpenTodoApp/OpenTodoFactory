// A change to write or to alter, on a page of its own: its parts at the side, one at a time, each to write as it will look
// or as Markdown. What is not saved yet is kept on this device.
import { useEffect, useRef, useState, type ReactNode } from 'react'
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
} from '../api'
import { Editor, ModeSwitch, useMode, type Mode } from '../Editor'
import { t } from '../i18n'
import { Num, OP, Page, PRIORITIES, PRIORITY, run, TextArea, useHere, Waiting } from '../parts'
import { go, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Icon, type IconName } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { Select } from '../ui/Select'

type Row = Pick<FeatureDelta, 'feature' | 'op' | 'name' | 'newName' | 'text'> & { id: number }
const TEMPLATE = 'The app SHALL …\n\n#### Scenario: …\n- **WHEN** …\n- **THEN** …'
let ids = 0

/** What can be altered of a change. */
interface Draft {
  title: string
  summary: string
  why: string
  design: string
  tasks: string
  priority: Priority
  waits: string[]
  requirements: Omit<Row, 'id'>[]
}
const draftOf = (c: FullChange): Draft => ({
  title: c.title,
  summary: c.summary,
  why: c.why,
  design: c.design,
  tasks: c.taskList,
  priority: c.priority,
  waits: c.waits,
  requirements: c.requirements.map(({ feature, op, name, newName, text }) => ({ feature, op, name, newName, text })),
})
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export default function EditPage({ name }: { name: string }) {
  const { project } = useHere()
  const { query } = usePlace()
  const { data: c, error } = useData<FullChange>(
    name === 'new' ? null : `/projects/${project.slug}/changes/${encodeURIComponent(name)}`,
  )
  if (name !== 'new' && !c)
    return (
      <Page title={name} head={<></>}>
        <Waiting error={error} />
      </Page>
    )
  return <Form c={c} feature={query.get('feature') ?? ''} />
}

const PARTS: { id: string; name: string; icon: IconName }[] = [
  { id: 'main', name: 'In short', icon: 'flag' },
  { id: 'why', name: 'Why it came up', icon: 'lightbulb' },
  { id: 'requirements', name: 'Requirements', icon: 'layers' },
  { id: 'design', name: 'How it is built', icon: 'file-text' },
  { id: 'tasks', name: 'Tasks', icon: 'list-checks' },
]

interface Kept {
  base: Draft
  now: Draft
}

function Form({ c, feature }: { c?: FullChange; feature: string }) {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const { data: features } = useData<Feature[]>(base + '/features')
  const key = `otf.draft.${project.slug}.${c?.ref ?? 'new'}`
  const [kept] = useState<Kept | undefined>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '') as Kept
    } catch {
      return undefined
    }
  })
  const [first] = useState<Draft>(
    () =>
      (c && draftOf(c)) ?? {
        title: '',
        summary: '',
        why: '',
        design: '',
        tasks: '',
        priority: 'none',
        waits: [],
        requirements: [{ feature, op: 'add', name: '', text: TEMPLATE }],
      },
  )
  const [from, setFrom] = useState(kept?.base ?? first)
  const [d, setD] = useState(kept?.now ?? first)
  const [round, setRound] = useState(0) // draws the fields again after everything was taken back
  const [ids_, setIds] = useState(() => d.requirements.map(() => ids++))
  const [known] = useState(ids) // those added from here on open by themselves
  const [waits, setWaits] = useState(d.waits.join(', '))
  const [part, setPart] = useState('main')
  const [mode, setMode] = useMode()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const fields = Object.keys(d) as (keyof Draft)[]
  const altered = fields.filter((f) => !same(d[f], from[f]))
  const dirty = altered.length > 0
  const set = (more: Partial<Draft>) => {
    setSure(false)
    setD((old) => ({ ...old, ...more }))
  }
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    if (dirty) localStorage.setItem(key, JSON.stringify({ base: from, now: d }))
    else localStorage.removeItem(key)
  }, [d, dirty, from, key])
  const back = c ? `/${project.slug}/changes/${c.ref}` : `/${project.slug}/pipeline`
  const undo = () => {
    localStorage.removeItem(key)
    setFrom(first)
    setD(first)
    setIds(first.requirements.map(() => ids++))
    setWaits(first.waits.join(', '))
    setRound(round + 1)
  }
  // Somebody else altered the same part since this began.
  const live = c && draftOf(c)
  const crossed = live ? altered.filter((f) => !same(live[f], from[f])) : []
  const save = async () => {
    if (crossed.length && !sure) {
      setSure(true)
      return
    }
    setBusy(true)
    setError('')
    // Only what was altered: an agent may have ticked a task meanwhile.
    const body = Object.fromEntries(
      (c ? altered : fields).map((f) => [
        f,
        f === 'requirements'
          ? d.requirements
              .filter((r) => r.name || r.text !== TEMPLATE)
              .map((r) => ({ ...r, text: r.op === 'rename' ? '' : r.text }))
          : d[f],
      ]),
    )
    if (c && altered.includes('tasks')) body.tasksWere = from.tasks // what was done since stays done
    try {
      let ref = c?.ref
      if (!ref) ref = (await ask<{ changes: string[] }>('POST', base + '/propose', { changes: [body] })).changes[0]
      else if (altered.length) await ask('PUT', `${base}/changes/${ref}`, body)
      saved.current = true
      localStorage.removeItem(key)
      await run(async () => {}, t('Saved.'))
      go(`/${project.slug}/changes/${ref}`)
    } catch (e) {
      setError(e instanceof Refused ? e.message : String(e))
      setBusy(false)
    }
  }
  const rows = d.requirements
  const setRows = (all: Omit<Row, 'id'>[]) => set({ requirements: all })
  const names: Record<string, string> = {
    title: t('Title'),
    summary: t('What people get'),
    why: t('Why it came up'),
    design: t('How it is built'),
    tasks: t('Tasks'),
    priority: t('Priority'),
    waits: t('Waits for'),
    requirements: t('Requirements'),
  }
  const inPart = (id: string) =>
    altered.some((f) => (['why', 'design', 'tasks', 'requirements'].includes(f) ? f : 'main') === id)
  const intro = (title: string, about: string, more?: ReactNode) => (
    <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-h3 text-strong">{title}</h2>
        <p className="mt-0.5 text-body text-muted">{about}</p>
      </div>
      {more}
    </header>
  )
  const text = (f: 'why' | 'design' | 'tasks', about: string, hint: string) => (
    <>
      {intro(names[f], about, <ModeSwitch mode={mode} set={setMode} />)}
      <Editor key={f + round} label={names[f]} mode={mode} value={d[f]} onChange={(v) => set({ [f]: v })} hint={hint} />
    </>
  )
  return (
    <Page
      title={c ? t('Edit {ref}', { ref: c.ref }) : t('New change')}
      head={
        <div className="sticky top-0 z-sticky -mx-4 -mt-6 mb-6 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b border-default bg-(--ot-sheet) px-4 py-2 sm:-mx-6 sm:px-6">
          <h1 className="min-w-0 flex-1 truncate text-title text-strong">
            {c ? t('Edit {ref}', { ref: c.ref }) : t('New change')}{' '}
            <span className="font-normal text-muted max-sm:hidden">{d.title}</span>
          </h1>
          {dirty && c && <span className="text-meta text-muted max-md:hidden">{t('Not saved yet')}</span>}
          <Button
            onClick={() => {
              saved.current = true
              localStorage.removeItem(key)
              go(back)
            }}
          >
            {dirty ? t('Discard') : t('Cancel')}
          </Button>
          <Button variant="primary" disabled={busy || !d.title.trim() || (!!c && !dirty)} onClick={save}>
            {sure ? t('Save mine') : t('Save')}
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 items-start gap-x-8 gap-y-5 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={t('What to edit')} className="flex gap-1 overflow-x-auto lg:sticky lg:top-20 lg:flex-col">
          {PARTS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-current={part === p.id ? 'true' : undefined}
              onClick={() => (setPart(p.id), document.querySelector('[data-scroll]')?.scrollTo(0, 0))}
              className={`flex min-h-9 shrink-0 items-center gap-2.5 rounded-control px-2.5 text-start text-body whitespace-nowrap ${part === p.id ? 'bg-selected font-medium text-strong' : 'text-muted hover:bg-hover hover:text-default'}`}
            >
              <Icon name={p.icon} />
              <span className="flex-1">{t(p.name)}</span>
              {p.id === 'requirements' && <Num n={rows.length} />}
              {inPart(p.id) && c && (
                <span data-tip={t('Not saved yet')} className="size-1.5 rounded-full bg-accent">
                  <span className="sr-only">{t('Not saved yet')}</span>
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="grid min-w-0 max-w-4xl grid-cols-1 gap-5">
          {error && (
            <Notice tone="danger">
              <span className="whitespace-pre-line">{error}</span>
            </Notice>
          )}
          {kept && dirty && round === 0 && (
            <Notice
              action={
                <Button size="sm" onClick={undo}>
                  {t('Start afresh')}
                </Button>
              }
            >
              {t('What you had not saved is back.')}
            </Notice>
          )}
          {crossed.length > 0 && (
            <Notice tone="warning">
              {t('Somebody changed this meanwhile: {parts}. If you save, yours takes its place.', {
                parts: crossed.map((f) => names[f]).join(', '),
              })}
            </Notice>
          )}
          {part === 'main' && (
            <>
              {intro(t('In short'), t('What most people read, and decide from.'))}
              <div className="panel grid gap-5 p-5">
                <Field
                  label={t('Title')}
                  autoFocus={!c}
                  value={d.title}
                  onChange={(e) => set({ title: e.target.value })}
                />
                <TextArea
                  label={t('What people get')}
                  rows={3}
                  maxLength={280}
                  value={d.summary}
                  onChange={(e) => set({ summary: e.target.value })}
                  hint={t('One or two plain sentences, for someone who never saw the code.')}
                />
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <label className="grid grid-cols-1 content-start gap-1.5 text-meta font-medium">
                    {t('Priority')}
                    <Select value={d.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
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
                    onChange={(e) => {
                      setWaits(e.target.value)
                      set({ waits: e.target.value.split(/[\s,]+/).filter(Boolean) })
                    }}
                    placeholder={`${project.key}-12, ${project.key}-15`}
                  />
                </div>
              </div>
            </>
          )}
          {part === 'why' && text('why', t('The problem, who has it and what gets better.'), t('Write here…'))}
          {part === 'design' && text('design', t('How to build it, when that is not plain.'), t('Write here…'))}
          {part === 'tasks' &&
            text('tasks', t('What there is to do. Put @person before what only a person can try.'), '- [ ] 1.1 …')}
          {part === 'requirements' && (
            <>
              {intro(
                names.requirements,
                t('What it has to do, with the cases that show it.'),
                <ModeSwitch mode={mode} set={setMode} />,
              )}
              {rows.map((r, n) => (
                <DeltaFields
                  key={ids_[n]}
                  row={r}
                  mode={mode}
                  open={rows.length < 3 || ids_[n] >= known}
                  features={features ?? []}
                  set={(more) => setRows(rows.map((x, i) => (i === n ? { ...x, ...more } : x)))}
                  remove={() => {
                    setRows(rows.filter((_, i) => i !== n))
                    setIds(ids_.filter((_, i) => i !== n))
                  }}
                />
              ))}
              <Button
                className="justify-self-start"
                onClick={() => {
                  setRows([...rows, { feature: rows.at(-1)?.feature ?? feature, op: 'add', name: '', text: TEMPLATE }])
                  setIds([...ids_, ids++])
                }}
              >
                <Icon name="plus" />
                {t('Another requirement')}
              </Button>
            </>
          )}
        </div>
      </div>
    </Page>
  )
}

function DeltaFields({
  row: r,
  mode,
  open: at,
  features,
  set,
  remove,
}: {
  row: Omit<Row, 'id'>
  mode: Mode
  open: boolean
  features: Feature[]
  set: (more: Partial<Row>) => void
  remove: () => void
}) {
  const { project } = useHere()
  const { data: f } = useData<FullFeature>(
    r.op !== 'add' && r.feature ? `/projects/${project.slug}/features/${r.feature}` : null,
  )
  const [open, setOpen] = useState(at)
  return (
    <section className="panel">
      <div className="flex items-center gap-1 pe-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 px-4 text-start"
        >
          <Icon
            name="chevron-right"
            size="xs"
            className={`text-muted transition-transform ${open ? 'rotate-90' : ''}`}
          />
          <span data-hue={OP[r.op].hue} className="shrink-0 text-meta font-semibold text-hue">
            {t(OP[r.op].name)}
          </span>
          <span className="truncate text-body font-semibold text-strong">{r.name || t('A new requirement')}</span>
          <span className="truncate text-meta text-muted max-sm:hidden">{r.feature}</span>
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Remove')}
          onClick={remove}
        >
          <Icon name="trash-2" />
        </button>
      </div>
      {open && (
        <div className="grid grid-cols-1 gap-4 border-t border-soft p-4">
          <div className="grid items-center gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,2fr)]">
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
                    ...(r.op === 'modify'
                      ? { text: f?.requirements.find((x) => x.name === e.target.value)?.text }
                      : {}),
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
            <Editor
              key={r.op === 'modify' ? r.name : r.op}
              label={r.op === 'remove' ? t('Why it goes') : t('What it says')}
              mode={mode}
              value={r.text ?? ''}
              hint={r.op === 'remove' ? t('Why it goes') : undefined}
              onChange={(text) => set({ text })}
            />
          )}
        </div>
      )}
    </section>
  )
}
