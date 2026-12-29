// The pieces every page is made of: how a stage, a priority, a test and a change look, and the frames around them.
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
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
import { inline } from './md'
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
      className="fixed inset-auto bottom-4 left-1/2 z-tooltip m-0 flex w-max max-w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-2 rounded-popover border border-strong bg-pop px-3 py-2 text-body whitespace-pre-line text-default shadow-3"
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
  proposed: { name: 'Proposed', hue: 'violet', icon: 'sparkles' },
  backlog: { name: 'Backlog', hue: 'slate', icon: 'circle' },
  next: { name: 'Next up', hue: 'blue', icon: 'arrow-right' },
  building: { name: 'Building', hue: 'orange', icon: 'zap' },
  review: { name: 'In review', hue: 'cyan', icon: 'eye' },
  release: { name: 'Ready for release', hue: 'teal', icon: 'rocket' },
  shipped: { name: 'Shipped', hue: 'green', icon: 'check' },
  dropped: { name: 'Dropped', hue: 'slate', icon: 'x' },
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
  modify: { name: 'Changes', hue: 'blue' },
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
    <span data-hue={p.hue} data-tip={t(p.name)} className="inline-flex h-3.5 shrink-0 items-end gap-0.5">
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

export const Ago = ({ at }: { at: number }) => (
  <time dateTime={new Date(at * 1000).toISOString()} data-tip={when(at)} className="whitespace-nowrap">
    {ago(at)}
  </time>
)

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

/** The frame of a page: what it is, in large; what can be done; and its content in one column, however wide the window. */
export function Page({
  title,
  lead,
  crumbs,
  actions,
  narrow,
  head,
  children,
}: {
  title: ReactNode
  lead?: ReactNode
  crumbs?: { name: string; href: string }[]
  actions?: ReactNode
  narrow?: boolean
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
    <div data-scroll className="glow min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div
        className={`mx-auto px-4 pt-6 pb-16 sm:px-8 lg:pt-9 ${narrow ? 'max-w-[72rem] min-[1700px]:max-w-[82rem]' : 'max-w-[88rem] min-[1700px]:max-w-[108rem]'}`}
      >
        {crumbs && (
          <nav className="mb-5 flex flex-wrap items-center gap-2 text-body text-muted" aria-label={t('Where it is')}>
            {crumbs.map((c, n) => (
              <Link key={c.href} href={c.href} className="inline-flex items-center gap-2 hover:text-default">
                <Icon name={n ? 'chevron-right' : 'arrow-left'} size={n ? 'xs' : 'sm'} />
                {c.name}
              </Link>
            ))}
          </nav>
        )}
        {head ?? (
          <header className="mb-7 flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="min-w-0 flex-1 basis-80">
              <h1 className="text-display text-balance text-strong wrap-anywhere">{title}</h1>
              {lead && <p className="mt-1.5 max-w-3xl text-prose text-muted wrap-anywhere">{lead}</p>}
            </div>
            {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
          </header>
        )}
        {children}
      </div>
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
      <div className="mb-3 flex min-h-8 items-center gap-2.5">
        <h2 className="text-title text-strong">{title}</h2>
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
      <span className="stage-lit mb-2 grid size-16 place-items-center rounded-card text-accent">
        <Icon name={icon} size="lg" />
      </span>
      <h2 className="text-title text-strong">{title}</h2>
      {children && <div className="flex flex-col items-center gap-4 text-prose text-muted">{children}</div>}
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
  children,
}: {
  title: string
  onClose: () => void
  footer?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  const ref = useModal()
  const id = useId()
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={`ui-dialog ${wide ? 'sm:w-[min(calc(100vw-3rem),68rem)]' : ''}`}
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
                <span className="flex w-4 justify-center text-muted">{item.icon && <Icon name={item.icon} />}</span>
                <span className="flex-1">{item.name}</span>
                {item.on && <Icon name="check" className="text-accent" />}
              </button>
            ),
        )}
      </div>
    </>
  )
}

