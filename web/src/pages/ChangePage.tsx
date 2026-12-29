import { useEffect, useState, type ReactNode } from 'react'
import {
  ask,
  useData,
  type Change,
  type FeatureDelta,
  type FullChange,
  type Image,
  type Priority,
  type Stage,
} from '../api'
import { DeltaView, Noticed } from '../Behaviour'
import { ChangeEditor } from '../ChangeEditor'
import { Answers, Decided, Pictures, TurnCard, useMake } from '../Decide'
import { HandOff } from '../HandOff'
import { t, when } from '../i18n'
import {
  AtWork,
  Comment,
  Head,
  Label,
  Sheet,
  StageIcon,
  Standing,
  State,
  Talk,
  useAreas,
  Verdict,
  type Check,
} from '../List'
import { inline, Markdown } from '../md'
import {
  Ago,
  Confirm,
  copy,
  Dialog,
  Empty,
  LinkMark,
  Menu,
  Page,
  PRIORITIES,
  PRIORITY,
  PriorityMark,
  run,
  STAGE,
  Tabs,
  TextArea,
  useHere,
  Waiting,
  Who,
} from '../parts'
import { plain } from '../plain'
import { go, Link, usePlace } from '../router'
import { History, TraceView } from '../Trace'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** One change, as a pull request is read: what it is, what speaks for it, what to do now; the rest in tabs. */
export default function ChangePage({ name }: { name: string }) {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const tab = query.get('tab') ?? ''
  const base = `/projects/${project.slug}`
  const { data: c, error } = useData<FullChange>(`${base}/changes/${encodeURIComponent(name)}`)
  const { data: active } = useData<Change[]>(base + '/changes')
  const areas = useAreas()
  const [open, setOpen] = useState<'edit' | 'hand' | 'delete' | 'release'>()
  const make = useMake()
  const [trying, setTrying] = useState<string>()
  useEffect(() => {
    // A number may be an idea or feedback instead.
    if (error?.status === 404 && name.startsWith(project.key + '-')) go(`/${project.slug}/inbox/${name}`, true)
  }, [error, name, project])
  if (!c)
    return (
      <Page title={name} head={<></>}>
        <Waiting error={error} />
      </Page>
    )
  const here = `/${project.slug}/changes/${c.ref}`
  const move = (stage: Stage, said?: string) => run(() => ask('POST', base + '/move', { refs: [c.ref], stage }), said)
  const put = (body: object) => run(() => ask('PUT', `${base}/changes/${c.ref}`, body))
  const done = c.stage === 'shipped' || c.stage === 'dropped'
  const why = c.why.replace(/^### What changes\n/m, '')
  const asked = c.decisions.filter((d) => d.state === 'open' || d.state === 'heard')
  const decided = c.decisions.filter((d) => d.state === 'decided')
  const stage = c.left
    ? { name: t('Unfinished'), icon: 'circle-dashed' as const, hue: 'yellow' as const }
    : STAGE[c.stage]
  const to = (ref: string) => `/${project.slug}/changes/${ref}`
  const none = <span className="text-muted">{t('None')}</span>
  const tabs = [
    { id: '', name: t('Overview'), href: here, icon: 'message-square' as const },
    {
      id: 'requirements',
      name: t('Requirements'),
      href: here + '?tab=requirements',
      count: c.requirements.length,
      icon: 'layers' as const,
    },
    {
      id: 'tasks',
      name: t('Tasks'),
      href: here + '?tab=tasks',
      count: c.tasks ? `${c.done}/${c.tasks}` : undefined,
      icon: 'list-checks' as const,
    },
    ...(c.design.trim()
      ? [{ id: 'design', name: t('How it is built'), href: here + '?tab=design', icon: 'file-text' as const }]
      : []),
    { id: 'way', name: t('Its whole way'), href: here + '?tab=way', icon: 'history' as const },
  ]
  return (
    <Page
      title={c.title}
      head={
        <Head
          title={c.title}
          number={c.ref}
          state={<State name={t(stage.name)} icon={stage.icon} hue={stage.hue} />}
          actions={
            <>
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
                          .map((s) => ({
                            name: t('To “{stage}”', { stage: t(STAGE[s].name) }),
                            icon: STAGE[s].icon,
                            do: () => (s === 'shipped' ? setOpen('release') : void move(s)),
                          })),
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
            </>
          }
        >
          <span>
            <span className="font-medium text-default">{c.by}</span> {t('proposed it')} <Ago at={c.created} />
            {(c.work || c.waits.length > 0 || c.stage === 'shipped') && (
              <>
                {', '}
                <Standing of={c} />
              </>
            )}
          </span>
        </Head>
      }
    >
      <Tabs at={tab} tabs={tabs} />
      {tab === 'requirements' ? (
        <div className="grid max-w-5xl grid-cols-1 gap-4">
          {c.requirements.map((d, n) => (
            <DeltaView key={n} d={d} feature={<Of d={d} />} />
          ))}
          {!c.requirements.length && <Empty icon="layers" title={t('It changes no requirement')} />}
        </div>
      ) : tab === 'tasks' ? (
        c.taskList.trim() ? (
          <div className="panel max-w-5xl p-5">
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
          </div>
        ) : (
          <Empty icon="list-checks" title={t('No task is written down')} />
        )
      ) : tab === 'design' ? (
        <div className="panel max-w-5xl p-5">
          <Markdown>{c.design}</Markdown>
        </div>
      ) : tab === 'way' ? (
        <TraceView of={c.ref} one />
      ) : (
        <Sheet
          facts={[
            [
              t('On it'),
              c.work ? <Who name={c.work.who} kind="agent" /> : <span className="text-muted">{t('Nobody')}</span>,
            ],
            [
              t('Priority'),
              edit && !done ? (
                <Menu
                  label={t('Priority')}
                  className="inline-flex items-center gap-2 rounded-chip hover:text-accent"
                  items={PRIORITIES.map((p: Priority) => ({
                    name: t(PRIORITY[p].name),
                    on: p === c.priority,
                    do: () => void put({ priority: p }),
                  }))}
                >
                  {c.priority !== 'none' && <PriorityMark value={c.priority} />}
                  {t(PRIORITY[c.priority].name)}
                  <Icon name="chevron-down" size="xs" className="text-muted" />
                </Menu>
              ) : (
                t(PRIORITY[c.priority].name)
              ),
            ],
            [t('Area'), c.features.length ? areas(c.features).map((a) => <Label key={a}>{a}</Label>) : none],
            [
              t('Features'),
              c.features.length
                ? c.features.map((f) => (
                    <Link key={f} href={`/${project.slug}/features/${f}`} className="text-accent hover:underline">
                      {f}
                    </Link>
                  ))
                : none,
            ],
            c.said.length > 0 && [
              t('Came from'),
              c.said.map((i) => (
                <Link key={i.ref} href={`/${project.slug}/inbox/${i.ref}`} className="group w-full">
                  <span className="line-clamp-2 text-accent group-hover:underline">{plain(i.text).title}</span>
                  <span className="text-meta text-muted">
                    {i.ref}, {i.by}
                  </span>
                </Link>
              )),
            ],
            [t('Pull requests'), c.links.length ? c.links.map((l) => <LinkMark key={l.url} link={l} />) : none],
            c.waits.length > 0 && [
              t('Waits for'),
              c.waits.map((r) => (
                <Link key={r} href={to(r)} className="text-accent hover:underline">
                  {r}
                </Link>
              )),
            ],
            [t('Updated'), when(c.shipped || c.updated)],
          ]}
        >
          <Comment by={c.by} kind={c.byKind} at={c.created}>
            {(c.summary || c.gist) && (
              <p className="max-w-3xl text-prose text-strong wrap-anywhere">{inline(c.summary || c.gist, true)}</p>
            )}
            {c.summary && c.why.trim() && (
              <details className="group" open={c.why.length < 700}>
                <summary className="flex cursor-pointer list-none items-center gap-1.5 text-body font-semibold text-strong">
                  <Icon
                    name="chevron-right"
                    size="xs"
                    className="text-muted transition-transform group-open:rotate-90"
                  />
                  {t('Why it came up')}
                </summary>
                <div className="mt-1.5 max-w-3xl">
                  <Markdown small>{why}</Markdown>
                </div>
              </details>
            )}
          </Comment>
          <Noticed c={c} all={here + '?tab=requirements'} />
          <Shots c={c} />
          {decided.length > 0 && (
            <section className="panel overflow-hidden">
              <header className="panel-head font-semibold text-strong">{t('What was chosen')}</header>
              <Decided all={decided} />
            </section>
          )}
          <History of={c.ref} />
          {asked.map((d) => (
            <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
          ))}
          {c.work && <AtWork change={c} title={false} />}
          <Merge
            c={c}
            others={active?.filter(
              (x) =>
                x.ref !== c.ref &&
                !x.left &&
                ['next', 'building', 'review', 'release'].includes(x.stage) &&
                x.features.some((f) => c.features.includes(f)),
            )}
            hand={() => setOpen('hand')}
            release={() => setOpen('release')}
          />
          {edit && c.stage === 'proposed' && (
            <Talk
              label={t('Ask for something else')}
              hint={t('An agent takes it up, and brings it back changed.')}
              send={make.proposed(c).words!.do}
            />
          )}
          {edit && c.stage === 'shipped' && !c.trial && (
            <Talk
              label={t('Say how it turned out')}
              hint={t('It becomes feedback, and the next idea may come of it.')}
              send={(text) =>
                run(
                  () =>
                    ask('POST', base + '/inputs', {
                      kind: 'feedback',
                      feature: c.features[0] ?? '',
                      text: `${text}\n\n(${c.ref})`,
                    }),
                  t('It is in the feedback, for an agent to take up.'),
                )
              }
            />
          )}
        </Sheet>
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
            hint={t('Such as: reminders on an iPhone. It comes up on Home once the change is out.')}
          />
        </Dialog>
      )}
      {open === 'edit' && <ChangeEditor change={c} onClose={() => setOpen(undefined)} />}
      {open === 'hand' && <HandOff refs={[c.ref]} onClose={() => setOpen(undefined)} />}
      {open === 'release' && (
        <Confirm
          title={t('Is {refs} out?', { refs: c.ref })}
          yes={t('It is out')}
          onClose={() => setOpen(undefined)}
          onYes={() => move('shipped', t('Released. What it does is part of the features.'))}
        >
          {t('What it does becomes part of the features. This cannot be taken back.')}
        </Confirm>
      )}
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

function Of({ d }: { d: FeatureDelta }) {
  const { project } = useHere()
  return (
    <Link href={`/${project.slug}/features/${d.feature}`} className="text-meta text-accent hover:underline">
      {d.feature}
    </Link>
  )
}

/** Where it stands, what speaks for and against it, and the one thing to do about it now. */
function Merge({
  c,
  others = [],
  hand,
  release,
}: {
  c: FullChange
  others?: Change[]
  hand: () => void
  release: () => void
}) {
  const { project, edit } = useHere()
  const make = useMake()
  if (c.stage === 'dropped' || (c.work && c.stage === 'building')) return null
  if (c.stage === 'shipped' && c.trial)
    return <TurnCard turn={{ ...make.trial(c), more: undefined, images: undefined }} />
  const link = (ref: string) => (
    <Link key={ref} href={`/${project.slug}/changes/${ref}`} className="text-accent hover:underline">
      {ref}
    </Link>
  )
  const pr = c.links.findLast((l) => l.kind === 'pr' && l.state === 'open')
  const merged = c.links.some((l) => l.kind === 'pr' && l.state === 'merged')
  const q = c.quality
  const early = c.stage === 'proposed' || c.stage === 'next' || c.stage === 'backlog'
  const checks: (Check | false)[] = [
    c.waits.length > 0 && {
      tone: 'warn',
      title: t('It waits for something else'),
      said: (
        <span className="flex flex-wrap gap-x-2">
          {t('These have to go out first:')} {c.waits.map(link)}
        </span>
      ),
    },
    others.length > 0 && {
      tone: 'warn',
      title: t('Other work touches the same features'),
      said: (
        <span className="flex flex-wrap gap-x-2">
          {others.slice(0, 5).map((x) => link(x.ref))}
          {others.length > 5 && t('and {n} more', { n: others.length - 5 })}
        </span>
      ),
    },
    c.tasks > 0 &&
      (c.done > 0 || !early) && {
        tone: c.done === c.tasks ? 'good' : 'open',
        title: t('{done} of {all} tasks done', { done: c.done, all: c.tasks }),
      },
    !early &&
      (pr
        ? {
            tone: 'open',
            title: t('A pull request is open'),
            said: pr.title || pr.url.replace('https://github.com/', ''),
          }
        : merged
          ? { tone: 'good', title: t('Its pull request is merged') }
          : c.stage === 'review' && { tone: 'warn', title: t('No pull request is known') }),
    q.failing > 0
      ? { tone: 'bad', title: t('{n} of {all} checks fail', { n: q.failing, all: q.scenarios }) }
      : q.passing > 0
        ? {
            tone: q.passing === q.scenarios ? 'good' : 'open',
            title: t('{passing} of {all} checks pass.', { passing: q.passing, all: q.scenarios }),
          }
        : q.planned > 0
          ? {
              tone: early ? 'good' : 'open',
              title: t('{n} of {all} behaviours have a test planned', { n: q.planned, all: q.scenarios }),
              said: early ? undefined : t('None has run yet.'),
            }
          : q.scenarios > 0 && { tone: 'warn', title: t('No check is planned') },
  ]
  const start = (
    <Button variant="primary" onClick={hand}>
      <Icon name="play" />
      {t('Hand to an agent')}
    </Button>
  )
  const isOut = (first: boolean) => (
    <Button variant={first ? 'primary' : 'secondary'} onClick={release}>
      <Icon name="rocket" />
      {t('It is out')}
    </Button>
  )
  const say: Record<string, { title: string; said: ReactNode; foot?: ReactNode }> = {
    proposed: {
      title: t('Shall it be built?'),
      said: (
        <>
          {c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by })}{' '}
          {t('Nobody builds it until you say so.')}
        </>
      ),
      foot: <Answers turn={{ ...make.proposed(c), words: undefined }} />,
    },
    ready: {
      title: c.waits.length ? t('It waits for something else') : t('It is ready to be built'),
      said: t('An agent gets the whole brief: what to do, how it has to behave, and what to check.'),
      foot: start,
    },
    left: {
      title: t('Begun, and nobody is on it'),
      said: t('Hand it to an agent to go on from where it stands, or say that it is out already.'),
      foot: (
        <div className="flex flex-wrap gap-2">
          {start}
          {isOut(false)}
        </div>
      ),
    },
    review: {
      title: t('It is built. Have a look'),
      said: t('Read what was made, then let it go out.'),
      foot: (
        <div className="flex flex-wrap gap-2">
          {pr && (
            <a href={pr.url} target="_blank" rel="noreferrer noopener" className="ui-btn ui-btn--primary ui-btn--md">
              <Icon name="git-pull-request" />
              {t('Open the pull request')}
            </a>
          )}
          {edit && isOut(!pr)}
        </div>
      ),
    },
    release: {
      title: t('Ready, waiting for the release'),
      said: t('It is built and checked. Say so once it is out.'),
      foot: isOut(true),
    },
    shipped: { title: t('It is out'), said: t('What people make of it becomes the next idea.') },
  }
  const now =
    c.left || c.stage === 'building' ? 'left' : c.stage === 'next' || c.stage === 'backlog' ? 'ready' : c.stage
  const { title, said, foot } = say[now]
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 max-sm:block">
      <span className="grid size-9 place-items-center rounded-control border border-default bg-raised max-sm:hidden">
        <span className="-mt-[3px]">
          <StageIcon stage={c.stage} left={c.left} />
        </span>
      </span>
      <Verdict
        hue={c.left ? 'yellow' : STAGE[c.stage].hue}
        title={title}
        said={said}
        checks={checks}
        foot={edit || now === 'review' ? foot : undefined}
      />
    </div>
  )
}

