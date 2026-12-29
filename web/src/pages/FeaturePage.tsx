import { useEffect, useState } from 'react'
import {
  ask,
  useData,
  type Change,
  type Coming,
  type Decision,
  type FullFeature,
  type Image,
  type Requirement,
  type Revision,
  type Test,
} from '../api'
import { Behaviours } from '../Behaviour'
import { Decided, Pictures } from '../Decide'
import { DropPictures } from '../Drop'
import { many, t } from '../i18n'
import { Row } from '../List'
import { inline, Markdown } from '../md'
import {
  Ago,
  Confirm,
  copy,
  Dialog,
  Fold,
  Menu,
  Page,
  Ref,
  run,
  Section,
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
  const [open, setOpen] = useState<'edit' | 'delete'>()
  const ready = !!f
  useEffect(() => {
    if (ready && wanted) document.getElementById('r-' + wanted)?.scrollIntoView({ block: 'start' })
  }, [ready, wanted])
  const crumbs = [
    { name: t('Features'), href: `/${project.slug}/features` },
    ...(f?.area ? [{ name: f.area, href: `/${project.slug}/features?area=${encodeURIComponent(f.area)}` }] : []),
  ]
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
      lead={inline(f.purpose, true)}
      crumbs={crumbs}
      actions={
        <>
          {edit && (
            <>
              <Button onClick={() => go(`/${project.slug}/new?kind=feedback&feature=${f.slug}`)}>
                <Icon name="message-square" />
                {t('Give feedback')}
              </Button>
              <Button variant="primary" onClick={() => go(`/${project.slug}/edit/new?feature=${f.slug}`)}>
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
              { name: t('History'), icon: 'history', do: () => go(here + '?tab=history') },
              edit && { name: t('Edit the description'), icon: 'notebook-pen', do: () => setOpen('edit') },
              edit && { name: t('Delete'), icon: 'trash-2', danger: true, do: () => setOpen('delete') },
            ]}
          >
            <Icon name="ellipsis" />
          </Menu>
        </>
      }
    >
      <div className="-mt-2 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
        <Chip hue={FEATURE[f.state].hue}>{t(FEATURE[f.state].name)}</Chip>
        <TestsOf tests={f.tests} />
      </div>
      <Tabs
        at={tab}
        tabs={[
          at('', t('What it does'), f.requirements.length),
          at('doc', t('How it works')),
          at('changes', t('Changes'), mine.length),
          at('tests', t('Tests'), once(f.testList).length),
          at('decisions', t('Decisions')),
          at('feedback', t('Feedback'), f.said.length),
        ]}
      />
      {tab === '' && (
        <div className="grid grid-cols-1 gap-6">
          {f.new.length > 0 && (
            <Section title={t('Coming')}>
              <div className="panel overflow-hidden">
                {f.new.map((c) => (
                  <ComingCard key={c.change + c.name} c={c} />
                ))}
              </div>
            </Section>
          )}
          <div className={f.requirements.length ? 'panel overflow-hidden' : ''}>
            {f.requirements.map((r) => (
              <RequirementCard key={r.name} r={r} open={f.requirements.length < 3 || r.name === wanted} />
            ))}
          </div>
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
      {tab === 'decisions' && <Chosen of={f.slug} />}
      {tab === 'tests' && <TestList tests={f.testList} />}
      {tab === 'changes' && (
        <div>
          <div className="panel overflow-hidden">
            {mine.map((c) => (
              <div key={c.ref} className="border-t border-soft first:border-0">
                <Row change={c} />
              </div>
            ))}
            {!mine.length && <p className="px-4 py-3 text-body text-muted">{t('No open change touches it.')}</p>}
          </div>
          <div className="panel mt-5 overflow-hidden">
            <Fold title={t('How it came to be')}>
              <TraceView of={f.slug} />
            </Fold>
          </div>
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
      {tab === 'history' && <History base={base} />}
      {open === 'edit' && <EditFeature f={f} base={base} onClose={() => setOpen(undefined)} />}
      <DropPictures of={f.slug} />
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

function Chosen({ of }: { of: string }) {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const { data, error } = useData<Decision[]>(`${base}/decisions?ref=${of}`)
  const { data: images } = useData<Image[]>(`${base}/images?ref=${of}`)
  if (!data) return <Waiting error={error} />
  return (
    <div className="grid grid-cols-1 gap-6">
      {data.length ? (
        <div className="panel overflow-hidden">
          <Decided all={data} />
        </div>
      ) : (
        <p className="text-body text-muted">{t('No decision yet')}</p>
      )}
      <Section title={t('Pictures')}>
        <Pictures of={of} images={images ?? []} />
      </Section>
    </div>
  )
}

/** The page the export has for a feature nobody described: made from what is built. */
function Written({ base }: { base: string }) {
  const { data, error } = useData<string>(base + '/document')
  return data === undefined ? <Waiting error={error} /> : <Markdown>{data.replace(/^# .*\n/, '')}</Markdown>
}

function RequirementCard({ r, open }: { r: Requirement; open: boolean }) {
  const { project } = useHere()
  return (
    <Fold
      id={'r-' + r.name}
      open={open}
      title={r.name}
      aside={
        !!r.next?.length && (
          <Link
            href={`/${project.slug}/changes/${r.next[0].change}`}
            data-tip={r.next.map((c) => c.change + ' ' + c.title).join(', ')}
          >
            <Chip hue="orange">{t('Changing')}</Chip>
          </Link>
        )
      }
    >
      <Behaviours text={r.text} scenarios={r.scenarios} />
      <div className="mt-2.5 flex items-center gap-2 text-meta text-muted">
        <span className="min-w-0 flex-1 wrap-anywhere">
          {r.evidence && (
            <>
              {t('Built in')} {inline(r.evidence)}
            </>
          )}
        </span>
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Copy the requirement')}
          onClick={() => copy(`### Requirement: ${r.name}\n\n${r.text}`)}
        >
          <Icon name="copy" />
        </button>
      </div>
    </Fold>
  )
}

function ComingCard({ c }: { c: Coming }) {
  const { project } = useHere()
  return (
    <Fold
      title={c.name}
      aside={
        <Link href={`/${project.slug}/changes/${c.change}`} data-tip={c.title} className="hover:underline">
          <Ref>{c.change}</Ref>
        </Link>
      }
    >
      <Behaviours text={c.text ?? ''} scenarios={[]} />
    </Fold>
  )
}

/** once puts what one test checks together: a test is one, however many cases it checks. */
export function once(tests: Test[]): Test[][] {
  const all = new Map<string, Test[]>()
  for (const x of tests) {
    const k = x.ref ? `${x.feature} ${x.ref}` : String(x.id)
    all.set(k, [...(all.get(k) ?? []), x])
  }
  return [...all.values()]
}

export function TestList({ tests }: { tests: Test[] }) {
  if (!tests.length)
    return (
      <p className="text-body text-muted">
        {t('No test is known. Agents report them as they build; each says which scenario it checks.')}
      </p>
    )
  return (
    <ul className="panel">
      {once(tests).map((cases) => {
        const x = cases[0]!
        return (
          <li
            key={x.id}
            className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-soft px-4 py-1.5 last:border-0"
          >
            <TestDot state={x.state} />
            <span className="min-w-0 flex-1 basis-64">
              <span className="block truncate text-body">
                {cases.length > 1
                  ? many('One test for one case|One test for {n} cases', cases.length)
                  : x.title || x.scenario || x.requirement}
              </span>
              {cases.map((c) => (
                <span key={c.id} className="block truncate text-meta text-muted">
                  {c.requirement}
                  {c.scenario && ` › ${c.scenario}`}
                </span>
              ))}
            </span>
            {x.kind && <Chip>{x.kind}</Chip>}
            {x.ref && <span className="max-w-72 truncate font-mono text-hint text-muted">{x.ref}</span>}
          </li>
        )
      })}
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
      <ul className="panel">
        {data.map((r) => (
          <li key={r.rev} className="flex min-h-10 items-center gap-3 border-b border-soft px-4 last:border-0">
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
