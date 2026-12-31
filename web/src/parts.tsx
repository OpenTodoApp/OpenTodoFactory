// The pieces every page is made of: how a stage, a priority, a test and a change look, and the frames around them.
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  ask,
  Refused,
  refresh,
  type Change,
  type Finding,
  type Op,
  type Priority,
  type Project,
  type Quality,
  type Stage,
  type Status,
  type TestState,
} from './api'
import { ago, lang, t, when } from './i18n'
import { Link } from './router'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { copyText } from './ui/copy'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'
import { useModal } from './ui/useModal'

export interface Here {
  status: Status
  project: Project
  edit: boolean // whether this person may
}
export const HereContext = createContext<Here | null>(null)
export const useHere = () => useContext(HereContext)!

// ---- Messages

let show: (text: string, bad?: boolean) => void = () => {}
export const say = (text: string) => show(text)

/** Does something, says when it is refused, and has the page read again. */
export async function run<T>(what: () => Promise<T>, done?: string): Promise<T | undefined> {
  try {
    const got = await what()
    if (done) show(done)
    refresh()
    return got
  } catch (e) {
    show(e instanceof Refused ? t(e.message) : String(e), true)
  }
}

/** Changes what a project says of itself. */
export function useSet() {
  const { project } = useHere()
  return (more: Partial<Project>, done?: string) => run(() => ask('PUT', `/projects/${project.slug}`, more), done)
}

export function Messages() {
  const [now, setNow] = useState<{ text: string; bad?: boolean; id: number }>()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    show = (text, bad) => setNow({ text, bad, id: Date.now() })
  }, [])
  useEffect(() => {
    if (!now) return
    box.current?.showPopover?.() // above an open dialog
    const timer = setTimeout(() => setNow(undefined), now.bad ? 12_000 : 4000)
    return () => clearTimeout(timer)
  }, [now])
  if (!now) return null
  return (
    <div
      key={now.id}
      ref={box}
      popover="manual"
      role={now.bad ? 'alert' : 'status'}
      className="fixed inset-auto bottom-28 left-1/2 z-tooltip m-0 flex w-max max-w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-2 rounded-popover border border-strong bg-pop px-3 py-2 text-body whitespace-pre-line text-default shadow-3"
    >
      <Icon
        name={now.bad ? 'triangle-alert' : 'check'}
        className={`mt-0.5 ${now.bad ? 'text-danger' : 'text-success'}`}
      />
      <span className="max-h-60 min-w-0 overflow-auto wrap-anywhere">{now.text}</span>
      <button
        type="button"
        className="ui-btn ui-btn--ghost -my-1 -me-1.5 size-7 p-0"
        aria-label={t('Close')}
        onClick={() => setNow(undefined)}
      >
        <Icon name="x" />
      </button>
    </div>
  )
}

export async function copy(text: string, done = t('Copied.')) {
  if (await copyText(text)) show(done)
  else show(t('This browser did not let the text be copied.'), true)
}

// ---- What things look like

