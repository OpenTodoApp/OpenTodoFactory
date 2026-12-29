import { useEffect, useState, type ReactNode } from 'react'
import { AddInput } from '../AddInput'
import { ask, useData, type FeatureDelta, type FullChange, type Image, type Priority, type Stage } from '../api'
import { DeltaView } from '../Behaviour'
import { AgentCard } from '../Cards'
import { ChangeEditor } from '../ChangeEditor'
import { Answers, Decided, Pictures, TurnCard, useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { ago, many, t } from '../i18n'
import { inline, Markdown } from '../md'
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
  Ref,
  run,
  STAGE,
  StageMark,
  TextArea,
  useHere,
  Waiting,
} from '../parts'
import { go, Link } from '../router'
import { Said, TraceView } from '../Trace'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** One change: what people get, what to do about it now, how it behaves; and the rest for whoever wants it. */
export default function ChangePage({ name }: { name: string }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: c, error } = useData<FullChange>(`${base}/changes/${encodeURIComponent(name)}`)
  const [open, setOpen] = useState<'edit' | 'hand' | 'delete' | 'feedback'>()
  const make = useMake()
  const [trying, setTrying] = useState<string>()
  useEffect(() => {
    // A number may be an idea or feedback instead.
    if (error?.status === 404 && name.startsWith(project.key + '-')) go(`/${project.slug}/inbox/${name}`, true)
  }, [error, name, project])
  const crumbs = [
    { name: t('Today'), href: `/${project.slug}` },
    { name: t('Plan'), href: `/${project.slug}/pipeline` },
  ]
  if (!c)
    return (
      <Page title={name} crumbs={crumbs}>
        <Waiting error={error} />
      </Page>
    )
  const move = (stage: Stage, said?: string) => run(() => ask('POST', base + '/move', { refs: [c.ref], stage }), said)
  const put = (body: object) => run(() => ask('PUT', `${base}/changes/${c.ref}`, body))
  const done = c.stage === 'shipped' || c.stage === 'dropped'
  const [why, ...more] = c.why.split(/^### (?:What changes\n)?/m)
  const asked = c.decisions.filter((d) => d.state === 'open' || d.state === 'heard')
  const decided = c.decisions.filter((d) => d.state === 'decided')
  const before = c.images.findLast((i) => i.kind === 'before')
  const after = c.images.findLast((i) => i.kind === 'after')
  const others = c.images.filter((i) => i !== before && i !== after)
  const pr = c.links.findLast((l) => l.kind === 'pr' && l.state === 'open')
  const hand = (
    <Button size="lg" variant="primary" onClick={() => setOpen('hand')}>
      <Icon name="play" />
      {t('Hand to an agent')}
    </Button>
  )
  const isOut = (
    <Button
      size="lg"
      variant={pr ? 'secondary' : 'primary'}
      onClick={() => move('shipped', t('Released. What it does is part of the features.'))}
    >
      <Icon name="rocket" />
      {t('It is out')}
    </Button>
  )
  return (
    <Page
      narrow
      title={c.title}
      crumbs={crumbs}
      head={
        <header className="mb-7">
          <div className="flex flex-wrap items-start gap-4">
            <h1 className="min-w-0 flex-1 basis-80 text-[2rem] leading-[1.1] font-[650] tracking-[-0.032em] text-balance text-strong wrap-anywhere sm:text-[2.625rem]">
              {c.title}
            </h1>
            <div className="flex items-center gap-2 pt-1.5">
              {edit && !done && <Button onClick={() => setOpen('edit')}>{t('Edit')}</Button>}
              <Menu
                label={t('More')}
                className="ui-btn ui-btn--secondary ui-btn--icon ui-btn--md"
                items={[
                  {
                    name: t('Copy the brief'),
                    icon: 'copy',
                    do: () => void run(async () => copy(await ask<string>('GET', `${base}/brief?ref=${c.ref}`))),
                  },
                  ...(edit
                    ? [
                        ...(['next', 'backlog', 'building', 'review', 'release', 'shipped', 'dropped'] as Stage[])
                          .filter((s) => s !== c.stage && c.stage !== 'shipped')
                          .map((s) => ({ name: t(STAGE[s].name), icon: STAGE[s].icon, do: () => void move(s) })),
                        { name: t('Have it tried'), icon: 'eye' as const, do: () => setTrying(c.trial) },
                        c.stage !== 'shipped' && {
                          name: t('Delete'),
                          icon: 'trash-2' as const,
                          danger: true,
                          do: () => setOpen('delete'),
                        },
                      ]
                    : []),
                ]}
              >
                <Icon name="ellipsis" />
              </Menu>
            </div>
          </div>
          {(c.summary || c.gist) && (
            <p className="mt-3.5 max-w-3xl text-[1.1875rem] leading-[1.55] text-default wrap-anywhere">
              {inline(c.summary || c.gist, true)}
            </p>
          )}
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-body text-muted">
            {c.left ? (
              <span className="font-medium text-warning">{t('Unfinished')}</span>
            ) : (
              <StageMark stage={c.stage} />
            )}
            {edit && !done ? (
              <Menu
                label={t('Priority')}
                className="inline-flex items-center gap-2 hover:text-default"
                items={PRIORITIES.map((p: Priority) => ({
                  name: t(PRIORITY[p].name),
                  on: p === c.priority,
                  do: () => void put({ priority: p }),
                }))}
              >
                <PriorityMark value={c.priority} />
                {t(PRIORITY[c.priority].name)}
              </Menu>
            ) : null}
            {c.features.slice(0, 4).map((f) => (
              <Link key={f} href={`/${project.slug}/features/${f}`} className="hover:text-default hover:underline">
                {f}
              </Link>
            ))}
            {c.links.map((l) => (
              <LinkMark key={l.url} link={l} />
            ))}
            <span className="inline-flex items-center gap-2">
              <Ref>{c.ref}</Ref>
              <Ago at={c.shipped || c.updated} />
            </span>
          </p>
        </header>
      }
    >
      <div className="grid grid-cols-1 gap-12">
        <div className="grid grid-cols-1 gap-5">
          {(before || after) && (
            <div className={`relative grid gap-5 ${before && after ? 'md:grid-cols-2' : ''}`}>
              {before && <Look i={before} name={after ? t('Before') : ''} />}
              {before && after && (
                <span className="panel absolute top-1/2 left-1/2 z-raised grid size-11 -translate-1/2 place-items-center rounded-full bg-raised text-accent max-md:hidden">
                  <Icon name="arrow-right" />
                </span>
              )}
              {after && <Look i={after} name={before ? t('After') : ''} lit />}
            </div>
          )}
          {c.stage === 'proposed' && (
            <Ask title={t('Shall the team build it?')} said={<Advice of={c} />}>
              {edit && <Answers turn={make.proposed(c)} />}
            </Ask>
          )}
          {(c.stage === 'next' || c.stage === 'backlog') && (
            <Ask
              title={c.waits.length ? t('It waits for something else') : t('It is ready to be built')}
              said={
                c.waits.length ? (
                  <span>
                    {t('These have to go out first:')}{' '}
                    {c.waits.map((r) => (
                      <Link key={r} href={`/${project.slug}/changes/${r}`} className="me-2 text-accent hover:underline">
                        {r}
                      </Link>
                    ))}
                  </span>
                ) : (
                  t('An agent gets the whole brief: what to do, how it has to behave, and what to check.')
                )
              }
            >
              {edit && hand}
            </Ask>
          )}
          {c.work && <AgentCard change={c} asks={asked[0]} title={false} />}
          {c.left && (
            <Ask
              title={t('Begun, and nobody is on it')}
              said={t('Hand it to an agent to go on from where it stands, or say that it is out already.')}
            >
              {edit && (
                <div className="flex flex-wrap gap-2.5">
                  {hand}
                  <Button size="lg" onClick={() => move('shipped')}>
                    {t('It is out')}
                  </Button>
                </div>
              )}
            </Ask>
          )}
          {c.stage === 'review' && (
            <Ask
              title={t('It is built. Have a look')}
              said={
                c.quality.scenarios
                  ? t('{passing} of {all} checks pass.', { passing: c.quality.passing, all: c.quality.scenarios })
                  : t('Read what was made, then let it go out.')
              }
            >
              <div className="flex flex-wrap gap-2.5">
                {pr && (
                  <a
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="ui-btn ui-btn--primary ui-btn--lg"
                  >
                    <Icon name="git-pull-request" />
                    {t('Open the pull request')}
                  </a>
                )}
                {edit && isOut}
              </div>
            </Ask>
          )}
          {c.stage === 'release' && (
            <Ask
              title={t('Ready, waiting for the release')}
              said={t('It is built and checked. Say so once it is out.')}
            >
              {edit && isOut}
            </Ask>
          )}
          {c.stage === 'shipped' &&
            (c.trial ? (
              <TurnCard turn={{ ...make.trial(c), more: undefined }} side={false} />
            ) : (
              <Ask title={t('It is out')} said={t('What people make of it becomes the next idea.')}>
                {edit && (
                  <Button size="lg" onClick={() => setOpen('feedback')}>
                    <Icon name="message-square" />
                    {t('Say how it turned out')}
                  </Button>
                )}
              </Ask>
            ))}
          {asked.map((d) => (
            <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
          ))}
        </div>
        <section className="grid grid-cols-1 gap-5">
          <h2 className="text-h2 text-strong">{done ? t('What people notice') : t('What people will notice')}</h2>
          {c.requirements.length < 3 ? (
            <div className="grid grid-cols-1 gap-10">
              {c.requirements.map((d, n) => (
                <DeltaView
                  key={n}
                  d={d}
                  title={c.requirements.length > 1 || d.op !== 'modify'}
                  feature={<Of d={d} />}
                />
              ))}
            </div>
          ) : (
            <div className="panel overflow-hidden">
              {c.requirements.map((d, n) => (
                <Fold
                  key={n}
                  open={!n}
                  title={
                    <>
                      {d.name}
                      {d.newName && ` → ${d.newName}`}
                    </>
                  }
                  aside={
                    <span data-hue={OP[d.op].hue} className="text-meta font-medium text-hue">
                      {t(OP[d.op].name)}
                    </span>
                  }
                >
                  <DeltaView d={d} title={false} />
                </Fold>
              ))}
            </div>
          )}
        </section>
        <div className="grid grid-cols-1 items-start gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          {c.stage !== 'dropped' && (
            <section>
              <h2 className="mb-5 text-h2 text-strong">{t('Its way out')}</h2>
              <Road c={c} />
            </section>
          )}
          <section className={c.stage === 'dropped' ? 'lg:col-span-2' : ''}>
            <h2 className="mb-5 text-h2 text-strong">{t('For the details')}</h2>
            <div className="panel overflow-hidden">
              <Fold title={t('Why it came up')}>
                <Markdown>{[why, ...more].join('\n### ')}</Markdown>
              </Fold>
              {c.said.length > 0 && (
                <Fold title={t('What people said')} aside={<Count n={c.said.length} />}>
                  <div className="grid grid-cols-1 gap-4">
                    {c.said.map((i) => (
                      <Said key={i.ref} input={i} link />
                    ))}
                  </div>
                </Fold>
              )}
              {decided.length > 0 && (
                <Fold title={t('What was chosen')} aside={<Count n={decided.length} />}>
                  <Decided all={decided} />
                </Fold>
              )}
              <Fold title={t('The exact requirements')} aside={<Count n={c.requirements.length} />}>
                {c.requirements.map((d, n) => (
                  <div key={n} className="border-b border-soft py-4 first:pt-0 last:border-0">
                    <p className="mb-2 flex items-baseline gap-3 text-body font-medium text-strong">
                      <span className="min-w-0 flex-1 wrap-anywhere">{d.name}</span>
                      <Of d={d} />
                    </p>
                    <Markdown small>{d.text ?? ''}</Markdown>
                  </div>
                ))}
              </Fold>
              {c.design.trim() && (
                <Fold title={t('How it is built')}>
                  <Markdown>{c.design}</Markdown>
                </Fold>
              )}
              {c.taskList.trim() && (
                <Fold title={t('Tasks')} aside={<Progress done={c.done} all={c.tasks} />}>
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
              )}
              {(edit || others.length > 0) && (
                <Fold title={t('Pictures')} open={others.length > 0} aside={<Count n={c.images.length} />}>
                  <Pictures of={c.ref} images={c.images} />
                </Fold>
              )}
              <Fold title={t('Everything that happened')}>
                <TraceView of={c.ref} one />
              </Fold>
            </div>
          </section>
        </div>
      </div>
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

