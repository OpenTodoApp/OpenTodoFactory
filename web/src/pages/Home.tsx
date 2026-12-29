// Where a person begins: what waits for them, the line of the factory, who is at work and what is next. The bar opens the first.
import { useEffect, useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Counts, type Input, type Takes } from '../api'
import { Bar, Stands } from '../Bar'
import { useTurns, type Turn } from '../Decide'
import { LastCheck } from '../Hand'
import { ago, many, t } from '../i18n'
import { HomeLine } from '../Line'
import { Beside, Thoughts, useThoughts, Write } from '../Thoughts'
import { begin, leave, TAKES } from '../Round'
import { StageIcon, Standing } from '../List'
import { BranchClosed } from '../MainBranch'
import { inline } from '../md'
import { held, need } from '../need'
import { Empty, Num, Page, run, useHere, useMinute, Waiting } from '../parts'
import { plain } from '../plain'
import { Late } from '../Missed'
import { missed, useQueue } from '../queue'
import { Link } from '../router'
import { Steps } from '../Timeline'
import { GoOn, isQuiet, LetMerge, Working } from '../Yours'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const FEW = 6

/** A list without a box: its name, and one line for each. */
function List({
  name,
  all,
  aside,
  children,
}: {
  name: string
  all: ReactNode[]
  aside?: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  if (!all.length) return null
  return (
    <section className="-mx-3">
      <header className="mb-1 flex min-h-7 flex-wrap items-center gap-x-2 px-3 text-body text-muted">
        <h2 className="font-semibold whitespace-nowrap text-strong">{name}</h2>
        <Num n={all.length} />
        {aside && <span className="ms-auto">{aside}</span>}
      </header>
      {children}
      <ul>{all.slice(0, open ? undefined : FEW)}</ul>
      {all.length > FEW && !open && (
        <button
          type="button"
          className="min-h-9 px-3 text-body text-muted hover:text-strong"
          onClick={() => setOpen(true)}
        >
          {t('Show all {n}', { n: all.length })}
        </button>
      )}
    </section>
  )
}

const One = ({ children }: { children: ReactNode }) => (
  <li className="relative flex min-h-11 items-start gap-3 rounded-card px-3 py-2.5 text-body hover:bg-hover">
    {children}
  </li>
)
const To = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="font-medium text-strong wrap-anywhere after:absolute after:inset-0">
    {children}
  </Link>
)

