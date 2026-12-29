// The two places of the frame beside the page: the bar under it, with how things stand and what to do, and the side, with
// the chat. The page that is open fills them.
import { createContext, use, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTurns, type Turn } from './Decide'
import { many, t } from './i18n'
import { Menu, TextArea, useHere, type MenuItem } from './parts'
import { leave, useRound } from './Round'
import { go, Link } from './router'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'
import { Kbd } from './ui/Kbd'

const Places = createContext<Record<'bar' | 'side', HTMLElement | null> | undefined>(undefined)

/** The page, which alone scrolls, with its two places. */
export function Frame({ children }: { children: ReactNode }) {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [side, setSide] = useState<HTMLElement | null>(null)
  return (
    <Places value={{ bar, side }}>
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col lg:overflow-hidden lg:rounded-[1.25rem] lg:border lg:border-soft lg:bg-(--ot-sheet)">
          <div data-scroll className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
            {children}
          </div>
          <div ref={setBar} className="shrink-0" />
        </div>
        <div ref={setSide} className="flex min-h-0 shrink-0" />
      </div>
    </Places>
  )
}

/** Puts something into a place of the frame. */
export function In({ place, children }: { place: 'bar' | 'side'; children: ReactNode }) {
  const places = use(Places)
  if (!places) return children
  return places[place] && createPortal(children, places[place])
}

/** A field that takes the place of the buttons, to say something in one's own words. */
export interface Field {
  label: string
  /** It may stay empty. */
  optional?: boolean
  send: (text: string) => Promise<unknown>
  close: () => void
}

function Words({ of: f }: { of: Field }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || (!f.optional && !text.trim())) return
    setBusy(true)
    if ((await f.send(text)) !== undefined) f.close()
    setBusy(false)
  }
  return (
    <form onSubmit={send} onKeyDown={(e) => e.key === 'Escape' && f.close()} className="grid gap-3 py-3">
      <TextArea label={f.label} autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex justify-end gap-2">
        <Button size="lg" onClick={f.close}>
          {t('Cancel')}
        </Button>
        <Button size="lg" type="submit" variant="primary" disabled={busy || (!f.optional && !text.trim())}>
          {t('Send')}
        </Button>
      </div>
    </form>
  )
}

/** Once what waited for the person here has their answer: the next that waits for them, or none. On what is over, also when
 * they come back to it later. */
function useNext(here?: string, turns?: Turn[], over?: boolean) {
  const [waited, setWaited] = useState<string>()
  const waits = !!here && !!turns?.some((d) => d.key.replace(/\?$/, '') === here)
  if (waits && waited !== here) setWaited(here)
  if (!turns || !here || !(over || (!waits && waited === here))) return undefined
  const others = turns.filter((d) => d.key.replace(/\?$/, '') !== here)
  return { turn: others[0], left: others.length }
}

/** While it waits and others do too: the one after it, in the order they wait in, the first again after the last. */
function after(here?: string, turns: Turn[] = []) {
  const at = turns.findIndex((d) => d.key.replace(/\?$/, '') === here)
  return at >= 0 && turns.length > 1 ? turns[(at + 1) % turns.length] : undefined
}

/** The way on, also with the key N. */
export function Next({
  name,
  href,
  brief,
}: {
  name?: string
  href: string
  /** Its name is only a tip. */
  brief?: boolean
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as Element).closest?.('input, textarea, select, dialog, [popover], [contenteditable]')) return
      e.preventDefault()
      go(href)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [href])
  return (
    <Link
      href={href}
      aria-keyshortcuts="n"
      data-tip={brief ? name : undefined}
      className="ui-btn ui-btn--primary ui-btn--lg min-w-0"
    >
      <span className="max-w-72 truncate">
        {!name ? t('To Home') : brief ? t('Next') : t('Next: {title}', { title: name })}
      </span>
      <Icon name={name ? 'arrow-right' : 'house'} />
      <span className="pointer-coarse:hidden">
        <Kbd>N</Kbd>
      </span>
    </Link>
  )
}