export const STAGE: Record<Stage, { name: string; hue: Hue; icon: IconName }> = {
  proposed: { name: 'Proposed', hue: 'violet', icon: 'circle-dot' },
  backlog: { name: 'Backlog', hue: 'slate', icon: 'circle-dashed' },
  next: { name: 'Next up', hue: 'blue', icon: 'circle-dot' },
  building: { name: 'Being built', hue: 'orange', icon: 'circle-half' },
  review: { name: 'In review', hue: 'cyan', icon: 'eye' },
  release: { name: 'Ready for release', hue: 'teal', icon: 'rocket' },
  shipped: { name: 'Released', hue: 'green', icon: 'circle-check' },
  dropped: { name: 'Dropped', hue: 'slate', icon: 'circle-slash' },
}
/** What a stage means, for whoever points at its icon. */
export const STAGE_SAYS: Record<Stage, string> = {
  proposed: 'Proposed: nobody builds it until you say yes',
  backlog: 'Backlog: wanted, but not next',
  next: 'Next up: an agent can take it',
  building: 'Being built: an agent is on it',
  review: 'In review: built, and being checked and tried',
  release: 'Ready for release: checked, and goes out with the next one',
  shipped: 'Released: people have it',
  dropped: 'Dropped: given up, kept on record',
}
export const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low', 'none']
export const PRIORITY: Record<Priority, { name: string; hue: Hue }> = {
  urgent: { name: 'Urgent', hue: 'red' },
  high: { name: 'High', hue: 'orange' },
  medium: { name: 'Medium', hue: 'blue' },
  low: { name: 'Low', hue: 'slate' },
  none: { name: 'No priority', hue: 'slate' },
}
export const FINDING: Record<Finding['kind'], { name: string; hue: Hue; icon: IconName }> = {
  inconsistency: { name: 'Inconsistency', hue: 'red', icon: 'triangle-alert' },
  duplicate: { name: 'Duplicate', hue: 'orange', icon: 'layers' },
  gap: { name: 'Gap', hue: 'yellow', icon: 'circle' },
  opportunity: { name: 'Opportunity', hue: 'green', icon: 'lightbulb' },
  question: { name: 'Question', hue: 'blue', icon: 'circle-help' },
}
export const OP: Record<Op, { name: string; hue: Hue }> = {
  add: { name: 'Adds', hue: 'green' },
  modify: { name: 'Alters', hue: 'blue' },
  remove: { name: 'Removes', hue: 'red' },
  rename: { name: 'Renames', hue: 'violet' },
}
export const TEST: Record<TestState, { name: string; dot: string }> = {
  passing: { name: 'Test passes', dot: 'bg-success' },
  failing: { name: 'Test fails', dot: 'bg-danger' },
  written: { name: 'Test written, not run', dot: 'bg-info' },
  planned: { name: 'Test planned', dot: 'border-[1.5px] border-current text-info' },
  '': { name: 'No test', dot: 'border-[1.5px] border-dashed border-strong' },
}

export function StageMark({ stage, words = true }: { stage: Stage; words?: boolean }) {
  const s = STAGE[stage]
  return (
    <span
      data-hue={s.hue}
      data-tip={words ? undefined : t(s.name)}
      className="inline-flex shrink-0 items-center gap-1 rounded-chip bg-hue-soft px-1.5 py-px text-hint whitespace-nowrap text-hue"
    >
      <Icon name={s.icon} size="xs" label={words ? undefined : t(s.name)} />
      {words && t(s.name)}
    </span>
  )
}

export function PriorityMark({ value }: { value: Priority }) {
  const p = PRIORITY[value]
  const bars = 4 - PRIORITIES.indexOf(value)
  return (
    <span
      data-hue={p.hue}
      data-tip={t('Priority: {name}', { name: t(p.name) })}
      className="inline-flex h-3.5 shrink-0 items-end gap-0.5"
    >
      <span className="sr-only">{t(p.name)}</span>
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          aria-hidden="true"
          className={`w-[3px] rounded-full ${n <= bars ? 'bg-hue-solid' : 'bg-stat-track'} ${['h-1', 'h-2', 'h-[0.6875rem]', 'h-3.5'][n - 1]}`}
        />
      ))}
    </span>
  )
}

export function TestDot({ state, words }: { state: TestState; words?: boolean }) {
  const x = TEST[state]
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 text-meta text-muted"
      data-tip={words ? undefined : t(x.name)}
    >
      <span aria-hidden="true" className={`size-2.5 rounded-full ${x.dot}`} />
      <span className={words ? '' : 'sr-only'}>{t(x.name)}</span>
    </span>
  )
}

