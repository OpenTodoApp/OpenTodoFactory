import { useEffect, useState } from 'react'
import { ask, useData, type Change, type FullChange, type Priority, type Stage } from '../api'
import { Noticed, Opens, Requirements } from '../Behaviour'
import { Chat, useChat } from '../Chat'
import { Pictures } from '../Decide'
import { DropPictures } from '../Drop'
import { HandOff } from '../HandOff'
import { t, when } from '../i18n'
import { Enlarge } from '../Large'
import { Markable } from '../Marks'
import { ChangeLine } from '../Line'
import { Doing, Label, Sheet, Title, useAreas } from '../List'
import { inline, Markdown } from '../md'
import {
  Ago,
  Confirm,
  copy,
  Dialog,
  Empty,
  LinkMark,
  Page,
  PRIORITIES,
  PRIORITY,
  run,
  STAGE,
  STAGE_SAYS,
  TextArea,
  useHere,
  Waiting,
  Who,
  type MenuItem,
} from '../parts'
import { Peeking } from '../Peek'
import { plain } from '../plain'
import { Reader, Tasks } from '../Reading'
import { go, Link, usePlace } from '../router'
import { TraceView } from '../Trace'
import { Words } from '../Words'
import { Understood } from '../Understood'
import { ChangeBar, Known, Todo, tries } from '../Yours'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** One change: what it is, how far it is and its pictures; what to do is in the bar, and the rest opens in place. */
export default function ChangePage({ name }: { name: string }) {
  const { project } = useHere()
  const { data: c, error } = useData<FullChange>(`/projects/${project.slug}/changes/${encodeURIComponent(name)}`)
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
  return <One key={c.ref} c={c} />
}