/** The one bar: at the left how it stands, at the right what to do, the advised last. */
export function Bar({
  state,
  here,
  over,
  undo,
  menu = [],
  chat,
  field,
  children,
}: {
  state?: ReactNode
  /** The entry this is the page of: once it is answered, the bar leads to the next that waits. */
  here?: string
  /** It is finished, so the bar always leads on: to the next that waits, or to Home. */
  over?: boolean
  /** What takes the answer back; it stays beside the way to the next. */
  undo?: ReactNode
  /** What is done seldom. */
  menu?: (MenuItem | null | false)[]
  /** Where the chat has no room beside the page, a button opens it. */
  chat?: { count: number; can: boolean; open: () => void; /** It is there to write in. */ pen?: boolean }
  field?: Field
  children?: ReactNode
}) {
  const { project } = useHere()
  const turns = useTurns()
  const next = useNext(here, turns, over)
  const round = useRound(here, turns)
  const goesOn = !!next && !!round && !round.answered
  useEffect(() => {
    if (goesOn) round.on()
  })
  const later = round ? undefined : after(here, turns)
  const more: (MenuItem | null | false)[] = [
    !!later && { name: t('Later, show me the next'), icon: 'arrow-right', do: () => go(later.href) },
    ...menu,
  ]
  const acts = next ? (
    <>
      {round ? null : undo}
      <Next name={next.turn?.question} href={next.turn?.href ?? `/${project.slug}`} />
    </>
  ) : (
    children
  )
  return (
    <In place="bar">
      <section
        data-bar
        aria-label={t('What to do now')}
        className="column-bar relative mb-4 rounded-surface border border-default bg-pop px-5 pe-3 shadow-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-[calc(100%+1px)] before:h-6 before:bg-linear-to-t before:from-(--ot-sheet) before:to-transparent max-sm:mb-[max(--spacing(2),env(safe-area-inset-bottom))] max-sm:px-3"
      >
        {round && (
          <div aria-hidden="true" className="-mx-6 flex gap-1 max-sm:-mx-4">
            {Array.from({ length: round.all }, (_, n) => (
              <span key={n} className={`h-1 flex-1 ${n < round.done ? 'bg-accent' : 'bg-stat-track'}`} />
            ))}
          </div>
        )}
        {field ? (
          <Words key={field.label} of={field} />
        ) : (
          <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            {round && (
              <div className="flex shrink-0 items-center gap-x-1 max-sm:basis-full">
                <Link
                  href={`/${project.slug}`}
                  onClick={leave}
                  className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--md -ms-2"
                  aria-label={t('Leave, what you answered stays')}
                  data-tip={t('Leave, what you answered stays')}
                >
                  <Icon name="x" />
                </Link>
                <span className="text-body font-medium whitespace-nowrap text-strong tabular-nums">
                  {round.done < round.all
                    ? t('{n} of {all}', { n: round.done + 1, all: round.all })
                    : t('All answered')}
                </span>
                {round.back && (
                  <Button size="lg" variant="ghost" onClick={() => void round.back!()}>
                    <Icon name="rotate-cw" className="-scale-x-100" />
                    {t('Take the last answer back')}
                  </Button>
                )}
              </div>
            )}
            {/* The way on has a long name: its row goes under this one before the words here are squeezed. */}
            <div
              role="status"
              className={`flex flex-1 flex-wrap items-center gap-x-2.5 text-body text-muted ${round ? 'max-sm:hidden' : ''} ${next ? 'min-w-56' : 'min-w-0 sm:min-w-44 sm:flex-nowrap'}`}
            >
              {state}
              {next && (
                <span className="shrink-0">
                  {next.left
                    ? many('one more waits for you|{n} more wait for you', next.left)
                    : t('nothing else waits for you')}
                </span>
              )}
            </div>
            <div className="flex items-center">
              {more.some(Boolean) && (
                <Menu label={t('More')} items={more} className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--lg">
                  <Icon name="ellipsis" />
                </Menu>
              )}
              {chat?.can && (
                <Button
                  size="lg"
                  variant="ghost"
                  className="px-2.5 xl:hidden"
                  aria-label={
                    chat.pen ? undefined : chat.count ? t('Chat, {n} messages', { n: chat.count }) : t('Chat')
                  }
                  onClick={chat.open}
                >
                  <Icon name={chat.pen ? 'pencil' : 'message-square'} />
                  {chat.pen && t('Write')}
                  {!chat.pen && chat.count > 0 && <span className="tabular-nums">{chat.count}</span>}
                </Button>
              )}
            </div>
            {acts && (
              <div className="ms-auto flex min-w-0 max-w-full items-center gap-2 max-sm:basis-full max-sm:flex-wrap max-sm:*:flex-auto max-sm:*:px-2.5 max-sm:*:whitespace-nowrap">
                {acts}
              </div>
            )}
          </div>
        )}
      </section>
    </In>
  )
}

/** How it stands, with its sign. */
export const Stands = ({ icon, hue, children }: { icon: IconName; hue: Hue; children: ReactNode }) => (
  <span className="flex min-w-0 items-center gap-x-2.5">
    <span data-hue={hue} className="flex text-hue-solid">
      <Icon name={icon} />
    </span>
    <span className="min-w-0 font-medium text-strong wrap-anywhere">{children}</span>
  </span>
)
