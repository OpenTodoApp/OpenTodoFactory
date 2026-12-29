// What people and agents say to each other about one entry, as one chat beside its page.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useData, type Decision, type Event, type Note } from './api'
import { useTell } from './Hand'
import { ago, t } from './i18n'
import { Label } from './List'
import { Markdown } from './md'
import { Ago, Num, useHere } from './parts'
import { place, useQueue } from './queue'
import { Link } from './router'
import { Button } from './ui/Button'
import { Face } from './ui/Face'
import { Icon } from './ui/Icon'

/** One thing said, or a line between them when something happened. */
export interface Said {
  id: string
  at: number
  kind: 'agent' | 'human' | 'line'
  by: string
  text: string
  /** The question it is, or the message that may still wait. */
  asks?: Decision
  note?: Note
  /** A report that needs something of a person, for as long as nothing was said after it. */
  needs?: boolean
}

const HAPPENED: Record<string, string> = {
  accepted: '{name} accepted it',
  started: '{name} began to build it',
  shipped: 'Released',
}
const NEEDED = /^(Needed from you|Nothing needed from you)\s*[:.,]\s*/i

/** Messages, questions with their answers and reports of agents in one order, each once. */
export function exchange(talk: Note[], decisions: Decision[], events: Event[]): Said[] {
  const all: Said[] = []
  const answers = new Map<number, string>()
  for (const d of decisions) {
    if (d.state === 'withdrawn') continue
    all.push({ id: d.ref, at: d.created, kind: 'agent', by: d.by, text: d.question, asks: d })
    if (d.state !== 'decided') continue
    // An answer goes on in the talk as a message that repeats the question.
    const again = talk.find((n) => n.text === `${d.question}\n\n**${d.answer}**`)
    if (again) answers.set(again.id, d.answer)
    else all.push({ id: d.ref + '=', at: d.decided, kind: 'human', by: d.decidedBy, text: d.answer })
  }
  for (const n of talk)
    all.push({
      id: 'n' + n.id,
      at: n.at,
      kind: n.byKind === 'human' ? 'human' : 'agent',
      by: n.by,
      text: answers.get(n.id) ?? n.text,
      note: n,
    })
  for (const e of events) {
    if (e.verb === 'progress' && e.note) {
      const word = NEEDED.exec(e.note)
      const rest = word ? e.note.slice(word[0].length) : e.note
      all.push({
        id: 'e' + e.id,
        at: e.at,
        kind: e.byKind === 'human' ? 'human' : 'agent',
        by: e.by,
        text: rest ? rest[0].toUpperCase() + rest.slice(1) : e.note,
        needs: word?.[1].toLowerCase() === 'needed from you',
      })
    } else if (HAPPENED[e.verb])
      all.push({
        id: 'e' + e.id,
        at: e.at,
        kind: 'line',
        by: e.verb === 'started' ? e.note || e.by : e.by,
        text: e.verb,
      })
  }
  return all.sort((a, b) => a.at - b.at)
}

