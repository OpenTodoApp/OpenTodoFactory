// The two places of the frame beside the page: the bar under it, with how things stand and what to do, and the side, with
// the chat. The page that is open fills them.
import { createContext, use, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from './i18n'
import { Menu, TextArea, type MenuItem } from './parts'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

const Places = createContext<Record<'bar' | 'side', HTMLElement | null> | undefined>(undefined)

/** The page, which alone scrolls, with its two places. */
export function Frame({ children }: { children: ReactNode }) {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [side, setSide] = useState<HTMLElement | null>(null)
  return (
    <Places value={{ bar, side }}>
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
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

/** The one bar: at the left how it stands, at the right what to do, the advised last. */
export function Bar({
  state,
  menu = [],
  chat,
  field,
  children,
}: {
  state: ReactNode
  /** What is done seldom. */
  menu?: (MenuItem | null | false)[]
  /** Where the chat has no room beside the page, a button opens it. */
  chat?: { count: number; can: boolean; open: () => void }
  field?: Field
  children?: ReactNode
}) {
  return (
    <In place="bar">
      <section
        aria-label={t('What to do now')}
        className="border-t border-default bg-raised px-6 pb-[env(safe-area-inset-bottom)] max-sm:px-3"
      >
        {field ? (
          <Words key={field.label} of={field} />
        ) : (
          <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            <div role="status" className="flex min-w-0 flex-1 items-center gap-2.5 text-body text-muted">
              {state}
            </div>
            <div className="flex items-center">
              {menu.some(Boolean) && (
                <Menu label={t('More')} items={menu} className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--lg">
                  <Icon name="ellipsis" />
                </Menu>
              )}
              {chat?.can && (
                <Button
                  size="lg"
                  variant="ghost"
                  className="px-2.5 xl:hidden"
                  aria-label={chat.count ? t('Chat, {n} messages', { n: chat.count }) : t('Chat')}
                  onClick={chat.open}
                >
                  <Icon name="message-square" />
                  {chat.count > 0 && <span className="tabular-nums">{chat.count}</span>}
                </Button>
              )}
            </div>
            {children && (
              <div className="flex items-center gap-2 max-sm:basis-full max-sm:*:flex-auto max-sm:*:px-2">
                {children}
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
  <>
    <span data-hue={hue} className="flex text-hue-solid">
      <Icon name={icon} />
    </span>
    <span className="min-w-0 font-medium text-strong wrap-anywhere">{children}</span>
  </>
)
