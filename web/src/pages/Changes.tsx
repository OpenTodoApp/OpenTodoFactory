// Every change of the project: as a list to filter, order and act on, or as a board by where they stand.
import { useState, type DragEvent, type ReactNode } from 'react'
import { ask, useData, type Change, type Counts, type Input, type Priority, type Ready, type Stage } from '../api'
import { HandOff } from '../HandOff'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { held as onHold } from '../need'
import { Label, Row, StageIcon, Standing, Tally, useAreas } from '../List'
import { inline } from '../md'
import {
  Ago,
  Confirm,
  Empty,
  Menu,
  Num,
  Page,
  PRIORITIES,
  PRIORITY,
  PriorityMark,
  run,
  STAGE,
  useHere,
  Waiting,
  type MenuItem,
} from '../parts'
import { plain } from '../plain'
import { go, Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Face } from '../ui/Face'
import { Icon } from '../ui/Icon'
import { SegmentedControl } from '../ui/SegmentedControl'

const OPEN: Stage[] = ['review', 'building', 'proposed', 'next', 'backlog', 'release']
const PAGE = 50

type Move = (refs: string[], stage: Stage, before?: string) => Promise<unknown>

export default function ChangesPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const at = query.get('stage') ?? ''
  const set = at === 'left' || at === 'waiting' || at === 'shipped' || at === 'dropped' ? at : ''
  const past = set === 'shipped' || set === 'dropped'
  const board = (query.get('view') ?? localStorage.getItem('otf.view')) === 'board' && !set
  const base = `/projects/${project.slug}`
  const here = `/${project.slug}/pipeline`
  const open = useData<Change[]>(base + '/changes')
  const { data: shipped } = useData<Change[]>(base + '/changes?stage=shipped')
  const { data: dropped } = useData<Change[]>(base + '/changes?stage=dropped')
  const { data: ready } = useData<Ready>(base + '/ready')
  const { data: counts } = useData<{ counts: Counts }>(base)
  const areas = useAreas()
  const [picked, setPicked] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [area, setArea] = useState('')
  const [stage, setStage] = useState<Stage | ''>('')
  const [priority, setPriority] = useState<Priority | ''>('')
  const [handing, setHanding] = useState<string[]>()
  const [releasing, setReleasing] = useState<string[]>()
  const [most, setMost] = useState(PAGE)
  const data = set === 'shipped' ? shipped : set === 'dropped' ? dropped : open.data
  const only = at && !set && at !== 'ready' ? (at as Stage) : stage
  const waits = (open.data ?? []).filter(onHold).length
  const blocked = new Set(ready?.blocked.map((b) => b.ref))
  const words = filter.toLowerCase()
  const fits = (c: Change) =>
    (!words || (c.ref + ' ' + c.title + ' ' + c.features.join(' ')).toLowerCase().includes(words)) &&
    (!area || areas(c.features).includes(area)) &&
    (!priority || c.priority === priority)
  // What nobody is on comes last: a project can have much that was begun long ago.
  const order = (c: Change) => (c.left ? OPEN.length : OPEN.indexOf(c.stage) + (onHold(c) ? 0.5 : 0))
  const rows = (data ?? [])
    .filter(
      (c) =>
        (set !== 'left' || c.left) &&
        (set !== 'waiting' || !!onHold(c)) &&
        (!only || set || (c.stage === only && !onHold(c))) &&
        (at !== 'ready' || ((c.stage === 'next' || c.stage === 'backlog') && !blocked.has(c.ref))) &&
        fits(c),
    )
    .toSorted((a, b) => (past ? b.shipped - a.shipped || b.updated - a.updated : order(a) - order(b)))
  const every = [...new Set([...(open.data ?? []), ...(shipped ?? [])].flatMap((c) => areas(c.features)))].sort()
  const filtered = !!(words || area || priority || only)
  const move: Move = async (refs, to, before = '') => {
    if (to === 'building') return setHanding(refs)
    if (to === 'shipped') return setReleasing(refs)
    await run(() => ask('POST', base + '/move', { refs, stage: to, before }))
    setPicked([])
  }
  const rank = async (refs: string[], value: Priority) => {
    await run(() => Promise.all(refs.map((r) => ask('PUT', `${base}/changes/${r}`, { priority: value }))))
    setPicked([])
  }
  const targets: Stage[] =
    set === 'left' ? ['release', 'shipped', 'next', 'backlog', 'dropped'] : ['next', 'backlog', 'dropped']
  const show = (id: string, name: string, n?: number) => (
    <Link
      href={here + (id ? '?stage=' + id : '?view=list')}
      aria-current={set === id ? 'page' : undefined}
      onClick={() => (setPicked([]), setMost(PAGE))}
      className={`inline-flex min-h-8 items-center gap-1.5 hover:text-strong ${set === id ? 'font-semibold text-strong' : 'text-muted'}`}
    >
      {name}
      <Num n={n} />
    </Link>
  )
  const choice = <T extends string>(
    name: string,
    value: T | '',
    choose: (v: T | '') => void,
    from: [T, string][],
  ): ReactNode => (
    <Menu
      label={name}
      className={`inline-flex min-h-8 items-center gap-1 hover:text-strong ${value ? 'font-medium text-strong' : 'text-muted'}`}
      items={[
        { name: t('All'), on: !value, do: () => choose('') },
        ...from.map(([id, n]): MenuItem => ({ name: n, on: id === value, do: () => choose(id) })),
      ]}
    >
      <span className="max-w-40 truncate">{from.find(([id]) => id === value)?.[1] ?? name}</span>
      <Icon name="chevron-down" size="xs" />
    </Menu>
  )
  const filters = (
    <>
      {choice(
        t('Area'),
        area,
        setArea,
        every.map((a) => [a, a] as [string, string]),
      )}
      {!board &&
        !set &&
        choice(
          t('Stage'),
          only,
          (v) => {
            setStage(v)
            if (at) go(here + '?view=list')
          },
          OPEN.map((s) => [s, t(STAGE[s].name)] as [Stage, string]),
        )}
      {choice(
        t('Priority'),
        priority,
        setPriority,
        PRIORITIES.map((p) => [p, t(PRIORITY[p].name)] as [Priority, string]),
      )}
    </>
  )
  const waiting = !open.data || !data
  const first = past ? rows.find((c) => c.before || c.after) : undefined
  return (
    <Page title={t('Changes')} wide={board} head={<h1 className="sr-only">{t('Changes')}</h1>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={filter}
          onChange={(e) => (setFilter(e.target.value), setMost(PAGE))}
          placeholder={t('Search the changes')}
          aria-label={t('Search the changes')}
          className="ui-input min-w-40 flex-1 md:max-w-md"
        />
        {board && <div className="flex items-center gap-4 px-2 text-body">{filters}</div>}
        <div className="ms-auto flex items-center gap-2">
          <SegmentedControl
            label={t('Show as')}
            value={board ? 'board' : 'list'}
            onChange={(v) => {
              localStorage.setItem('otf.view', v)
              setPicked([])
              go(here + '?view=' + v)
            }}
            options={[
              { id: 'list', label: t('List') },
              { id: 'board', label: t('Board') },
            ]}
          />
        </div>
      </div>
      {waiting ? (
        <Waiting error={open.error} />
      ) : board ? (
        <Board all={open.data!.filter(fits)} out={(shipped ?? []).filter(fits)} move={move} />
      ) : (
        <div className="panel">
          <div className="panel-head rounded-t-card">
            {edit && !past && (
              <input
                type="checkbox"
                className="me-1 size-4 accent-(--ot-accent)"
                aria-label={t('Choose all')}
                checked={rows.length > 0 && picked.length === rows.length}
                onChange={(e) => setPicked(e.target.checked ? rows.map((c) => c.ref) : [])}
              />
            )}
            <nav
              aria-label={t('Which changes')}
              className="flex min-w-0 flex-1 basis-40 items-center gap-x-4 max-sm:basis-full overflow-x-auto whitespace-nowrap [scrollbar-width:none]"
            >
              {show('', t('Open'), open.data!.length)}
              {(waits > 0 || set === 'waiting') && show('waiting', t('Built, waiting'), waits)}
              {show('left', t('Unfinished'), open.data!.filter((c) => c.left).length)}
              {show('shipped', t('Released'), counts?.counts.stages.shipped)}
              {show('dropped', t('Dropped'), dropped?.length)}
            </nav>
            <div className="ms-auto flex items-center gap-4">{filters}</div>
          </div>
          {set === 'left' && rows.length > 0 && (
            <p className="border-b border-soft px-4 py-2 text-body text-muted">
              {t('Begun in the repository, with nobody on it. Hand it to an agent, or say that it is released.')}
            </p>
          )}
          {!rows.length && (
            <Empty icon="list-checks" title={filtered ? t('Nothing fits the filter') : t('Nothing here now')} />
          )}
          {set === 'shipped' ? (
            <Results all={rows.slice(0, most)} />
          ) : (
            <Rows
              rows={rows.slice(0, most)}
              drag={edit && !past && !filtered}
              move={move}
              lead={
                edit && !past
                  ? (c) => (
                      <input
                        type="checkbox"
                        className="z-raised mt-[3px] me-1 size-4 shrink-0 accent-(--ot-accent)"
                        aria-label={t('Choose {ref}', { ref: c.ref })}
                        checked={picked.includes(c.ref)}
                        onChange={() =>
                          setPicked(picked.includes(c.ref) ? picked.filter((r) => r !== c.ref) : [...picked, c.ref])
                        }
                      />
                    )
                  : undefined
              }
              menu={
                edit && !past
                  ? (c) => [
                      { name: t('Hand to an agent'), icon: 'bot', do: () => setHanding([c.ref]) },
                      { name: t('To the top'), icon: 'arrow-up', do: () => void move([c.ref], c.stage, 'start') },
                      { name: t('To the bottom'), icon: 'arrow-down', do: () => void move([c.ref], c.stage, 'end') },
                      ...targets
                        .filter((s) => s !== c.stage)
                        .map((s) => ({
                          name: t(STAGE[s].name),
                          icon: STAGE[s].icon,
                          do: () => void move([c.ref], s),
                        })),
                    ]
                  : undefined
              }
            />
          )}
          {set === 'shipped' &&
            rows.length <= most &&
            (counts?.counts.stages.shipped ?? 0) > (shipped?.length ?? 0) && (
              <p className="border-t border-soft px-4 py-2.5 text-meta text-muted">
                {t('These are the latest {n}. The search at the top finds the older ones.', { n: shipped!.length })}
              </p>
            )}
          {rows.length > most && (
            <button
              type="button"
              className="min-h-11 w-full border-t border-soft text-body text-accent hover:underline"
              onClick={() => setMost(most + 100)}
            >
              {t('Show more ({n} left)', { n: rows.length - most })}
            </button>
          )}
        </div>
      )}
      {(edit || set === 'shipped') && !waiting && (
        <Bar
          state={
            picked.length ? (
              <Stands icon="list-checks" hue="blue">
                {t('{n} chosen', { n: picked.length })}
              </Stands>
            ) : set === 'shipped' ? (
              <Stands icon="rocket" hue="green">
                {many('One is released|{n} are released', counts?.counts.stages.shipped ?? rows.length)}
              </Stands>
            ) : (
              <Stands icon="git-pull-request" hue="green">
                {many('One open change|{n} open changes', open.data!.length)}
              </Stands>
            )
          }
        >
          {picked.length ? (
            <>
              <Menu
                label={t('Priority')}
                className="ui-btn ui-btn--secondary ui-btn--lg"
                items={PRIORITIES.map((p) => ({ name: t(PRIORITY[p].name), do: () => void rank(picked, p) }))}
              >
                {t('Priority')}
              </Menu>
              <Menu
                label={t('Move to')}
                className="ui-btn ui-btn--secondary ui-btn--lg"
                items={targets.map((s) => ({
                  name: t(STAGE[s].name),
                  icon: STAGE[s].icon,
                  do: () => void move(picked, s),
                }))}
              >
                {t('Move to')}
              </Menu>
              <Button size="lg" variant="primary" onClick={() => setHanding(picked)}>
                <Icon name="bot" />
                {t('Hand to an agent')}
              </Button>
            </>
          ) : set === 'shipped' ? (
            first && (
              <Link href={`/${project.slug}/changes/${first.ref}?look`} className="ui-btn ui-btn--primary ui-btn--lg">
                {t('Look at them one by one')}
                <Icon name="arrow-right" />
              </Link>
            )
          ) : (
            <Button size="lg" variant="primary" onClick={() => go(`/${project.slug}/edit/new`)}>
              <Icon name="plus" />
              {t('New change')}
            </Button>
          )}
        </Bar>
      )}
      {handing && (
        <HandOff
          refs={handing}
          onClose={() => {
            setHanding(undefined)
            setPicked([])
          }}
        />
      )}
      {releasing && (
        <Confirm
          title={t('Mark {refs} as released?', { refs: releasing.join(', ') })}
          yes={t('Mark as released')}
          onClose={() => setReleasing(undefined)}
          onYes={async () => {
            await run(
              () => ask('POST', base + '/move', { refs: releasing, stage: 'shipped' }),
              t('Released. What it does is part of the features.'),
            )
            setPicked([])
          }}
        >
          {t(
            'This publishes nothing. It records that people already have it, and what it does becomes part of the features. It cannot be taken back.',
          )}
        </Confirm>
      )}
    </Page>
  )
}

