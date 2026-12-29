import { useEffect, useState } from 'react'
import { AddInput } from '../AddInput'
import {
  ask,
  useData,
  type Change,
  type Coming,
  type FullFeature,
  type Requirement,
  type Revision,
  type Test,
} from '../api'
import { ChangeEditor } from '../ChangeEditor'
import { many, t } from '../i18n'
import { inline, Markdown } from '../md'
import {
  Ago,
  ChangeRow,
  Confirm,
  copy,
  Dialog,
  Menu,
  OP,
  Page,
  run,
  Section,
  StageMark,
  Tabs,
  TestDot,
  TextArea,
  useHere,
  Waiting,
  Who,
} from '../parts'
import { go, Link, usePlace } from '../router'
import { Said, TraceView } from '../Trace'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Field } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { FEATURE, TestsOf } from './Features'

export default function FeaturePage({ slug }: { slug: string }) {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const tab = query.get('tab') ?? ''
  const wanted = query.get('r')
  const base = `/projects/${project.slug}/features/${encodeURIComponent(slug)}`
  const { data: f, error } = useData<FullFeature>(base)
  const { data: changes } = useData<Change[]>(`/projects/${project.slug}/changes`)
  const [open, setOpen] = useState<'edit' | 'change' | 'feedback' | 'delete'>()
  const ready = !!f
  useEffect(() => {
    if (ready && wanted) document.getElementById('r-' + wanted)?.scrollIntoView({ block: 'start' })
  }, [ready, wanted])
  const crumbs = [{ name: t('Features'), href: `/${project.slug}/features` }]
  if (!f)
    return (
      <Page title={slug} crumbs={crumbs}>
        <Waiting error={error} />
      </Page>
    )
  const here = `/${project.slug}/features/${f.slug}`
  const at = (id: string, name: string, count?: number) => ({ id, name, count, href: here + (id && '?tab=' + id) })
  const mine = changes?.filter((c) => c.features.includes(f.slug)) ?? []
  return (
    <Page
      title={f.title}
      crumbs={crumbs}
      actions={
        <>
          {edit && (
            <>
              <Button size="sm" onClick={() => setOpen('feedback')}>
                <Icon name="message-square" />
                {t('Give feedback')}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setOpen('change')}>
                <Icon name="plus" />
                {t('New change')}
              </Button>
            </>
          )}
          <Menu
            label={t('More')}
            items={[
              {
                name: t('Copy as Markdown'),
                icon: 'copy',
                do: () => void run(async () => copy(await ask<string>('GET', base + '/document'))),
              },
              edit && { name: t('Edit the description'), icon: 'notebook-pen', do: () => setOpen('edit') },
              edit && { name: t('Delete'), icon: 'trash-2', danger: true, do: () => setOpen('delete') },
            ]}
          >
            <Icon name="ellipsis" />
          </Menu>
        </>
      }
    >
      <p className="mb-2 max-w-3xl text-prose text-default">{inline(f.purpose)}</p>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
        <Chip hue={FEATURE[f.state].hue}>{t(FEATURE[f.state].name)}</Chip>
        {f.area && <span>{f.area}</span>}
        <span>{many('{n} requirement|{n} requirements', f.requirements.length)}</span>
        <TestsOf tests={f.tests} />
        <span>
          {t('Updated')} <Ago at={f.updated} />
        </span>
      </div>
      <Tabs
        at={tab}
        tabs={[
          at('', t('Requirements'), f.requirements.length),
          at('doc', t('How it works')),
          at('tests', t('Tests'), f.testList.length),
          at('changes', t('Open changes'), mine.length),
          at('feedback', t('Feedback'), f.said.length),
          at('way', t('Its way')),
          at('history', t('History')),
        ]}
      />
      {tab === '' && (
        <div className="grid grid-cols-1 gap-3">
          {f.new.length > 0 && (
            <Section title={t('Coming')}>
              <div className="grid grid-cols-1 gap-2">
                {f.new.map((c) => (
                  <ComingCard key={c.change + c.name} c={c} />
                ))}
              </div>
            </Section>
          )}
          {f.requirements.map((r) => (
            <RequirementCard key={r.name} r={r} />
          ))}
          {!f.requirements.length && !f.new.length && (
            <p className="text-body text-muted">
              {t('It has no requirement yet. Add them with a change: they become part of the feature when it ships.')}
            </p>
          )}
        </div>
      )}
      {tab === 'doc' && (
        <div className="grid grid-cols-1 gap-8">
          {f.doc.trim() ? <Markdown>{f.doc}</Markdown> : <Written base={base} />}
          {edit && (
            <Button size="sm" className="justify-self-start" onClick={() => setOpen('edit')}>
              {t('Edit')}
            </Button>
          )}
          {f.docs.length > 0 && (
            <Section title={t('Pages about it')}>
              <ul className="grid grid-cols-1 gap-1">
                {f.docs.map((d) => (
                  <li key={d.slug}>
                    <Link href={`/${project.slug}/docs/${d.slug}`} className="text-body text-accent hover:underline">
                      {d.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
      {tab === 'tests' && <TestList tests={f.testList} />}
      {tab === 'changes' && (
        <div className="rounded-card border border-default bg-surface">
          {mine.map((c) => (
            <ChangeRow key={c.ref} change={c} />
          ))}
          {!mine.length && <p className="p-4 text-body text-muted">{t('No open change touches it.')}</p>}
        </div>
      )}
      {tab === 'feedback' && (
        <div className="grid grid-cols-1 gap-5">
          {f.said.map((i) => (
            <Said key={i.ref} input={i} link />
          ))}
          {!f.said.length && <p className="text-body text-muted">{t('Nobody said anything about it yet.')}</p>}
        </div>
      )}
      {tab === 'way' && <TraceView of={f.slug} />}
      {tab === 'history' && <History base={base} />}
      {open === 'edit' && <EditFeature f={f} base={base} onClose={() => setOpen(undefined)} />}
      {open === 'change' && (
        <ChangeEditor
          feature={f.slug}
          onClose={() => setOpen(undefined)}
          onSaved={(ref) => go(`/${project.slug}/changes/${ref}`)}
        />
      )}
      {open === 'feedback' && <AddInput feature={f.slug} onClose={() => setOpen(undefined)} />}
      {open === 'delete' && (
        <Confirm
          title={t('Delete “{name}”?', { name: f.title })}
          yes={t('Delete')}
          onClose={() => setOpen(undefined)}
          onYes={async () => {
            await run(() => ask('DELETE', base))
            go(`/${project.slug}/features`)
          }}
        >
          {t('Its requirements, tests and history go with it. This cannot be undone.')}
        </Confirm>
      )}
    </Page>
  )
}

/** The page the export has for a feature nobody described: made from what is built. */
function Written({ base }: { base: string }) {
  const { data, error } = useData<string>(base + '/document')
  return data === undefined ? <Waiting error={error} /> : <Markdown>{data.replace(/^# .*\n/, '')}</Markdown>
}

function RequirementCard({ r }: { r: Requirement }) {
  const { project } = useHere()
  return (
    <article id={'r-' + r.name} className="scroll-mt-4 rounded-card border border-default bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-soft px-4 py-2.5">
        <h3 className="min-w-0 flex-1 text-h3 text-strong wrap-anywhere">{r.name}</h3>
        {r.next?.map((c) => (
          <Link
            key={c.change}
            href={`/${project.slug}/changes/${c.change}`}
            data-tip={c.title}
            className="hover:underline"
          >
            <Chip hue={OP[c.op].hue}>
              {c.change} {t(OP[c.op].name).toLowerCase()}
            </Chip>
          </Link>
        ))}
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Copy the requirement')}
          onClick={() => copy(`### Requirement: ${r.name}\n\n${r.text}`)}
        >
          <Icon name="copy" />
        </button>
      </header>
      <div className="px-4 py-3">
        <Markdown small>{r.text}</Markdown>
        <Scenarios of={r.scenarios} />
        {r.evidence && (
          <p className="mt-2.5 flex items-start gap-1.5 text-meta text-muted">
            <Icon name="git-pull-request" size="xs" className="mt-0.5" />
            <span className="min-w-0 wrap-anywhere">
              {t('Built in')} {inline(r.evidence)}
            </span>
          </p>
        )}
      </div>
    </article>
  )
}

function Scenarios({ of }: { of: Requirement['scenarios'] }) {
  if (!of.some((s) => s.state)) return null
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-soft pt-2.5">
      {of.map((s) => (
        <li key={s.name} className="flex min-w-0 items-center gap-1.5 text-meta text-muted">
          <TestDot state={s.state} />
          <span className="truncate">{s.name}</span>
        </li>
      ))}
    </ul>
  )
}

function ComingCard({ c }: { c: Coming }) {
  const { project } = useHere()
  return (
    <details className="group rounded-card border border-dashed border-strong bg-surface">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-body">
        <Icon name="chevron-right" className="text-muted transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
        <Link
          href={`/${project.slug}/changes/${c.change}`}
          className="font-mono text-hint text-accent hover:underline"
          data-tip={c.title}
        >
          {c.change}
        </Link>
        <StageMark stage={c.stage} />
      </summary>
      <div className="border-t border-soft px-4 py-3">
        <Markdown small>{c.text ?? ''}</Markdown>
      </div>
    </details>
  )
}

export function TestList({ tests }: { tests: Test[] }) {
  if (!tests.length)
    return (
      <p className="text-body text-muted">
        {t('No test is known. Agents report them as they build; each says which scenario it checks.')}
      </p>
    )
  return (
    <ul className="rounded-card border border-default bg-surface">
      {tests.map((x) => (
        <li
          key={x.id}
          className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-soft px-3 py-1.5 last:border-0"
        >
          <TestDot state={x.state} />
          <span className="min-w-0 flex-1 basis-64">
            <span className="block truncate text-body">{x.title || x.scenario || x.requirement}</span>
            <span className="block truncate text-meta text-muted">
              {x.requirement}
              {x.scenario && ` › ${x.scenario}`}
            </span>
          </span>
          {x.kind && <Chip>{x.kind}</Chip>}
          {x.ref && <span className="max-w-72 truncate font-mono text-hint text-muted">{x.ref}</span>}
        </li>
      ))}
    </ul>
  )
}

function History({ base }: { base: string }) {
  const { edit } = useHere()
  const { data, error } = useData<Revision[]>(base + '/revisions')
  const [shown, setShown] = useState<Revision>()
  if (!data) return <Waiting error={error} />
  if (!data.length) return <p className="text-body text-muted">{t('It never changed since it was added.')}</p>
  return (
    <>
      <ul className="rounded-card border border-default bg-surface">
        {data.map((r) => (
          <li key={r.rev} className="flex min-h-11 items-center gap-3 border-b border-soft px-3 last:border-0">
            <span className="w-10 text-meta text-muted tabular-nums">v{r.rev}</span>
            <span className="min-w-0 flex-1 truncate text-body">{t('Before: {reason}', { reason: r.reason })}</span>
            <span className="hidden text-meta sm:block">
              <Who name={r.by} kind={r.byKind} />
            </span>
            <span className="text-meta text-muted">
              <Ago at={r.at} />
            </span>
            <Button size="sm" variant="ghost" onClick={() => setShown(r)}>
              {t('Look')}
            </Button>
          </li>
        ))}
      </ul>
      {shown && (
        <Dialog
          wide
          title={t('As it was at v{rev}', { rev: shown.rev })}
          onClose={() => setShown(undefined)}
          footer={
            edit && (
              <Button
                variant="primary"
                onClick={async () => {
                  await run(
                    () => ask('POST', `${base}/revisions/${shown.rev}`),
                    t('Restored. What was there is in the history.'),
                  )
                  setShown(undefined)
                }}
              >
                {t('Restore this')}
              </Button>
            )
          }
        >
          <Markdown>{shown.text}</Markdown>
        </Dialog>
      )}
    </>
  )
}

function EditFeature({ f, base, onClose }: { f: FullFeature; base: string; onClose: () => void }) {
  const [title, setTitle] = useState(f.title)
  const [purpose, setPurpose] = useState(f.purpose)
  const [area, setArea] = useState(f.area)
  const [doc, setDoc] = useState(f.doc)
  return (
    <Dialog
      wide
      title={t('Edit the description')}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          onClick={async () => {
            await run(() => ask('PUT', base, { title, purpose, area, doc }), t('Saved.'))
            onClose()
          }}
        >
          {t('Save')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Field label={t('Title')} data-focus value={title} onChange={(e) => setTitle(e.target.value)} />
        <Field label={t('Area')} value={area} onChange={(e) => setArea(e.target.value)} />
        <TextArea label={t('What it is for')} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
        <TextArea
          label={t('How it works')}
          rows={14}
          value={doc}
          onChange={(e) => setDoc(e.target.value)}
          hint={t('For people, in Markdown. It is part of the documentation you export.')}
        />
      </div>
    </Dialog>
  )
}