/** Its pictures: now beside after; and a way to add one. */
function Shots({ c }: { c: FullChange }) {
  const { edit } = useHere()
  const before = c.images.findLast((i) => i.kind === 'before')
  const after = c.images.findLast((i) => i.kind === 'after')
  const others = c.images.filter((i) => i !== before && i !== after)
  if (!c.images.length && !edit) return null
  return (
    <section className="grid grid-cols-1 gap-3">
      {(before || after) && (
        <div className={`grid gap-4 ${before && after ? 'md:grid-cols-2' : ''}`}>
          {before && <Look i={before} name={t('Before')} />}
          {after && <Look i={after} name={t('After')} />}
        </div>
      )}
      <Pictures of={c.ref} images={others} />
    </section>
  )
}

function Look({ i, name }: { i: Image; name: string }) {
  const { project } = useHere()
  const src = `/api/v1/projects/${project.slug}/images/${i.id}`
  return (
    <figure className="panel flex flex-col overflow-hidden">
      <figcaption className="panel-head">
        <span className="font-semibold text-strong">{name}</span>
        <span className="min-w-0 truncate text-muted">{i.label}</span>
      </figcaption>
      <a href={src} target="_blank" rel="noreferrer" className="grid min-h-40 flex-1 place-items-center bg-sunken p-4">
        <img src={src} alt={i.label || name} className="max-h-112 max-w-full rounded-control object-contain" />
      </a>
    </figure>
  )
}
