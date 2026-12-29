import { useEffect, useState } from 'react'
import { AddInput } from '../AddInput'
import { ask, useData, type FeatureDelta, type FullChange, type Priority, type Stage } from '../api'
import { ChangeEditor } from '../ChangeEditor'
import { Decided, Pictures, TurnCard, useMake } from '../Decide'
import { diff } from '../diff'
import { HandOff } from '../HandOff'
import { t } from '../i18n'
import { Markdown } from '../md'
import {
  Ago,
  Confirm,
  copy,
  Dialog,
  Fold,
  LinkMark,
  Menu,
  OP,
  Page,
  PRIORITIES,
  PRIORITY,
  PriorityMark,
  Progress,
  QualityBar,
  Ref,
  run,
  Section,
  STAGE,
  StageMark,
  Tabs,
  TestDot,
  TextArea,
  useHere,
  Waiting,
  WorkLine,
} from '../parts'
import { go, Link, usePlace } from '../router'
import { Said, TraceView } from '../Trace'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'

export default function ChangePage({ name }: { name: string }) {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const tab = query.get('tab') ?? ''
  const base = `/projects/${project.slug}`
  const { data: c, error } = useData<FullChange>(`${base}/changes/${encodeURIComponent(name)}`)
  const [open, setOpen] = useState<'edit' | 'hand' | 'delete' | 'feedback'>()
  const make = useMake()
  const [trying, setTrying] = useState<string>()
  useEffect(() => {
    // A number may be an idea or feedback instead.
    if (error?.status === 404 && name.startsWith(project.key + '-')) go(`/${project.slug}/inbox/${name}`, true)
  }, [error, name, project])
  const crumbs = [{ name: t('Plan'), href: `/${project.slug}/pipeline` }]
  if (!c)
    return (
      <Page title={name} crumbs={crumbs}>
        <Waiting error={error} />
      </Page>
    )
  const move = (stage: Stage) => run(() => ask('POST', base + '/move', { refs: [c.ref], stage }))
  const put = (body: object) => run(() => ask('PUT', `${base}/changes/${c.ref}`, body))
  const done = c.stage === 'shipped' || c.stage === 'dropped'
  const here = `/${project.slug}/changes/${c.ref}`
  const [why, ...more] = c.why.split(/^### (?:What changes\n)?/m)
  return (
    <Page
      title={c.title}
      crumbs={crumbs}
      wide
      actions={
        edit && (
          <>
            {c.stage === 'proposed' && (
              <Button size="sm" variant="primary" onClick={() => move('next')}>
                <Icon name="check" />
                {t('Accept')}
              </Button>
            )}
            {!done && (
              <Button
                size="sm"
                variant={c.stage === 'proposed' ? 'secondary' : 'primary'}
                onClick={() => setOpen('hand')}
              >
                <Icon name="bot" />
                {t('Hand to an agent')}
              </Button>
            )}
            {c.stage === 'shipped' && (
              <Button size="sm" variant="primary" onClick={() => setOpen('feedback')}>
                <Icon name="message-square" />
                {t('Say how it turned out')}
              </Button>
            )}
            {!done && (
              <Button size="sm" onClick={() => setOpen('edit')}>
                {t('Edit')}
              </Button>
            )}
            <Menu
              label={t('More')}
              items={[
                {
                  name: t('Copy the brief'),
                  icon: 'copy',
                  do: () => void run(async () => copy(await ask<string>('GET', `${base}/brief?ref=${c.ref}`))),
                },
                ...(['next', 'backlog', 'building', 'review', 'release', 'shipped', 'dropped'] as Stage[])
                  .filter((s) => s !== c.stage && c.stage !== 'shipped')
                  .map((s) => ({ name: t(STAGE[s].name), icon: STAGE[s].icon, do: () => void move(s) })),
                { name: t('Have it tried'), icon: 'eye', do: () => setTrying(c.trial) },
                c.stage !== 'shipped' && {
                  name: t('Delete'),
                  icon: 'trash-2',
                  danger: true,
                  do: () => setOpen('delete'),
                },
              ]}
            >
              <Icon name="ellipsis" />
            </Menu>
          </>
        )
      }
    >
      <Tabs
        at={tab}
        tabs={[
          { id: '', name: t('What changes'), href: here },
          { id: 'way', name: t('Its way'), href: here + '?tab=way' },
        ]}
      />
      {tab === 'way' ? (
        <TraceView of={c.ref} one />
      ) : (
        <div className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="grid min-w-0 content-start gap-7">
            {c.stage === 'proposed' && (
              <Notice>{t('{name} proposes this. Nobody builds it until someone says yes.', { name: c.by })}</Notice>
            )}
            {c.stage === 'shipped' && c.trial && <TurnCard turn={{ ...make.trial(c), more: undefined }} />}
            {c.stage !== 'shipped' && c.trial && (
              <Notice>{t('When it is out, somebody tries: {what}', { what: c.trial })}</Notice>
            )}
            {c.decisions
              .filter((d) => d.state === 'open' || d.state === 'heard')
              .map((d) => (
                <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
              ))}
            {c.work && (
              <div className="rounded-control border border-default bg-sunken px-3 py-2">
                <WorkLine change={c} />
                {c.work.note && !c.work.quiet && <span className="sr-only">{c.work.note}</span>}
              </div>
            )}
            {c.said.length > 0 && (
              <Section title={t('What people said')}>
                <div className="grid grid-cols-1 gap-4">
                  {c.said.map((i) => (
                    <Said key={i.ref} input={i} link />
                  ))}
                </div>
              </Section>
            )}
            <Section title={t('Why')}>
              <Markdown>{why}</Markdown>
              {more.length > 0 && (
                <div className="mt-3">
                  <Fold title={t('In detail')}>
                    <Markdown small>{more.join('\n### ')}</Markdown>
                  </Fold>
                </div>
              )}
            </Section>
            {c.images.length > 0 && (
              <Section title={t('How it looks')}>
                <Pictures of={c.ref} images={c.images} />
              </Section>
            )}
            <Section title={t('Requirements')} count={c.requirements.length}>
              {c.requirements.map((d, n) => (
                <DeltaCard key={n} d={d} open={c.requirements.length === 1} />
              ))}
            </Section>
            <div>
              {c.design.trim() && (
                <Fold title={t('Design')}>
                  <Markdown>{c.design}</Markdown>
                </Fold>
              )}
              <Fold title={t('Tasks')} open={!!c.work || c.tasks < 6} aside={<Progress done={c.done} all={c.tasks} />}>
                <Markdown
                  small
                  onTick={
                    edit && !done
                      ? (line) =>
                          void put({
                            tasks: c.taskList.replace(
                              line,
                              line.replace(/\[([ xX])\]/, (_, x: string) => (x === ' ' ? '[x]' : '[ ]')),
                            ),
                          })
                      : undefined
                  }
                >
                  {c.taskList}
                </Markdown>
              </Fold>
              {c.decisions.some((d) => d.state === 'decided') && (
                <Fold title={t('Decisions')} open={c.decisions.length < 4}>
                  <Decided all={c.decisions.filter((d) => d.state === 'decided')} />
                </Fold>
              )}
              {!c.images.length && edit && (
                <Fold title={t('Pictures')}>
                  <Pictures of={c.ref} images={c.images} />
                </Fold>
              )}
            </div>
          </div>
          <aside className="order-first lg:order-none">
            <dl className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-body lg:sticky lg:top-0">
              <Fact name={t('Stage')}>{c.left ? t('Unfinished') : <StageMark stage={c.stage} />}</Fact>
              <Fact name={t('Priority')}>
                {edit && !done ? (
                  <Menu
                    label={t('Priority')}
                    className="ui-btn ui-btn--ghost ui-btn--sm -ms-2 justify-start"
                    items={PRIORITIES.map((p: Priority) => ({
                      name: t(PRIORITY[p].name),
                      on: p === c.priority,
                      do: () => void put({ priority: p }),
                    }))}
                  >
                    <PriorityMark value={c.priority} />
                    {t(PRIORITY[c.priority].name)}
                  </Menu>
                ) : (
                  <PriorityMark value={c.priority} />
                )}
              </Fact>
              <Fact name={t('Features')}>
                <span className="grid grid-cols-1 gap-1">
                  {c.features.map((f) => (
                    <Link
                      key={f}
                      href={`/${project.slug}/features/${f}`}
                      className="truncate text-accent hover:underline"
                    >
                      {f}
                    </Link>
                  ))}
                </span>
              </Fact>
              {c.waits.length > 0 && (
                <Fact name={t('Waits for')}>
                  <span className="flex flex-wrap gap-2">
                    {c.waits.map((r) => (
                      <Link key={r} href={`/${project.slug}/changes/${r}`} className="hover:underline">
                        <Ref>{r}</Ref>
                      </Link>
                    ))}
                  </span>
                </Fact>
              )}
              {c.quality.scenarios > 0 && (
                <Fact name={t('Tests')}>
                  <QualityBar q={c.quality} />
                </Fact>
              )}
              {c.links.length > 0 && (
                <Fact name={t('Work')}>
                  <span className="flex flex-wrap gap-1.5">
                    {c.links.map((l) => (
                      <LinkMark key={l.url} link={l} />
                    ))}
                  </span>
                </Fact>
              )}
              <Fact name={t('Number')}>
                <Ref>{c.ref}</Ref>
              </Fact>
              <Fact name={c.shipped ? t('Shipped') : t('Updated')}>
                <Ago at={c.shipped || c.updated} />
              </Fact>
            </dl>
          </aside>
        </div>
      )}
      {trying !== undefined && (
        <Dialog
          title={t('Have it tried')}
          onClose={() => setTrying(undefined)}
          footer={
            <Button
              variant="primary"
              onClick={async () => {
                await run(() => ask('PUT', `${base}/changes/${c.ref}/trial`, { try: trying }))
                setTrying(undefined)
              }}
            >
              {t('Save')}
            </Button>
          }
        >
          <TextArea
            label={t('What a person has to try')}
            data-focus
            rows={2}
            value={trying}
            onChange={(e) => setTrying(e.target.value)}
            hint={t('Such as: reminders on an iPhone. It comes up on Today once the change is out.')}
          />
        </Dialog>
      )}
      {open === 'edit' && <ChangeEditor change={c} onClose={() => setOpen(undefined)} />}
      {open === 'hand' && <HandOff refs={[c.ref]} onClose={() => setOpen(undefined)} />}
      {open === 'feedback' && <AddInput feature={c.features[0]} change={c.ref} onClose={() => setOpen(undefined)} />}
      {open === 'delete' && (
        <Confirm
          title={t('Delete {ref}?', { ref: c.ref })}
          yes={t('Delete')}
          onClose={() => setOpen(undefined)}
          onYes={async () => {
            await run(() => ask('DELETE', `${base}/changes/${c.ref}`))
            go(`/${project.slug}/pipeline`)
          }}
        >
          {t('It goes with its requirements, tasks and links. To keep it on record, move it to Dropped.')}
        </Confirm>
      )}
    </Page>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="self-start pt-0.5 text-meta text-muted">{name}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

function DeltaCard({ d, open }: { d: FeatureDelta; open: boolean }) {
  const { project } = useHere()
  const [whole, setWhole] = useState(false)
  const lines = d.op === 'modify' && d.before && d.text ? diff(d.before, d.text) : undefined
  return (
    <Fold
      open={open}
      title={
        <>
          {d.name}
          {d.newName && ` → ${d.newName}`}
        </>
      }
      aside={<Chip hue={OP[d.op].hue}>{t(OP[d.op].name)}</Chip>}
    >
      <p className="mb-2 flex flex-wrap gap-x-4 text-meta text-muted">
        <Link href={`/${project.slug}/features/${d.feature}`} className="hover:underline">
          {d.feature}
        </Link>
        {lines && (
          <button type="button" className="text-accent hover:underline" onClick={() => setWhole(!whole)}>
            {whole ? t('Show the difference') : t('Show the whole text')}
          </button>
        )}
      </p>
      {(d.text || lines) && (
        <div>
          {lines && !whole ? (
            <div className="text-body">
              {lines.map((l, n) => (
                <p
                  key={n}
                  className={`min-h-3 rounded-chip px-2 py-0.5 wrap-anywhere whitespace-pre-wrap ${l.op === '+' ? 'bg-success-soft text-on-success-soft' : l.op === '-' ? 'bg-danger-soft text-on-danger-soft line-through' : 'text-muted'}`}
                >
                  {l.text.replace(/^#{2,4}\s+/, '').replaceAll('**', '')}
                </p>
              ))}
            </div>
          ) : (
            <Markdown small>{d.text ?? ''}</Markdown>
          )}
          {d.scenarios.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-soft pt-2.5">
              {d.scenarios.map((s) => (
                <li key={s.name} className="flex min-w-0 items-center gap-1.5 text-meta text-muted">
                  <TestDot state={s.state} />
                  <span className="truncate">{s.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Fold>
  )
}