const Count = ({ n }: { n: number }) => <span className="text-meta text-muted tabular-nums">{n}</span>

function Of({ d }: { d: FeatureDelta }) {
  const { project } = useHere()
  return (
    <Link href={`/${project.slug}/features/${d.feature}`} className="text-meta font-normal text-muted hover:underline">
      {d.feature}
    </Link>
  )
}

/** The one thing to do about it now. */
function Ask({ title, said, children }: { title: string; said: ReactNode; children?: ReactNode }) {
  return (
    <section
      className="panel panel--up flex flex-wrap items-center gap-x-8 gap-y-5 p-6 sm:px-7"
      style={{
        backgroundImage:
          'linear-gradient(100deg, color-mix(in oklab, var(--ot-accent-text) 14%, transparent), transparent 62%)',
      }}
    >
      <div className="min-w-0 flex-1 basis-80">
        <h2 className="text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] text-strong">{title}</h2>
        <div className="mt-1.5 max-w-xl text-prose text-default">{said}</div>
      </div>
      {children}
    </section>
  )
}

function Advice({ of: c }: { of: FullChange }) {
  return (
    <p className="flex gap-2.5">
      <Icon name="sparkles" className="mt-1 text-accent" />
      <span>
        <strong className="font-semibold text-strong">
          {c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by })}
        </strong>{' '}
        {c.summary ? inline(c.gist, true) : t('Nobody builds it until you say so.')}
      </span>
    </p>
  )
}