/** How much of something is tested: scenarios that pass, fail, have a test, or have none. */
export function QualityBar({ q, wide }: { q: Quality; wide?: boolean }) {
  if (!q.scenarios) return null
  const said = t('{passing} of {all} scenarios pass, {failing} fail, {planned} have a test that did not run', {
    ...q,
    all: q.scenarios,
  })
  const part = (n: number) => ({ width: `${(100 * n) / q.scenarios}%` })
  return (
    <span className="inline-flex items-center gap-1.5 text-hint text-muted tabular-nums" data-tip={said}>
      <Icon name="list-checks" size="xs" />
      <span
        aria-hidden="true"
        className={`flex h-1.5 ${wide ? 'w-40' : 'w-12'} overflow-hidden rounded-full bg-stat-track`}
      >
        <span className="bg-success" style={part(q.passing)} />
        <span className="bg-danger" style={part(q.failing)} />
      </span>
      <span className="sr-only">{said}</span>
      <span aria-hidden="true">
        {q.passing}/{q.scenarios}
      </span>
    </span>
  )
}

export function Progress({ done, all }: { done: number; all: number }) {
  if (!all) return null
  return (
    <span
      className="inline-flex items-center gap-1.5 text-hint text-muted tabular-nums"
      data-tip={t('{done} of {all} tasks done', { done, all })}
    >
      <Icon name="check" size="xs" />
      <span aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-full bg-stat-track">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${(100 * done) / all}%` }} />
      </span>
      {done}/{all}
    </span>
  )
}

export function Who({ name, kind }: { name: string; kind: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Face name={name} kind={kind} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** Draws again as time goes by, so that what says “2 min ago” stays true on a page left open. */
export function useMinute() {
  const [, draw] = useState(0)
  useEffect(() => {
    const tick = setInterval(() => draw((n) => n + 1), 30_000)
    return () => clearInterval(tick)
  }, [])
}

export function Ago({ at }: { at: number }) {
  useMinute()
  return (
    <time dateTime={new Date(at * 1000).toISOString()} data-tip={when(at)} className="whitespace-nowrap">
      {ago(at)}
    </time>
  )
}

export const Ref = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 font-mono text-hint text-muted">{children}</span>
)

/** Who is on a change right now, and what they said last. */
export function WorkLine({ change }: { change: Change }) {
  const w = change.work
  if (!w) return null
  return (
    <span className="flex max-w-full min-w-0 items-center gap-1.5 text-meta text-muted">
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ${w.quiet ? 'bg-warning' : 'bg-success pulse-dot'}`}
      />
      <span className="max-w-full min-w-0 shrink-0 truncate font-medium text-default">{w.who}</span>
      <span className="truncate">
        {w.quiet ? t('quiet since {time}', { time: ago(w.beat) }) : w.note || t('at work')}
      </span>
    </span>
  )
}

export function LinkMark({ link }: { link: Change['links'][number] }) {
  const icon: IconName = link.kind === 'pr' ? 'git-pull-request' : link.kind === 'issue' ? 'circle-alert' : 'link'
  const number = /\/(?:pull|issues)\/(\d+)/.exec(link.url)?.[1]
  const hue = link.state === 'merged' ? 'violet' : link.state === 'open' ? 'green' : 'slate'
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noreferrer noopener"
      data-hue={hue}
      data-tip={[link.title, link.state].filter(Boolean).join(' · ') || link.url}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 rounded-chip bg-hue-soft px-1.5 py-px text-hint text-hue hover:underline"
    >
      <Icon name={icon} size="xs" />
      {number ? `#${number}` : t(link.kind === 'commit' ? 'commit' : 'link')}
    </a>
  )
}

// ---- Frames

/** The frame of a page: what it is, what can be done, and its content in one column. The shell scrolls it. */
/** Every page has the same width and begins at the same edge: `column` in index.css. What is in it fills it, and only running text is
 * narrower. */
export function Page({
  title,
  lead,
  crumbs,
  tools,
  wide,
  head,
  children,
}: {
  title: ReactNode
  lead?: ReactNode
  crumbs?: { name: string; href: string }[]
  /** What finds or filters what is on the page. What does something is in the bar. */
  tools?: ReactNode
  /** Open to the right, for a board, whose columns need the room. It begins where every page does. */
  wide?: boolean
  /** A head of its own in place of the title, which stays the name of the tab. */
  head?: ReactNode
  children: ReactNode
}) {
  const words = typeof title === 'string' ? title : undefined
  const { project } = useHere()
  useEffect(() => {
    document.title = [words, project.name, 'Factory'].filter(Boolean).join(' · ')
  }, [words, project.name])
  return (
    <div className={`column pt-6 pb-16 lg:pt-10 ${wide ? 'column--open' : ''}`}>
      {crumbs && (
        <nav className="mb-2 flex flex-wrap items-center gap-1.5 text-body text-muted" aria-label={t('Where it is')}>
          {crumbs.map((c) => (
            <span key={c.href} className="inline-flex items-center gap-1.5">
              <Link href={c.href} className="text-accent hover:underline">
                {c.name}
              </Link>
              /
            </span>
          ))}
        </nav>
      )}
      {head ?? (
        <header className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-80">
            <h1 className="text-display max-sm:text-h1 text-strong wrap-anywhere">{title}</h1>
            {lead && <p className="mt-0.5 max-w-3xl text-body text-muted wrap-anywhere">{lead}</p>}
          </div>
          {tools}
        </header>
      )}
      {children}
    </div>
  )
}

export function Section({
  title,
  count,
  action,
  children,
  className = '',
}: {
  title: string
  count?: number
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className}>
      <div className="mb-2 flex min-h-8 items-center gap-2">
        <h2 className="text-h3 text-strong">{title}</h2>
        {count !== undefined && <span className="text-meta text-muted tabular-nums">{count.toLocaleString(lang)}</span>}
        {action && <div className="ms-auto flex items-center gap-1.5">{action}</div>}
      </div>
      {children}
    </section>
  )
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`panel ${className}`}>{children}</div>
)

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-12 text-center">
      <Icon name={icon} size="lg" className="mb-1 text-muted" />
      <h2 className="text-title text-strong">{title}</h2>
      {children && <div className="flex flex-col items-center gap-4 text-body text-muted">{children}</div>}
    </div>
  )
}