/** Tabs that are links, each its own address. */
export function Tabs({ tabs, at }: { tabs: { id: string; name: string; href: string; count?: number }[]; at: string }) {
  return (
    <nav className="mb-7 flex w-fit max-w-full gap-1 overflow-x-auto rounded-[0.875rem] bg-canvas p-1 inset-ring inset-ring-(--ot-border)">
      {tabs.map((x) => (
        <Link
          key={x.id}
          href={x.href}
          aria-current={x.id === at ? 'page' : undefined}
          className={`flex min-h-9 items-center gap-2 rounded-control px-3.5 text-body font-medium whitespace-nowrap ${x.id === at ? 'bg-raised text-strong inset-ring inset-ring-(--ot-border)' : 'text-muted hover:text-default'}`}
        >
          {x.name}
          {!!x.count && <span className="text-meta text-muted tabular-nums">{x.count.toLocaleString(lang)}</span>}
        </Link>
      ))}
    </nav>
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
        { id: 'docs', name: t('Documentation'), href: href('docs') },
        { id: 'tests', name: t('Tests'), href: href('tests') },
      ]}
    />
  )
}

/** The parts of Team, on each of its pages. */
export function TeamTabs({ at, left }: { at: string; left?: number }) {
  const { project } = useHere()
  const href = (to: string) => `/${project.slug}/${to}`
  return (
    <Tabs
      at={at}
      tabs={[
        { id: 'now', name: t('Now'), href: href('team') },
        { id: '', name: t('Plan'), href: href('pipeline') },
        { id: 'left', name: t('Unfinished'), href: href('pipeline?stage=left'), count: left },
        { id: 'shipped', name: t('Shipped'), href: href('pipeline?stage=shipped') },
        { id: 'dropped', name: t('Dropped'), href: href('pipeline?stage=dropped') },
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
      <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-5 py-2 text-body hover:bg-hover">
        <span className="min-w-0 flex-1 font-medium text-strong wrap-anywhere">{title}</span>
        {aside}
        <Icon name="chevron-right" className="shrink-0 text-muted transition-transform group-open:rotate-90" />
      </summary>
      <div className="px-5 pt-1 pb-6">{children}</div>
    </details>
  )
}

/** A change in one row of a list: its name, and only what sets it apart. */
export function ChangeRow({
  change: c,
  stage = true,
  lead,
  children,
}: {
  change: Change
  stage?: boolean
  lead?: ReactNode
  children?: ReactNode
}) {
  const { project } = useHere()
  return (
    <div className="group flex min-h-16 items-center gap-4 border-b border-soft px-5 py-3 last:border-0 hover:bg-hover">
      {lead}
      <div className="min-w-0 flex-1">
        <Link
          href={`/${project.slug}/changes/${c.ref}`}
          className="block text-body font-medium text-strong wrap-anywhere"
        >
          {c.title}
        </Link>
        {c.work ? (
          <WorkLine change={c} />
        ) : (
          <p className="line-clamp-1 text-body text-muted">{inline(c.summary || c.gist)}</p>
        )}
      </div>
      {c.priority !== 'none' && <PriorityMark value={c.priority} />}
      <span className="hidden shrink-0 items-center gap-2.5 md:flex">
        {c.waits.length > 0 && (
          <span
            className="inline-flex items-center gap-1 text-hint text-warning"
            data-tip={t('Waits for {refs}', { refs: c.waits.join(', ') })}
          >
            <Icon name="clock" size="xs" />
            {c.waits.length}
          </span>
        )}
        {c.links.slice(-1).map((l) => (
          <LinkMark key={l.url} link={l} />
        ))}
      </span>
      {c.trial && c.stage === 'shipped' && <span className="text-meta text-warning">{t('To be tried')}</span>}
      {stage &&
        (c.left ? <span className="text-meta text-muted">{t('Unfinished')}</span> : <StageMark stage={c.stage} />)}
      <span className="max-sm:hidden">
        <Ref>{c.ref}</Ref>
      </span>
      {children}
    </div>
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