function One({ c }: { c: FullChange }) {
  const { project, edit } = useHere()
  const tab = usePlace().query.get('tab') ?? ''
  const base = `/projects/${project.slug}`
  const [open, setOpen] = useState<'hand' | 'delete' | 'release' | 'move' | 'priority'>()
  const [trying, setTrying] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const done = c.stage === 'shipped' || c.stage === 'dropped'
  const chat = useChat({ of: c.ref, talk: c.talk, decisions: c.decisions, reports: true, closed: done })
  const here = `/${project.slug}/changes/${c.ref}`
  const move = (stage: Stage, said?: string) => run(() => ask('POST', base + '/move', { refs: [c.ref], stage }), said)
  const put = (body: object) => run(() => ask('PUT', `${base}/changes/${c.ref}`, body))
  const asks = tries(c)
  const at = asks.find((a) => a.line === picked) ?? asks[0]
  const pages: { id: string; name: string; count?: number | string }[] = [
    { id: 'requirements', name: t('Requirements'), count: c.requirements.length },
    ...(c.wordsOnly ? [] : [{ id: 'tasks', name: t('Tasks'), count: c.tasks ? `${c.done}/${c.tasks}` : undefined }]),
    ...(c.design.trim() ? [{ id: 'design', name: t('How it is built') }] : []),
    ...(edit || c.images.length ? [{ id: 'pictures', name: t('Pictures'), count: c.images.length }] : []),
    { id: 'way', name: t('Its whole way') },
    { id: 'details', name: t('Details') },
  ]
  const page = pages.find((x) => x.id === tab)
  const toggle = (id: string) => go(id === tab ? here : `${here}?tab=${id}`, true)
  const rest = (
    <Opens on={page?.id}>
      <nav aria-label={t('More about it')} className="flex flex-wrap gap-x-6 gap-y-1 text-body">
        {pages.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-expanded={x === page}
            onClick={() => toggle(x.id)}
            className={`inline-flex min-h-8 items-center gap-1.5 hover:text-strong pointer-coarse:min-h-11 ${x === page ? 'font-medium text-strong' : 'text-muted'}`}
          >
            {x.name}
            {!!x.count && <span className="text-meta font-normal tabular-nums">{x.count}</span>}
            <Icon name="chevron-right" size="xs" className={`transition-transform ${x === page ? 'rotate-90' : ''}`} />
          </button>
        ))}
      </nav>
      {page && (
        <section aria-label={page.name} className="mt-4 border-t border-soft pt-5">
          {tab === 'requirements' ? (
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
          ) : tab === 'pictures' ? (
            <Pictures of={c.ref} images={c.images} />
          ) : tab === 'way' ? (
            <TraceView of={c.ref} one />
          ) : (
            <Details c={c} />
          )}
        </section>
      )}
    </Opens>
  )
  return (
    <Page title={c.title} head={<></>}>
      <DropPictures of={c.ref} />
      <Markable value={chat.write}>
        <Peeking here={c.ref}>
          <div className="mx-auto grid max-w-3xl grid-cols-1 gap-7 sm:pt-4">
            <Title name={c.title} number={c.ref}>
              {(c.summary || c.gist) && inline(c.summary || c.gist, true)}
            </Title>
            <div className="grid gap-3">
              <ChangeLine c={c} />
              <Amiss c={c} tasks={here + '?tab=tasks'} />
            </div>
            {(c.stage === 'proposed' || c.stage === 'backlog' || c.stage === 'next') && (
              <Understood talk={c.talk} open={c.stage !== 'next'} />
            )}
            <Todo c={c} at={at} choose={setPicked} />
            {c.wordsOnly && <Words c={c} />}
            <Doing change={c} />
            <Shots c={c} />
            {!c.wordsOnly && <Noticed c={c} open={tab === 'effects'} toggle={() => toggle('effects')} />}
            {rest}
          </div>
          <Chat chat={chat} />
          <ChangeBar
            c={c}
            at={at}
            chat={chat}
            hand={() => setOpen('hand')}
            release={() => setOpen('release')}
            menu={[
              edit && !done && { name: t('Edit'), icon: 'pencil', do: () => go(`/${project.slug}/edit/${c.ref}`) },
              edit && !done && { name: t('Move'), icon: 'arrow-right', do: () => setOpen('move') },
              edit &&
                !done &&
                !c.wordsOnly &&
                project.agentsMerge && {
                  name: t('I want to check the code'),
                  hint: c.checkCode
                    ? t('On: you are asked before it is merged')
                    : t('You are asked before it is merged'),
                  icon: 'eye',
                  on: c.checkCode,
                  do: () => void put({ checkCode: !c.checkCode }),
                },
              edit && !done && { name: t('Priority'), icon: 'flag', do: () => setOpen('priority') },
              {
                name: t('Copy the brief'),
                hint: t('All of it as one Markdown text'),
                icon: 'copy',
                do: () =>
                  void run(async () =>
                    copy(await ask<string>('GET', `${base}/brief?ref=${c.ref}`), t('The brief is copied.')),
                  ),
              },
              edit && {
                name: t('Have it tried'),
                hint: t('Somebody is asked on Home once it is out'),
                icon: 'bell',
                do: () => setTrying(c.trial),
              },
              edit &&
                c.stage !== 'shipped' && {
                  name: t('Delete'),
                  hint: t('It leaves no record'),
                  icon: 'trash-2',
                  danger: true,
                  do: () => setOpen('delete'),
                },
            ]}
          />
          {open === 'move' && (
            <Choose
              title={t('Move')}
              onClose={() => setOpen(undefined)}
              all={(
                (c.wordsOnly
                  ? ['dropped']
                  : ['backlog', 'next', 'building', 'review', 'release', 'shipped', 'dropped']) as Stage[]
              ).map((s) => ({
                name: t(STAGE[s].name),
                icon: STAGE[s].icon,
                hue: STAGE[s].hue,
                hint: t(STAGE_SAYS[s]).replace(/^[^:]*: /, ''),
                on: s === c.stage,
                do: () => (s === c.stage ? undefined : s === 'shipped' ? setOpen('release') : void move(s)),
              }))}
            />
          )}
          {open === 'priority' && (
            <Choose
              title={t('Priority')}
              onClose={() => setOpen(undefined)}
              all={PRIORITIES.map((x: Priority) => ({
                name: t(PRIORITY[x].name),
                icon: 'flag' as const,
                hue: PRIORITY[x].hue,
                on: x === c.priority,
                do: () => void put({ priority: x }),
              }))}
            />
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
      </Markable>
    </Page>
  )
}

const AMISS = {
  finished: 'The last report says finished, but tasks are open: {tasks}',
  nothingLeft: 'Every task is done, but it is still being built',
  pullLinked: 'The pull request is there, but the task to open it is not ticked: {tasks}',
}

/** What does not fit in what was reported. Its agent was told, so it is a sign and asks for nothing. */
export function Amiss({ c, tasks }: { c: Pick<FullChange, 'amiss'>; tasks: string }) {
  return c.amiss?.map((a) => (
    <Link
      stay
      key={a.kind}
      href={tasks}
      data-tip={t('The agent was told, and nothing is needed from you.')}
      className="flex w-fit items-start gap-2 text-meta text-muted hover:text-strong"
    >
      <Icon name="circle-help" size="sm" className="mt-0.5 shrink-0 text-warning" />
      <span className="min-w-0 wrap-anywhere">{t(AMISS[a.kind], { tasks: a.tasks.join(', ') })}</span>
    </Link>
  ))
}

/** One of several, each with what it means. */
function Choose({ title, all, onClose }: { title: string; all: MenuItem[]; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <ul className="-mx-2 grid gap-0.5">
        {all.map((x) => (
          <li key={x.name}>
            <button
              type="button"
              aria-pressed={!!x.on}
              onClick={() => (onClose(), x.do())}
              className="flex min-h-11 w-full items-center gap-3 rounded-control px-2 py-1.5 text-start text-body hover:bg-hover"
            >
              <span data-hue={x.hue} className="text-hue-solid">
                <Icon name={x.icon!} />
              </span>
              <span className="flex-1">
                <span className="text-strong">{x.name}</span>
                {x.hint && <span className="block text-meta text-muted">{x.hint}</span>}
              </span>
              {x.on && <Icon name="check" className="text-accent" />}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

/** Its facts, why it came up, and what else is known of it. */
function Details({ c }: { c: FullChange }) {
  const { project } = useHere()
  const { data: active } = useData<Change[]>(`/projects/${project.slug}/changes`)
  const areas = useAreas()
  const none = <span className="text-muted">{t('None')}</span>
  const done = c.stage === 'shipped' || c.stage === 'dropped'
  const link = (href: string, name: string) => (
    <Link key={href} href={`/${project.slug}/${href}`} className="text-accent hover:underline">
      {name}
    </Link>
  )
  const why = c.why.replace(/^### What changes\n/m, '').trim()
  return (
    <Sheet
      facts={[
        [
          t('Proposed by'),
          <>
            <Who name={c.by} kind={c.byKind} />
            <span className="text-muted">
              <Ago at={c.created} />
            </span>
          </>,
        ],
        [t('Priority'), t(PRIORITY[c.priority].name)],
        !done &&
          !c.wordsOnly && [
            t('Code'),
            c.checkCode || !project.agentsMerge
              ? t('A person checks it before it is merged')
              : t('The agents merge it'),
          ],
        [t('Area'), c.features.length ? areas(c.features).map((a) => <Label key={a}>{a}</Label>) : none],
        [t('Features'), c.features.length ? c.features.map((f) => link('features/' + f, f)) : none],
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
        c.waits.length > 0 && [t('Waits for'), c.waits.map((r) => link('changes/' + r, r))],
        [t('Updated'), when(c.shipped || c.updated)],
      ]}
    >
      {why && (
        <section>
          <h2 className="mb-2 text-body font-semibold text-strong">{t('Why it came up')}</h2>
          <Markdown small airy>
            {why}
          </Markdown>
        </section>
      )}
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
    </Sheet>
  )
}

/** Its pictures: one large, now or after; the others under it. */
function Shots({ c }: { c: FullChange }) {
  const { project } = useHere()
  const [old, setOld] = useState(false)
  const before = c.images.findLast((i) => i.kind === 'before')
  const after = c.images.findLast((i) => i.kind === 'after')
  const others = c.images.filter((i) => i !== before && i !== after)
  const both = [
    ...(after ? [{ i: after, name: t('After') }] : []),
    ...(before ? [{ i: before, name: t('Before') }] : []),
  ]
  const at = old && both.length > 1 ? 1 : 0
  const now = both[at]
  if (!c.images.length) return null
  return (
    <section aria-label={t('Pictures')} className="grid grid-cols-1 gap-4">
      {now && (
        <figure className="panel overflow-hidden">
          <Enlarge
            all={both.map((x) => ({ id: x.i.id, name: x.name }))}
            at={at}
            className="grid w-full place-items-center bg-sunken"
          >
            <img
              src={`/api/v1/projects/${project.slug}/images/${now.i.id}`}
              alt={now.i.label || now.name}
              className="max-h-128 max-w-full object-contain"
            />
          </Enlarge>
          <figcaption className="flex min-h-11 items-center gap-1 border-t border-default px-1.5 text-body">
            {both.length > 1 ? (
              both.map((x, n) => (
                <button
                  key={x.name}
                  type="button"
                  aria-pressed={n === at}
                  onClick={() => setOld(n === 1)}
                  className={`ui-btn ui-btn--ghost ui-btn--sm ${n === at ? 'bg-selected text-strong' : ''}`}
                >
                  {x.name}
                </button>
              ))
            ) : (
              <span className="px-2.5 text-muted">{now.name}</span>
            )}
          </figcaption>
        </figure>
      )}
      {others.length > 0 && <Pictures of={c.ref} images={others} only />}
    </section>
  )
}