/** What waits for the person, one card each. The first shows its pictures, so that a choice can begin here. */
function Turns({ all }: { all: Turn[] }) {
  const { project } = useHere()
  const [open, setOpen] = useState(false)
  if (!all.length) return null
  return (
    <section aria-label={t('Waits for you')} className="grid grid-cols-1 gap-3">
      <ul className="grid grid-cols-1 gap-3">
        {all.slice(0, open ? undefined : FEW).map((d, n) => {
          const shots = n
            ? []
            : d.images
              ? [
                  { id: d.images.before, name: t('Before') },
                  { id: d.images.after, name: t('After') },
                ]
              : d.choices.flatMap((c) => (c.image ? [{ id: c.image, name: c.label }] : []))
          const few = shots.filter((s) => s.id).slice(0, 3)
          return (
            <li key={d.key} data-hue={d.hue} className="card group relative p-4">
              <div className="flex items-center gap-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-control bg-hue-soft text-hue-solid">
                  <Icon name={d.icon} size="md" />
                </span>
                <span className="min-w-0 flex-1">
                  <Link
                    href={d.href}
                    className="line-clamp-2 text-title text-strong wrap-anywhere after:absolute after:inset-0"
                  >
                    {d.question}
                  </Link>
                  <span className="line-clamp-1 text-body text-muted">
                    {d.kind}
                    {!!d.asks?.length && <>: {inline(d.asks.map((a) => a.replace(/\.$/, '')).join(' · '))}</>}
                  </span>
                </span>
                <Icon name="arrow-right" className="text-muted group-hover:text-strong" />
              </div>
              {few.length > 0 && (
                <div className={`mt-4 grid gap-2.5 ${few.length > 2 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {few.map((s) => (
                    <figure key={s.id} className="overflow-hidden rounded-control border border-default bg-raised">
                      <img
                        src={`/api/v1/projects/${project.slug}/images/${s.id}`}
                        alt=""
                        loading="lazy"
                        className="aspect-[16/10] w-full object-cover object-top"
                      />
                      <figcaption className="truncate px-2.5 py-1.5 text-meta text-muted">{s.name}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {all.length > FEW && !open && (
        <button
          type="button"
          className="min-h-9 justify-self-start px-3 text-body text-muted hover:text-strong"
          onClick={() => setOpen(true)}
        >
          {t('Show all {n}', { n: all.length })}
        </button>
      )}
    </section>
  )
}

/** What came out last, with its pictures: something to look at when nothing waits. */
function JustOut() {
  const { project } = useHere()
  const { data } = useData<Change[]>(`/projects/${project.slug}/changes?stage=shipped`)
  const all = (data ?? []).filter((c) => c.after).slice(0, 3)
  if (!all.length) return null
  return (
    <section>
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-title text-strong">{t('Just released')}</h2>
        <Link href={`/${project.slug}/pipeline?stage=shipped`} className="text-body text-accent hover:underline">
          {t('See all')}
        </Link>
      </header>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {all.map((c) => (
          <li key={c.ref} className="card relative flex overflow-hidden sm:flex-col">
            <img
              src={`/api/v1/projects/${project.slug}/images/${c.after}`}
              alt=""
              loading="lazy"
              className="aspect-[16/10] w-full bg-sunken object-cover object-top max-sm:w-32 max-sm:shrink-0 sm:border-b sm:border-soft"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1 p-3 sm:p-4">
              <Link
                href={`/${project.slug}/changes/${c.ref}`}
                className="line-clamp-2 text-body font-medium text-strong wrap-anywhere after:absolute after:inset-0"
              >
                {c.title}
              </Link>
              <span className="mt-auto text-meta text-muted">{ago(c.shipped)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What waits for the agents, in the order they take it. What is accepted can be moved up and down. */
function InLine({ changes, inputs }: { changes: Change[]; inputs: Input[] }) {
  const { project, edit } = useHere()
  const { queue } = useQueue()
  if (!queue) return null
  const built = queue.items.filter((i) => i.why === 'build')
  const move = (ref: string, before: string) =>
    run(() => ask('POST', `/projects/${project.slug}/move`, { refs: [ref], stage: 'next', before }))
  const button = 'ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm'
  return (
    <List
      name={t('In line for the agents')}
      aside={<LastCheck wait />}
      all={queue.items.flatMap((q, n) => {
        const at = built.indexOf(q)
        const c = changes.find((x) => x.ref === q.ref)
        const i = inputs.find((x) => x.ref === q.ref)
        if (!c && !i) return []
        return [
          <One key={q.ref}>
            <span className="w-4 shrink-0 text-center text-muted tabular-nums">{n + 1}</span>
            <span className="min-w-0 flex-1">
              <To href={`/${project.slug}/${c ? 'changes' : 'inbox'}/${q.ref}`}>
                {c ? c.title : plain(i!.text).title}
              </To>
              {q.waits.length > 0 && (
                <span className="block text-meta text-muted">
                  {t('Waits for {refs}', { refs: q.waits.join(', ') })}
                </span>
              )}
              {q.for && (
                <span className="block text-meta text-muted">
                  {t('Built. First for {name}, who built it', { name: q.for })}
                </span>
              )}
            </span>
            {edit && at >= 0 && built.length > 1 && (
              <span className="z-raised -my-1 flex max-md:hidden">
                <button
                  type="button"
                  className={button}
                  disabled={at < 1}
                  aria-label={t('Earlier')}
                  onClick={() => move(q.ref, built[at - 1].ref)}
                >
                  <Icon name="arrow-up" />
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={at === built.length - 1}
                  aria-label={t('Later')}
                  onClick={() => move(q.ref, built[at + 2]?.ref ?? 'end')}
                >
                  <Icon name="arrow-down" />
                </button>
              </span>
            )}
          </One>,
        ]
      })}
    >
      {!project.starts && built.length > 0 && (
        <p className="px-3 pb-1.5 text-meta text-muted">
          {t('In this project agents begin what is accepted only when you hand it over.')}
        </p>
      )}
    </List>
  )
}

/** What waits, by what it takes of the person. A group is answered one after the other. */
function ByTime({ groups }: { groups: [Takes, Turn[]][] }) {
  const { project } = useHere()
  return (
    <section>
      <h2 className="mb-3 text-title text-strong">{t('How much time do you have?')}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {groups.map(([takes, all]) => (
          <li key={takes} data-hue={TAKES[takes].hue}>
            <button
              type="button"
              onClick={() => begin(project.slug, all)}
              className="card flex h-full w-full flex-col gap-3 p-4 text-start"
            >
              <span className="flex w-full items-center gap-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-control bg-hue-soft text-hue-solid">
                  <Icon name={TAKES[takes].icon} size="md" />
                </span>
                <span className="flex-1 text-title text-strong">{t(TAKES[takes].name)}</span>
                <span className="text-title font-semibold text-strong tabular-nums">{all.length}</span>
              </span>
              <span className="line-clamp-2 text-body text-muted">{all.map((d) => d.question).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function HomePage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const turns = useTurns()
  const open = useData<Change[]>(base + '/changes')
  const { data: inputs } = useData<Input[]>(base + '/inputs?state=new')
  const thoughts = useThoughts()
  useEffect(() => void leave(), []) // who comes back here ended the round
  const { queue } = useQueue()
  useMinute()
  const { data: whole } = useData<{ counts: Counts }>(base)
  if (!turns || !open.data || !inputs || !whole)
    return (
      <Page title={t('Home')} head={<></>}>
        <Waiting error={open.error} />
      </Page>
    )
  const live = open.data.filter((c) => c.work && !c.work.hold)
  const waiting = open.data.filter(held)
  const left = open.data.filter((c) => c.left).toSorted((a, b) => b.updated - a.updated)
  const empty = !open.data.length && !turns.length && !whole.counts.features && !inputs.length
  // A few stay a list; of many, one sees what fits the time there is.
  const groups = (Object.keys(TAKES) as Takes[])
    .map((takes): [Takes, Turn[]] => [takes, turns.filter((d) => d.takes === takes)])
    .filter(([, all]) => all.length)
  const lots = edit && turns.length > FEW
  const minute = lots && groups[0][0] === 'minute' ? groups[0][1] : undefined
  const first = (minute ?? turns)[0]
  const working = live.filter((c) => !isQuiet(c.work!)).length
  // Whoever is at work takes what waits when done.
  const late = working ? 0 : missed(queue)
  // Nothing to look at: the page asks what comes next, in the middle.
  const calm = edit && !turns.length && !live.length
  return (
    <Page title={t('Home')} head={empty ? <h1 className="sr-only">{t('Home')}</h1> : <></>}>
      {!!late && <Late due={late} />}
      {calm && empty && (
        <section className="mx-auto grid max-w-xl grid-cols-1 gap-4 pt-[12vh]">
          <h2 className="text-center text-h1 text-strong">{t('What would you like to change?')}</h2>
          <Write of={thoughts} />
          <Thoughts of={thoughts} />
        </section>
      )}
      {empty && calm ? (
        <p className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-3 text-body text-muted">
          {t('Or read in what a repository already has.')}
          <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </p>
      ) : empty ? (
        <Empty icon="lightbulb" title={t('Nothing here yet')}>
          <p>{t('Write an idea, or read in what a repository already has.')}</p>
          <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </Empty>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-8">
          <BranchClosed />
          <header>
            <h1 className="text-display text-strong max-sm:text-h1">
              {turns.length
                ? many('One thing waits for you|{n} things wait for you', turns.length)
                : t('Nothing waits for you')}
            </h1>
            {calm ? (
              <h2 className="mt-1 text-prose text-muted">{t('What would you like to change?')}</h2>
            ) : (
              <p className="mt-1 text-prose text-muted xl:hidden">
                {working
                  ? many('Agents work on one thing|Agents work on {n} things', working)
                  : t('No agent is at work')}
              </p>
            )}
          </header>
          {calm && (
            <div className="-mt-3 grid grid-cols-1 gap-4">
              <Write of={thoughts} />
              <Thoughts of={thoughts} />
            </div>
          )}
          {lots ? <ByTime groups={groups} /> : <Turns all={turns} />}
          {!project.agentsMerge && open.data.some((c) => c.stage === 'review' && need(c, project) === 'look') && (
            <LetMerge />
          )}
          <HomeLine open={open.data} />
          {!turns.length && <JustOut />}
          <List
            name={t('At work now')}
            all={live.map((c) => (
              <One key={c.ref}>
                <span className="grid min-w-0 flex-1 gap-1.5" data-hue="violet">
                  <To href={at('/changes/' + c.ref)}>{c.title}</To>
                  <span className="flex min-w-0 items-center gap-2.5 text-meta text-muted">
                    <Working c={c} />
                  </span>
                  <Steps done={c.done} all={c.tasks} live={!isQuiet(c.work!)} />
                  <GoOn c={c} size="sm" />
                </span>
              </One>
            ))}
          />
          {[
            { name: t('Built, waiting'), of: waiting },
            { name: t('Unfinished'), of: left },
          ].map((g) => (
            <List
              key={g.name}
              name={g.name}
              all={g.of.map((c) => (
                <One key={c.ref}>
                  <StageIcon of={c} />
                  <span className="min-w-0 flex-1">
                    <To href={at('/changes/' + c.ref)}>{c.title}</To>
                    <span className="line-clamp-1 text-meta text-muted">
                      <Standing of={c} />
                    </span>
                  </span>
                </One>
              ))}
            />
          ))}
          <InLine changes={open.data} inputs={inputs} />
        </div>
      )}
      {edit && !calm && <Beside of={thoughts} working={working} />}
      <Bar
        chat={{ count: thoughts.all.length, pen: true, can: edit && !calm, open: thoughts.open }}
        state={
          turns.length ? (
            <span className="min-w-0 truncate">
              {t('First')}: <span className="font-medium text-strong">{first.question}</span>
            </span>
          ) : late ? (
            <Stands icon="triangle-alert" hue="orange">
              {t('The agents are late')}
            </Stands>
          ) : (
            <Stands icon="circle-check" hue="green">
              {t('Nothing waits for you')}
            </Stands>
          )
        }
      >
        {minute ? (
          <Button size="lg" variant="primary" onClick={() => begin(project.slug, minute)}>
            {t('I have a minute')}
            <Icon name="arrow-right" />
          </Button>
        ) : (
          turns.length > 0 && (
            <Link href={turns[0].href} className="ui-btn ui-btn--primary ui-btn--lg">
              {turns.length > 1 ? t('Open the first') : t('Look at it')}
            </Link>
          )
        )}
      </Bar>
    </Page>
  )
}