function Look({ i, name, lit }: { i: Image; name: string; lit?: boolean }) {
  const { project } = useHere()
  const src = `/api/v1/projects/${project.slug}/images/${i.id}`
  return (
    <figure className={`panel flex flex-col overflow-hidden ${lit ? 'outline-1 outline-(--ot-accent-text)/50' : ''}`}>
      {name && (
        <figcaption className={`px-5 pt-4 text-body font-semibold ${lit ? 'text-accent' : 'text-muted'}`}>
          {name}
        </figcaption>
      )}
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className={`grid min-h-52 flex-1 place-items-center p-6 ${lit ? 'stage-lit' : ''}`}
      >
        <img src={src} alt={i.label || name} className="max-h-112 max-w-full rounded-control object-contain" />
      </a>
      {i.label && <p className="border-t border-soft px-5 py-3.5 text-body text-default">{i.label}</p>}
    </figure>
  )
}

/** Where it is between a yes and being out, and what comes next. */
function Road({ c }: { c: FullChange }) {
  const at = { proposed: 0, backlog: 1, next: 1, building: 1, review: 2, release: 3, shipped: 4, dropped: 0 }[c.stage]
  const q = c.quality
  const steps = [
    { name: t('Someone says yes'), said: at ? t('Done') : t('It waits for you') },
    {
      name: t('An agent builds it'),
      said: c.work
        ? t('{who} is on it', { who: c.work.who })
        : c.tasks
          ? t('{done} of {all} tasks done', { done: c.done, all: c.tasks })
          : '',
    },
    {
      name: t('It is checked'),
      said: q.scenarios
        ? q.passing + q.failing
          ? t('{passing} of {all} checks pass.', { passing: q.passing, all: q.scenarios })
          : many('One check, for what is described above|{n} checks, one for each behaviour above', q.scenarios)
        : t('No check is planned'),
    },
    { name: t('It goes out'), said: c.shipped ? ago(c.shipped) : t('With a release') },
    ...(c.trial ? [{ name: t('You try it'), said: c.trial }] : []),
  ]
  return (
    <ol>
      {steps.map((s, n) => (
        <li key={s.name} className="relative flex gap-4 pb-6 last:pb-0" aria-current={n === at ? 'step' : undefined}>
          {n < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={`absolute top-9 bottom-1 left-3.75 w-px ${n < at ? 'bg-accent' : 'bg-(--ot-border)'}`}
            />
          )}
          <span
            className={`grid size-7.5 shrink-0 place-items-center rounded-full text-meta font-semibold ${n < at ? 'bg-accent-soft text-accent' : n === at ? 'bg-accent text-on-accent' : 'bg-raised text-muted inset-ring inset-ring-(--ot-border)'}`}
          >
            {n < at ? <Icon name="check" /> : n + 1}
          </span>
          <span className="min-w-0">
            <span className={`block text-body font-medium ${n > at ? 'text-default' : 'text-strong'}`}>{s.name}</span>
            <span className="block text-body text-muted wrap-anywhere">{s.said}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