/** What stands in for a page while it is read, or when it cannot be. */
export function Waiting({ error }: { error?: Refused }) {
  if (error)
    return (
      <Empty icon="triangle-alert" title={t(error.status === 404 ? 'There is nothing here' : 'This could not be read')}>
        {error.status !== 404 && error.message}
      </Empty>
    )
  return (
    <div className="grid grid-cols-1 gap-2 py-2" aria-busy="true" aria-label={t('Loading')}>
      {[60, 90, 75].map((w) => (
        <div
          key={w}
          className="h-5 animate-pulse rounded-chip bg-sunken motion-reduce:animate-none"
          style={{ width: `${w}%` }}
        />
      ))}
    </div>
  )
}

export function Dialog({
  title,
  onClose,
  footer,
  wide,
  side,
  children,
}: {
  title: string
  onClose: () => void
  footer?: ReactNode
  wide?: boolean
  /** At the side of the window, with the page still in sight. */
  side?: boolean
  children: ReactNode
}) {
  const ref = useModal()
  const id = useId()
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={`ui-dialog ${wide ? 'sm:w-[min(calc(100vw-3rem),68rem)]' : side ? 'ui-dialog--side' : ''}`}
      onClick={(e) => side && e.target === e.currentTarget && onClose()}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <header className="flex min-h-12 items-center gap-2 border-b border-soft ps-4 pe-2">
        <h2 id={id} className="flex-1 truncate text-title text-strong">
          {title}
        </h2>
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Close')}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-soft px-4 py-3">{footer}</footer>}
    </dialog>
  )
}

/** Asks before something that cannot be undone. */
export function Confirm({
  title,
  yes,
  onYes,
  onClose,
  children,
}: {
  title: string
  yes: string
  onYes: () => Promise<unknown>
  onClose: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onYes()
              onClose()
            }}
          >
            {yes}
          </Button>
        </>
      }
    >
      <div className="text-body">{children}</div>
    </Dialog>
  )
}

