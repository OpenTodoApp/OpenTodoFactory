import { useEffect, useState } from 'react'
import { ask, useData, type Change, type FullChange, type Image, type Priority, type Stage } from '../api'
import { Effects, effects, Noticed, Requirements } from '../Behaviour'
import { Pictures, TurnCard, useMake } from '../Decide'
import { DropPictures } from '../Drop'
import { Beside, Chat } from '../Chat'
import { Enlarge, type Picture } from '../Large'
import { HandOff } from '../HandOff'
import { Peeking } from '../Peek'
import { t, when } from '../i18n'
import { ChangeLine } from '../Line'
import { AtWork, Comment, Head, Label, Sheet, Standing, State, Talk, useAreas } from '../List'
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
  STAGE_SAYS,
  Tabs,
  TextArea,
  useHere,
  Waiting,
  Who,
} from '../parts'
import { plain } from '../plain'
import { useQueue } from '../queue'
import { go, Link, usePlace } from '../router'
import { Clamp, Reader, Tasks } from '../Reading'
import { TraceView } from '../Trace'
import { Words } from '../Words'
import { Known, Yours } from '../Yours'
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
  const [open, setOpen] = useState<'hand' | 'delete' | 'release'>()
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
  const stage = c.left
    ? { name: t('Unfinished'), icon: 'circle-dashed' as const, hue: 'yellow' as const }
    : STAGE[c.stage]
  const to = (ref: string) => `/${project.slug}/changes/${ref}`
  const none = <span className="text-muted">{t('None')}</span>
  const notice = c.wordsOnly ? 0 : effects(c)
  const tabs = [
    { id: '', name: t('Overview'), href: here, icon: 'message-square' as const },
    ...(notice
      ? [{ id: 'effects', name: t('What changes'), href: here + '?tab=effects', count: notice, icon: 'eye' as const }]
      : []),
    {
      id: 'requirements',
      name: t('Requirements'),
      href: here + '?tab=requirements',
      count: c.requirements.length,
      icon: 'layers' as const,
    },
    ...(c.wordsOnly
      ? []
      : [
          {
            id: 'tasks',
            name: t('Tasks'),
            href: here + '?tab=tasks',
            count: c.tasks ? `${c.done}/${c.tasks}` : undefined,
            icon: 'list-checks' as const,
          },
        ]),
    ...(c.design.trim()
      ? [{ id: 'design', name: t('How it is built'), href: here + '?tab=design', icon: 'file-text' as const }]
      : []),
    { id: 'way', name: t('Its whole way'), href: here + '?tab=way', icon: 'history' as const },
  ]
  return (
    <Page title={c.title} head={<></>}>
      <DropPictures of={c.ref} />
      <Peeking here={c.ref}>
        <Beside chat={<Chat of={c.ref} talk={c.talk} decisions={c.decisions} reports closed={done} />}>
          <Head title={c.title} number={c.ref} state={<State name={t(stage.name)} icon={stage.icon} hue={stage.hue} />}>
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
          <Bar
            c={c}
            hand={() => setOpen('hand')}
            release={() => setOpen('release')}
            trial={() => setTrying(c.trial)}
            remove={() => setOpen('delete')}
            edit={() => go(`/${project.slug}/edit/${c.ref}`)}
          />
          <ChangeLine c={c} />
          <Tabs at={tab} tabs={tabs} />
          {tab === 'effects' ? (
            <Effects c={c} />
          ) : tab === 'requirements' ? (
            <Requirements all={c.requirements} at={here + '?tab=requirements'} />
          ) : tab === 'tasks' ? (
            c.taskList.trim() ? (
              <Tasks
                repo={c.repo}
                md={c.taskList}
                yours={(c.asks ?? []).map((a) => a.line)}
                onTick={
                  edit && !done
                    ? (line) =>
                        void put({
                          [/\[ \]/.test(line) ? 'ticked' : 'unticked']: [
                            line.replace(/^\s*[-*]\s+\[[ xX]\]\s+/, '').trim(),
                          ],
                        })
                    : undefined
                }
              />
            ) : (
              <Empty icon="list-checks" title={t('No task is written down')} />
            )
          ) : tab === 'design' ? (
            <Reader>{c.design}</Reader>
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
              {asked.map((d) => (
                <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
              ))}
              <Yours c={c} hand={() => setOpen('hand')} release={() => setOpen('release')} />
              {c.wordsOnly && <Words c={c} />}
              {c.work && !!c.steps?.length && <AtWork change={c} />}
              <Comment by={c.by} kind={c.byKind} at={c.created}>
                {(c.summary || c.gist) && (
                  <p className="max-w-3xl text-prose text-strong wrap-anywhere">{inline(c.summary || c.gist, true)}</p>
                )}
                {c.summary && c.why.trim() && (
                  <section className="border-t border-soft pt-4">
                    <h2 className="mb-2 text-body font-semibold text-strong">{t('Why it came up')}</h2>
                    <Clamp>
                      <Markdown small airy>
                        {why}
                      </Markdown>
                    </Clamp>
                  </section>
                )}
              </Comment>
              {!c.wordsOnly && <Noticed c={c} all={here + '?tab=effects'} />}
              <Shots c={c} />
              <Known
                c={c}
                others={active?.filter(
                  (x) =>
                    x.ref !== c.ref &&
                    !x.left &&
                    ['next', 'building', 'review', 'release'].includes(x.stage) &&
                    x.features.some((f) => c.features.includes(f)),
                )}
              />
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
        </Beside>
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
        {open === 'hand' && <HandOff refs={[c.ref]} onClose={() => setOpen(undefined)} />}
        {open === 'release' && (
          <Confirm
            title={t('Mark {refs} as released?', { refs: c.ref })}
            yes={t('Mark as released')}
            onClose={() => setOpen(undefined)}
            onYes={() => move('shipped', t('Released. What it does is part of the features.'))}
          >
            {t(
              'This publishes nothing. It records that people already have it, and what it does becomes part of the features. It cannot be taken back.',
            )}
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
      </Peeking>
    </Page>
  )
}

/** What is done most with a change, always in sight; the rest behind the dots. */
function Bar({
  c,
  hand,
  edit: change,
  release,
  trial,
  remove,
}: Record<'hand' | 'edit' | 'release' | 'trial' | 'remove', () => void> & { c: FullChange }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const over = c.stage === 'shipped' || c.stage === 'dropped'
  const line = useQueue().find(c.ref)
  const button = 'ui-btn ui-btn--secondary ui-btn--sm'
  const move = (stage: Stage) => run(() => ask('POST', base + '/move', { refs: [c.ref], stage }))
  return (
    <div role="toolbar" aria-label={t('What you can do')} className="mt-4 mb-2 flex flex-wrap items-center gap-2">
      {edit && !over && (
        <>
          {!c.work && !line && c.stage !== 'proposed' && (
            <button type="button" className={button} onClick={hand}>
              <Icon name="play" className="text-accent" />
              {t('Hand to an agent')}
            </button>
          )}
          <Menu
            label={t('Move')}
            className={button}
            items={(
              (c.wordsOnly
                ? ['dropped']
                : ['backlog', 'next', 'building', 'review', 'release', 'shipped', 'dropped']) as Stage[]
            ).map((s) => ({
              name: t(STAGE[s].name),
              icon: STAGE[s].icon,
              hue: STAGE[s].hue,
              hint: t(STAGE_SAYS[s]).replace(/^[^:]*: /, ''),
              on: s === c.stage,
              do: () => (s === c.stage ? undefined : s === 'shipped' ? release() : void move(s)),
            }))}
          >
            <span data-hue={STAGE[c.stage].hue} className="text-hue-solid">
              <Icon name={STAGE[c.stage].icon} />
            </span>
            {t('Move')}
            <Icon name="chevron-down" size="xs" className="text-muted" />
          </Menu>
          <Menu
            label={t('Priority')}
            className={button}
            items={PRIORITIES.map((p: Priority) => ({
              name: t(PRIORITY[p].name),
              icon: 'flag' as const,
              hue: PRIORITY[p].hue,
              on: p === c.priority,
              do: () => void run(() => ask('PUT', `${base}/changes/${c.ref}`, { priority: p })),
            }))}
          >
            <span data-hue={PRIORITY[c.priority].hue} className="text-hue-solid">
              <Icon name="flag" />
            </span>
            {c.priority === 'none' ? t('Priority') : t(PRIORITY[c.priority].name)}
            <Icon name="chevron-down" size="xs" className="text-muted" />
          </Menu>
          <button type="button" className={button} onClick={change}>
            <Icon name="pencil" className="text-muted" />
            {t('Edit')}
          </button>
        </>
      )}
      <button
        type="button"
        className={button}
        data-tip={t('The whole brief as one Markdown text: why, requirements, scenarios, design, tasks.')}
        onClick={() =>
          void run(async () => copy(await ask<string>('GET', `${base}/brief?ref=${c.ref}`), t('The brief is copied.')))
        }
      >
        <Icon name="copy" className="text-muted" />
        {t('Copy the brief')}
      </button>
      {edit && (
        <Menu
          label={t('More')}
          className="ui-btn ui-btn--secondary ui-btn--icon ui-btn--sm"
          items={[
            {
              name: t('Have it tried'),
              hint: t('Somebody is asked on Home once it is out'),
              icon: 'bell',
              hue: 'orange',
              do: trial,
            },
            c.stage !== 'shipped' && {
              name: t('Delete'),
              hint: t('It leaves no record'),
              icon: 'trash-2',
              hue: 'red',
              danger: true,
              do: remove,
            },
          ]}
        >
          <Icon name="ellipsis" />
        </Menu>
      )}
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
  const both = [
    ...(before ? [{ id: before.id, name: t('Before') }] : []),
    ...(after ? [{ id: after.id, name: t('After') }] : []),
  ]
  return (
    <section className="grid grid-cols-1 gap-3">
      {(before || after) && (
        <div className={`grid gap-4 ${before && after ? 'md:grid-cols-2' : ''}`}>
          {before && <Look i={before} name={t('Before')} all={both} at={0} />}
          {after && <Look i={after} name={t('After')} all={both} at={both.length - 1} />}
        </div>
      )}
      <Pictures of={c.ref} images={others} />
    </section>
  )
}

function Look({ i, name, all, at }: { i: Image; name: string; all: Picture[]; at: number }) {
  const { project } = useHere()
  const src = `/api/v1/projects/${project.slug}/images/${i.id}`
  return (
    <figure className="panel flex flex-col overflow-hidden">
      <figcaption className="panel-head">
        <span className="font-semibold text-strong">{name}</span>
        <span className="min-w-0 truncate text-muted">{i.label}</span>
      </figcaption>
      <Enlarge all={all} at={at} className="grid min-h-40 w-full flex-1 place-items-center bg-sunken p-4">
        <img src={src} alt={i.label || name} className="max-h-112 max-w-full rounded-control object-contain" />
      </Enlarge>
    </figure>
  )
}