function Rows({
  rows,
  drag,
  move,
  lead,
  menu,
}: {
  rows: Change[]
  drag: boolean
  move: Move
  lead?: (c: Change) => ReactNode
  menu?: (c: Change) => MenuItem[]
}) {
  const [held, setHeld] = useState<string>()
  const [over, setOver] = useState<string>()
  // What is being built or released moves by what is done to it, not by hand.
  const fixed = (c: Change) => c.stage === 'building' && rows.find((x) => x.ref === held)?.stage !== 'building'
  return (
    <ul>
      {rows.map((c) => (
        <li
          key={c.ref}
          draggable={drag}
          onDragStart={(e) => (e.dataTransfer.setData('text/plain', c.ref), setHeld(c.ref))}
          onDragEnd={() => (setHeld(undefined), setOver(undefined))}
          onDragOver={(e) => {
            if (!held || held === c.ref || fixed(c)) return
            e.preventDefault()
            setOver(c.ref)
          }}
          onDrop={(e) => {
            e.preventDefault()
            if (held && held !== c.ref) void move([held], c.stage, c.ref)
          }}
          className={`border-t first:border-t-0 ${held && over === c.ref ? 'border-(--ot-accent-text) first:border-t!' : 'border-soft'} ${held === c.ref ? 'opacity-50' : ''}`}
        >
          <Row change={c} lead={lead?.(c)}>
            {menu && (
              <span className="-my-0.5 -me-1.5">
                <Menu label={t('More for {ref}', { ref: c.ref })} items={menu(c)}>
                  <Icon name="ellipsis" />
                </Menu>
              </span>
            )}
          </Row>
        </li>
      ))}
    </ul>
  )
}