export interface MenuItem {
  name: string
  icon?: IconName
  /** The colour of its icon, and what it does. */
  hue?: Hue
  hint?: string
  danger?: boolean
  on?: boolean
  do: () => void
}

/** A button that opens a list of actions. The browser's popover closes it on a click outside and on Escape. */
export function Menu({
  label,
  items,
  children,
  className = 'ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm',
}: {
  label: string
  items: (MenuItem | null | false)[]
  children: ReactNode
  className?: string
}) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        popoverTarget={id}
      >
        {children}
      </button>
      <div
        ref={box}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="ui-menu fixed inset-auto m-0 max-h-[70dvh] min-w-44 overflow-y-auto"
        onToggle={(e) => {
          if (e.newState !== 'open' || !box.current || !button.current) return
          const a = button.current.getBoundingClientRect()
          const b = box.current.getBoundingClientRect()
          const top = a.bottom + 4 + b.height > innerHeight ? Math.max(8, a.top - 4 - b.height) : a.bottom + 4
          box.current.style.top = `${top}px`
          box.current.style.left = `${Math.max(8, Math.min(a.right - b.width, innerWidth - b.width - 8))}px`
          box.current.querySelector('button')?.focus()
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const all = [...e.currentTarget.querySelectorAll('button')]
          const at = all.indexOf(document.activeElement as HTMLButtonElement)
          all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
        }}
      >
        {items.map(
          (item) =>
            item && (
              <button
                key={item.name}
                type="button"
                role="menuitem"
                onClick={() => {
                  box.current?.hidePopover?.()
                  item.do()
                }}
                className={`flex min-h-8 w-full items-center gap-2 rounded-control px-2 py-1 text-start text-body hover:bg-hover focus-visible:bg-hover focus-visible:outline-none ${item.danger ? 'text-danger' : ''}`}
              >
                <span
                  data-hue={item.hue}
                  className={`flex justify-center ${item.hue ? 'size-7 items-center rounded-control bg-hue-soft text-hue-solid' : `w-4 ${item.danger ? '' : 'text-muted'}`}`}
                >
                  {item.icon && <Icon name={item.icon} />}
                </span>
                <span className="flex-1">
                  {item.name}
                  {item.hint && <span className="block max-w-64 text-meta text-muted">{item.hint}</span>}
                </span>
                {item.on && <Icon name="check" className="text-accent" />}
              </button>
            ),
        )}
      </div>
    </>
  )
}

export const TAB =
  'inline-flex h-11 shrink-0 items-center gap-2 border-b-2 px-2.5 text-body whitespace-nowrap hover:text-strong focus-visible:-outline-offset-2'

export const Num = ({ n }: { n?: number | string }) =>
  n ? (
    <span className="rounded-full bg-selected px-1.5 text-hint text-default tabular-nums">
      {typeof n === 'number' ? n.toLocaleString(lang) : n}
    </span>
  ) : null

interface Tab {
  id: string
  name: string
  count?: number | string
  icon?: IconName
}

/** The one look of a row of tabs. */
const ROW = 'mb-5 flex max-w-full gap-1 overflow-x-auto border-b border-default [scrollbar-width:none]'
const face = (on: boolean) =>
  `${TAB} ${on ? 'border-(--ot-accent-text) font-semibold text-strong' : 'border-transparent text-muted hover:border-strong'}`

/** Where they do not all fit, the open one is in sight. The page does not move for it. */
function useInSight(at: string) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const [box, on] = [row.current, row.current?.querySelector<HTMLElement>('[aria-current], [aria-selected=true]')]
    if (!box || !on) return
    const [me, all] = [on.getBoundingClientRect(), box.getBoundingClientRect()]
    if (me.left < all.left || me.right > all.right) box.scrollLeft += me.left - all.left - 24
  }, [at])
  return row
}