/** “Claude (Ada)” and “Claude, thread Reminders” are Claude here; the whole name shows when one points at it. */
const short = (name: string) => name.replace(/( \(|, ).*$/, '')

const PRESSED: Record<string, string> = { go: 'Build it', look: 'Look into it first' }

/**
 * The chat of an entry. It stands beside the page and stays there; where there is no room for that, it is a bar at the
 * bottom with the last message, and opens over the page.
 */
export function Chat({
  of,
  talk,
  decisions,
  reports,
  closed,
}: {
  of: string
  talk: Note[]
  decisions: Decision[]
  /** It is a change, and agents report on it. */
  reports?: boolean
  closed?: boolean
}) {
  const { project, edit } = useHere()
  const { data: events } = useData<Event[]>(reports ? `/projects/${project.slug}/events?ref=${of}` : null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const all = exchange(talk, decisions, events ?? [])
  const said = all.filter((s) => s.kind !== 'line')
  const last = said.at(-1)
  const write = edit && !closed
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [all.length, open])
  if (!said.length && !write) return null
  return (
    <aside
      aria-label={t('Chat with the agents')}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      className="sticky bottom-3 z-raised flex min-w-0 flex-col overflow-hidden rounded-surface border border-default bg-sunken max-xl:mt-6 max-xl:shadow-3 xl:top-6 xl:bottom-auto xl:-mb-8 xl:h-[calc(100dvh-5rem)]"
    >
      <header className="hidden min-h-11 shrink-0 items-center gap-2 border-b border-default bg-raised px-4 xl:flex">
        <Icon name="message-square" className="text-accent" />
        <h2 className="text-body font-semibold text-strong">{t('Chat')}</h2>
        <Num n={said.length || undefined} />
      </header>
      {last && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 shrink-0 items-center gap-2.5 border-b border-default bg-raised px-3.5 text-start text-body hover:bg-hover xl:hidden"
        >
          {open ? (
            <>
              <Icon name="message-square" className="text-accent" />
              <span className="font-semibold text-strong">{t('Chat')}</span>
              <Num n={said.length} />
            </>
          ) : (
            <>
              <Face name={last.by} kind={last.kind} />
              <span className="min-w-0 flex-1 truncate text-muted">
                <span className="font-medium text-strong">{short(last.by)}</span>{' '}
                {last.text.replace(/[*_`>#]/g, '') || (last.note && t(PRESSED[last.note.wish] ?? ''))}
              </span>
              <span className="shrink-0 text-meta text-muted">
                <Ago at={last.at} />
              </span>
            </>
          )}
          <Icon name="chevron-down" className={`text-muted ${open ? 'ms-auto' : 'rotate-180'}`} />
        </button>
      )}
      <div
        ref={box}
        id={id}
        tabIndex={0}
        role="log"
        aria-label={t('Chat')}
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 max-xl:max-h-[60dvh] ${open ? '' : 'max-xl:hidden'}`}
      >
        {all.length ? (
          <ol className="grid grid-cols-1 gap-4">
            {all.map((s) => (
              <One key={s.id} s={s} of={of} now={!closed && s === last} />
            ))}
          </ol>
        ) : (
          <p className="text-body text-muted">
            {t('Nobody has said anything yet. What you write here goes to the agents.')}
          </p>
        )}
      </div>
      {write && <Write of={of} />}
    </aside>
  )
}

function One({ s, of, now }: { s: Said; of: string; now: boolean }) {
  const { status, project, edit } = useHere()
  const { unsay } = useTell()
  const line = useQueue().find(of)
  if (s.kind === 'line')
    return (
      <li className="flex items-center gap-3 text-center text-meta text-muted before:h-px before:flex-1 before:bg-(--ot-border-soft) after:h-px after:flex-1 after:bg-(--ot-border-soft)">
        <span>
          {t(HAPPENED[s.text], { name: short(s.by) })} <Ago at={s.at} />
        </span>
      </li>
    )
  const mine = s.kind === 'human'
  const n = s.note
  const open = s.asks && s.asks.state !== 'decided'
  let foot: ReactNode
  if (n?.waits)
    foot = (
      <>
        <Icon name="clock" size="xs" />
        {n.read ? (
          t('{name} read it {time}, and has not answered yet.', { name: short(n.readBy), time: ago(n.read) })
        ) : line ? (
          <span className="first-letter:uppercase">{place(line.place)}</span>
        ) : (
          t('Waits for an agent')
        )}
        {edit && n.by === status.me!.name && (
          <button type="button" className="text-accent hover:underline" onClick={() => unsay(n.id)}>
            {t('Take it back')}
          </button>
        )}
      </>
    )
  else if (n?.wish === 'note') foot = t('Just a note')
  return (
    <li className={mine ? 'flex flex-col items-end ps-10' : 'flex items-start gap-2.5 pe-6'}>
      {!mine && (
        <span className="mt-0.5">
          <Face name={s.by} kind="agent" />
        </span>
      )}
      <div className={`flex max-w-full min-w-0 flex-col ${mine ? 'items-end' : 'items-start'}`}>
        <p className="mb-1 text-meta text-muted">
          <span className="font-medium text-default" data-tip={s.by}>
            {mine && s.by === status.me?.name ? t('You') : short(s.by)}
          </span>{' '}
          <Ago at={s.at} />
        </p>
        <div
          className={`max-w-full min-w-0 rounded-surface px-3.5 py-2.5 text-body wrap-anywhere ${mine ? 'rounded-se-none bg-accent-soft text-on-accent-soft' : 'rounded-ss-none border border-default bg-surface text-default'}`}
        >
          {((s.needs && now) || open) && (
            <p className="mb-1.5">
              <Label hue="orange">{open ? t('Waits for your answer') : t('Needed from you')}</Label>
            </p>
          )}
          {n && PRESSED[n.wish] && <p className="font-medium">{t(PRESSED[n.wish])}</p>}
          {s.asks ? (
            <Link
              href={`/${project.slug}/decisions/${s.asks.ref}`}
              className="font-medium text-strong hover:text-accent hover:underline"
            >
              {s.text}
            </Link>
          ) : (
            s.text && <Markdown small>{s.text}</Markdown>
          )}
        </div>
        {foot && <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">{foot}</p>}
      </div>
    </li>
  )
}

/** A field of one line, that grows with what is written and only then says what becomes of it. */
function Write({ of }: { of: string }) {
  const { status } = useHere()
  const { tell } = useTell()
  const [text, setText] = useState('')
  const [note, setNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    if (await tell([of], text, note ? 'note' : '')) {
      setText('')
      setNote(false)
    }
    setBusy(false)
  }
  return (
    <form
      className="shrink-0 bg-raised p-2.5 xl:border-t xl:border-default"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <div className="flex items-end gap-1 rounded-surface border border-input bg-surface p-1 focus-within:border-(--ot-accent)">
        <textarea
          rows={1}
          value={text}
          aria-label={t('Write to the agents')}
          placeholder={t('Write to the agents')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
            e.preventDefault()
            void send()
          }}
          className="field-sizing-content max-h-[30dvh] min-w-0 flex-1 resize-none bg-transparent px-2.5 py-1.5 text-body text-strong outline-none placeholder:text-muted"
        />
        <Button
          type="submit"
          variant={text.trim() ? 'primary' : 'ghost'}
          className="ui-btn--icon"
          aria-label={t('Send')}
          data-tip={t('Send')}
          disabled={!text.trim() || busy}
        >
          <Icon name="arrow-up" />
        </Button>
      </div>
      {!!text.trim() && (
        <div className="px-1 pt-2 text-meta text-muted">
          <label className="flex min-h-7 cursor-pointer items-center gap-2 text-default">
            <input
              type="checkbox"
              className="size-4 accent-(--ot-accent)"
              checked={note}
              onChange={(e) => setNote(e.target.checked)}
            />
            {t('Just a note, no agent needed')}
          </label>
          {!note && (
            <p>
              {status.ai
                ? t('The AI of the server answers here. If you tell it to go ahead, that is your yes.')
                : t('It goes in line for an agent, which answers here. If you tell it to go ahead, that is your yes.')}
            </p>
          )}
        </div>
      )}
    </form>
  )
}

/** A page with its chat beside it, or under it where there is no room. */
export function Beside({ chat, children }: { chat: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-start gap-x-7 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0">{children}</div>
      {chat}
    </div>
  )
}