/** What came out, the newest first: how it looks now, or in words where there is no picture. */
function Results({ all }: { all: Change[] }) {
  const { project } = useHere()
  return (
    <ul className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 max-sm:p-3">
      {all.map((c) => {
        const shot = c.after || c.before
        return (
          <li key={c.ref} className="card group relative flex flex-col overflow-hidden">
            {shot ? (
              <img
                src={`/api/v1/projects/${project.slug}/images/${shot}`}
                alt=""
                loading="lazy"
                className="aspect-[16/9] w-full border-b border-soft bg-sunken object-cover object-top"
              />
            ) : (
              <p className="grid place-content-center border-b border-soft bg-sunken px-6 py-4 text-center sm:aspect-[16/9]">
                <span className="line-clamp-6 text-prose text-default wrap-anywhere">
                  {inline(c.summary || c.gist)}
                </span>
              </p>
            )}
            <div className="flex flex-1 flex-col gap-1 p-4">
              <Link
                href={`/${project.slug}/changes/${c.ref}?look`}
                className="line-clamp-2 text-title text-strong wrap-anywhere after:absolute after:inset-0"
              >
                {c.title}
              </Link>
              {!!shot && c.summary && (
                <span className="line-clamp-2 text-body text-muted wrap-anywhere">{inline(c.summary)}</span>
              )}
              <span className="mt-auto flex items-center gap-1.5 pt-1.5 text-meta text-muted">
                {c.ref}, {c.shipped ? <Ago at={c.shipped} /> : t('Released')}
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const FEW = 20

/** From what comes in to what went out, a column for each place a change can be. */
function Board({ all, out, move }: { all: Change[]; out: Change[]; move: Move }) {
  const { project, edit } = useHere()
  const { data: inputs } = useData<Input[]>(`/projects/${project.slug}/inputs?state=new`)
  const [held, setHeld] = useState<Change>()
  const [over, setOver] = useState<string>()
  const fresh = (inputs ?? []).filter((i) => !i.held).toSorted((a, b) => b.created - a.created)
  const stages: Stage[] = ['proposed', 'backlog', 'next', 'building', 'review', 'release', 'shipped']
  const waits = all.filter(onHold)
  // What is built and waits has a column of its own: nobody has to do anything there, so nothing is dropped on it.
  const lists = stages
    .flatMap((s) => [
      {
        s,
        id: s as string,
        of:
          s === 'shipped'
            ? out.toSorted((a, b) => b.shipped - a.shipped)
            : all.filter((c) => c.stage === s && !onHold(c)).toSorted((a, b) => +a.left - +b.left),
      },
      ...(s === 'building' && waits.length ? [{ s, id: 'waiting', of: waits }] : []),
    ])
    .filter(({ s, of }) => of.length || (s !== 'release' && s !== 'backlog'))
  const drop = (s: Stage, before?: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!held || held.ref === before) return
      e.preventDefault()
      e.stopPropagation()
      setOver(before ?? s)
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (held && (held.stage !== s || before || s !== 'building')) {
        if (s !== held.stage || (s !== 'building' && s !== 'shipped')) void move([held.ref], s, before ?? 'end')
      }
      setHeld(undefined)
      setOver(undefined)
    },
  })
  const column = (id: string, head: ReactNode, n: number, children: ReactNode, on = {}) => (
    <section
      key={id}
      {...on}
      className={`flex max-h-full w-66 shrink-0 flex-col rounded-card border bg-raised max-sm:w-[85vw] ${over === id ? 'border-(--ot-accent-text)' : 'border-default'}`}
    >
      <h2 className="flex min-h-10 items-center gap-2 px-3 text-body font-semibold text-strong">
        {head}
        <Num n={n} />
      </h2>
      <div className="grid min-h-16 grid-cols-1 content-start gap-2 overflow-y-auto px-2 pb-2">{children}</div>
    </section>
  )
  return (
    <div className="relative -mx-4 flex h-[calc(100dvh-8.5rem)] min-h-96 items-start gap-3 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6">
      {fresh.length > 0 &&
        column(
          'new',
          <>
            <Icon name="inbox" className="text-muted" />
            {t('Incoming')}
          </>,
          fresh.length,
          fresh.slice(0, FEW).map((i) => (
            <Link
              key={i.ref}
              href={`/${project.slug}/inbox/${i.ref}`}
              className="panel block px-3 py-2 hover:border-strong"
            >
              <span className="flex items-center gap-1.5 text-meta text-muted">
                <Icon name={i.kind === 'idea' ? 'lightbulb' : 'message-square'} size="xs" />
                {i.ref}
              </span>
              <span className="line-clamp-3 text-body text-strong wrap-anywhere">{plain(i.text).title}</span>
            </Link>
          )),
        )}
      {lists.map(({ s, id, of }) =>
        column(
          id,
          <>
            <span className="-mt-[3px]">
              <StageIcon of={id === 'waiting' ? of[0] : { stage: s }} />
            </span>
            {id === 'waiting' ? t('Built, waiting') : t(STAGE[s].name)}
          </>,
          of.length,
          <>
            {of.slice(0, FEW).map((c) => (
              <article
                key={c.ref}
                draggable={edit && s !== 'shipped'}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', c.ref)
                  setHeld(c)
                }}
                onDragEnd={() => (setHeld(undefined), setOver(undefined))}
                {...drop(s, s === 'building' || s === 'shipped' ? undefined : c.ref)}
                className={`panel hover:border-strong ${over === c.ref ? 'border-t-(--ot-accent-text)!' : ''} ${held?.ref === c.ref ? 'opacity-50' : ''}`}
              >
                <Tile c={c} />
              </article>
            ))}
            {of.length > FEW && (
              <Link
                href={`/${project.slug}/pipeline?view=list&stage=${id}`}
                className="px-1 py-1 text-meta text-accent hover:underline"
              >
                {t('Show all {n}', { n: of.length })}
              </Link>
            )}
          </>,
          edit && id !== 'waiting' ? drop(s) : {},
        ),
      )}
    </div>
  )
}

function Tile({ c }: { c: Change }) {
  const { project } = useHere()
  const areas = useAreas()
  return (
    <Link href={`/${project.slug}/changes/${c.ref}`} draggable={false} className="block px-3 py-2">
      <span className="flex items-center gap-2 text-meta text-muted">
        {c.ref}
        {c.priority !== 'none' && <PriorityMark value={c.priority} />}
        <span className="ms-auto flex items-center gap-2">
          {c.stage === 'building' && <Tally done={c.done} all={c.tasks} />}
          {c.work && <Face name={c.work.who} kind="agent" />}
        </span>
      </span>
      <span className="line-clamp-3 text-body font-medium text-strong wrap-anywhere">{c.title}</span>
      <span className="mt-1 flex flex-wrap gap-1">
        {areas(c.features)
          .slice(0, 2)
          .map((a) => (
            <Label key={a}>{a}</Label>
          ))}
      </span>
      {(c.work || c.left || c.waits.length > 0) && c.stage !== 'shipped' && (
        <span className="mt-1 block truncate text-meta text-muted">
          <Standing of={c} />
        </span>
      )}
    </Link>
  )
}