/** Tabs that are links, each its own address. */
export function Tabs({ tabs, at }: { tabs: (Tab & { href: string })[]; at: string }) {
  const row = useInSight(at)
  return (
    <nav className="@container">
      <div ref={row} className={ROW}>
        {tabs.map((x) => (
          <Link key={x.id} href={x.href} aria-current={x.id === at ? 'page' : undefined} className={face(x.id === at)}>
            {x.icon && <Icon name={x.icon} className="hidden text-muted @[52rem]:block" />}
            {x.name}
            <Num n={x.count} />
          </Link>
        ))}
      </div>
    </nav>
  )
}

/** Tabs within a page: the open one shows under them, and the arrow keys lead from one to the next. */
export function Panes({
  name,
  tabs,
  at,
  open,
  children,
}: {
  name: string
  tabs: Tab[]
  at: string
  open: (id: string) => void
  children: ReactNode
}) {
  const row = useInSight(at)
  const id = useId()
  const go = (e: KeyboardEvent<HTMLElement>) => {
    const n = tabs.findIndex((x) => x.id === at)
    const to = { ArrowRight: n + 1, ArrowLeft: n - 1, Home: 0, End: -1 }[e.key]
    if (to === undefined || e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault()
    const next = tabs.at(to % tabs.length)!
    open(next.id)
    document.getElementById(id + next.id)?.focus({ preventScroll: true })
  }
  return (
    <>
      <div ref={row} role="tablist" aria-label={name} className={ROW} onKeyDown={go}>
        {tabs.map((x) => (
          <button
            key={x.id}
            id={id + x.id}
            type="button"
            role="tab"
            aria-selected={x.id === at}
            aria-controls={id}
            tabIndex={x.id === at ? 0 : -1}
            className={face(x.id === at)}
            onClick={() => open(x.id)}
          >
            {x.name}
            <Num n={x.count} />
          </button>
        ))}
      </div>
      <div id={id} role="tabpanel" aria-labelledby={id + at}>
        {children}
      </div>
    </>
  )
}

/** The parts of Ideas, on each of its pages. */
export function IdeasTabs({ at }: { at: string }) {
  const { project } = useHere()
  const href = (to: string) => `/${project.slug}/${to}`
  return (
    <Tabs
      at={at}
      tabs={[
        { id: 'new', name: t('To do'), href: href('inbox') },
        { id: 'findings', name: t('Findings'), href: href('findings') },
        { id: 'done', name: t('Became work'), href: href('inbox?state=done') },
        { id: 'dismissed', name: t('Dismissed'), href: href('inbox?state=dismissed') },
      ]}
    />
  )
}

/** The parts of Product, on each of its pages. */
export function ProductTabs({ at }: { at: string }) {
  const { project } = useHere()
  const href = (to: string) => `/${project.slug}/${to}`
  return (
    <Tabs
      at={at}
      tabs={[
        { id: 'features', name: t('Features'), href: href('features') },
        { id: 'decisions', name: t('Decisions'), href: href('decisions') },
        { id: 'tests', name: t('Tests'), href: href('tests') },
      ]}
    />
  )
}

/** A part of a page that opens when it is wanted. */
export function Fold({
  title,
  aside,
  open,
  id,
  children,
}: {
  title: ReactNode
  aside?: ReactNode
  open?: boolean
  id?: string
  children: ReactNode
}) {
  return (
    <details id={id} open={open} className="group scroll-mt-4 border-b border-soft last:border-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-1.5 text-body hover:bg-hover">
        <span className="min-w-0 flex-1 font-medium text-strong wrap-anywhere">{title}</span>
        {aside}
        <Icon name="chevron-right" className="shrink-0 text-muted transition-transform group-open:rotate-90" />
      </summary>
      <div className="px-4 pt-1 pb-5">{children}</div>
    </details>
  )
}

export function TextArea({
  label,
  hint,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-meta font-medium text-default">
        {label}
      </label>
      <textarea
        id={id}
        className="ui-input field-sizing-content max-h-[50dvh] min-h-20"
        aria-describedby={hint ? id + '-hint' : undefined}
        {...rest}
      />
      {hint && (
        <p id={id + '-hint'} className="text-meta text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}
