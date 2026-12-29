// What people and agents say to each other about one entry, as one chat beside its page.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { In } from './Bar'
import { useData, type Decision, type Event, type Note } from './api'
import { Answers, Questions, useAsked } from './Asks'
import { useTell, WhenRead } from './Hand'
import { ago, t } from './i18n'
import { Enlarge } from './Large'
import { Label } from './List'
import { Drawn, Points, round, unlisted } from './Marks'
import { Markdown } from './md'
import { Ago, Num, useHere } from './parts'
import { place, short, useQueue } from './queue'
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
  holds: '{name} built it, and it waits',
  'goes on': 'What it waited for is there',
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
    else {
      const rule = d.ruled && !d.undone
      const by = rule ? t('A rule of {name}', { name: d.decidedBy }) : d.decidedBy
      all.push({ id: d.ref + '=', at: d.decided, kind: rule ? 'agent' : 'human', by, text: d.answer })
    }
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
  // The newest comes first; what happened in the same second keeps its order.
  for (const e of events.toReversed()) {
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

const PRESSED: Record<string, string> = { go: 'Build it', look: 'Look into it first' }

/** The chat of an entry: what was said, and whether it is open where there is no room for it beside the page. */
export function useChat({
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
  const [opened, setOpened] = useState(false)
  const all = exchange(talk, decisions, events ?? [])
  const asked = useAsked(of)
  const count = all.filter((s) => s.kind !== 'line').length
  const write = edit && !closed
  const open = () => {
    setOpened(true)
    // After it is drawn.
    setTimeout(() => (document.getElementById('write') ?? document.getElementById('chat'))?.focus())
  }
  return { of, all, asked, count, write, closed, can: count > 0 || write, opened, open, close: () => setOpened(false) }
}

/** The column beside the page, as high as the window; where there is no room for that, it opens over the page. */
export function Side({
  opened,
  close,
  head,
  n,
  asked,
  none,
  children,
  foot,
}: {
  opened: boolean
  close: () => void
  /** What stands above it; without, only where it can be closed. */
  head?: ReactNode
  /** How many things were said: at a new one it goes to the end. */
  n: number
  /** What was asked of Factory itself, which stands after all that. */
  asked: ReturnType<typeof useAsked>
  /** What it says as long as nothing was. */
  none: string
  children: ReactNode
  foot?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const toEnd = () => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }
  useEffect(toEnd, [n, asked.all, opened])
  return (
    <In place="side">
      <aside
        aria-label={t('Chat with the agents')}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        className={`w-full min-w-0 flex-col border-default bg-sunken max-xl:absolute max-xl:inset-y-0 max-xl:end-0 max-xl:z-raised max-xl:shadow-3 sm:w-96 sm:border-s xl:flex ${opened ? 'flex' : 'hidden'}`}
      >
        <header
          className={`flex min-h-12 shrink-0 items-center gap-2 border-b border-soft ps-5 pe-2 ${head ? '' : 'xl:hidden'}`}
        >
          {head ?? (
            <>
              <h2 className="text-body font-semibold text-strong">{t('Chat')}</h2>
              <Num n={n || undefined} />
            </>
          )}
          <Button variant="ghost" className="ui-btn--icon ms-auto xl:hidden" aria-label={t('Close')} onClick={close}>
            <Icon name="x" />
          </Button>
        </header>
        <div
          ref={box}
          id="chat"
          onLoadCapture={toEnd} // a picture takes its room only now
          tabIndex={0}
          role="log"
          aria-label={t('Chat')}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-5"
        >
          {n || asked.all.length ? (
            <ol className="mt-auto grid grid-cols-1 gap-4">{children}</ol>
          ) : (
            <p className="mt-auto text-body text-muted">{none}</p>
          )}
        </div>
        {foot}
      </aside>
    </In>
  )
}

/** What was pointed at on a picture, or the new picture and the answers; large, one goes from the old to the new. */
function Pointed({ n, talk }: { n: Note; talk: Note[] }) {
  const { project } = useHere()
  const r = round(n, talk)
  const own = n.marks!
  const text = unlisted(n)
  const old = r?.asked.marks
  const fresh = r?.answer?.marks
  const all = [
    ...(old?.image ? [{ id: old.image, name: t('With the points'), marks: old }] : []),
    ...(fresh?.image ? [{ id: fresh.image, name: t('New version') }] : []),
  ]
  const at = all.findIndex((x) => x.id === own.image)
  return (
    <div className="grid gap-2.5">
      {text && <Markdown small>{text}</Markdown>}
      {at >= 0 && (
        <Enlarge
          all={all}
          at={at}
          said={{ points: old!.points!.map((p) => p.text), answers: fresh?.answers }}
          className="relative block w-fit max-w-full overflow-hidden rounded-card border border-default"
        >
          <img
            src={`/api/v1/projects/${project.slug}/images/${own.image}`}
            alt={all[at].name}
            className="block max-h-64 max-w-full"
          />
          {own.points && <Drawn points={own.points} strokes={own.strokes} />}
        </Enlarge>
      )}
      <Points said={own.points?.map((p) => p.text)} answers={own.points ? undefined : own.answers} />
    </div>
  )
}

/** The chat of an entry, beside its page. */
export function Chat({
  chat: { of, all, asked, count, write, closed, can, opened, close },
}: {
  chat: ReturnType<typeof useChat>
}) {
  const last = all.findLast((s) => s.kind !== 'line')
  const waits = all.findLast((s) => s.note?.waits && !s.note.read)
  const talk = all.flatMap((s) => s.note ?? [])
  if (!can) return null
  return (
    <Side
      opened={opened}
      close={close}
      n={count}
      asked={asked}
      none={t('Nobody has said anything yet. What you write here goes to the agents.')}
      foot={write && <Write of={of} asked={asked} />}
    >
      {all.map((s) => (
        <One key={s.id} s={s} of={of} now={!closed && s === last} when={s === waits} talk={talk} />
      ))}
      <Answers asked={asked} asks={all.flatMap((s) => (s.asks && s.asks.state !== 'decided' ? [s.asks.ref] : []))} />
    </Side>
  )
}

/** Who said something, and when. */
export const Teller = ({ name, at, mine }: { name: string; at: number; mine?: boolean }) => (
  <p className="mb-1 text-meta text-muted">
    <span className="font-medium text-default" data-tip={name}>
      {mine ? t('You') : short(name)}
    </span>{' '}
    <Ago at={at} />
  </p>
)

/** What was said, at the right in green when a person did. */
export const Bubble = ({ mine, children }: { mine: boolean; children: ReactNode }) => (
  <div
    className={`max-w-full min-w-0 rounded-surface px-3.5 py-2.5 text-body wrap-anywhere ${mine ? 'rounded-se-none bg-accent-soft text-on-accent-soft' : 'rounded-ss-none border border-default bg-surface text-default'}`}
  >
    {children}
  </div>
)

function One({ s, of, now, when, talk }: { s: Said; of: string; now: boolean; when: boolean; talk: Note[] }) {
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
        {when && <WhenRead />}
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
        <Teller name={s.by} at={s.at} mine={mine && s.by === status.me?.name} />
        <Bubble mine={mine}>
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
          ) : n?.marks ? (
            <Pointed n={n} talk={talk} />
          ) : (
            s.text && <Markdown small>{s.text}</Markdown>
          )}
        </Bubble>
        {foot && <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-meta text-muted">{foot}</p>}
      </div>
    </li>
  )
}

/** A field of one line that grows with what is written, with the button that sends it. */
export function Line({
  label,
  text,
  set,
  send,
  can,
  above,
  start,
}: {
  label: string
  text: string
  set: (text: string) => void
  send: () => Promise<void>
  can: boolean
  /** What goes along with the words, and what stands before them. */
  above?: ReactNode
  start?: ReactNode
}) {
  return (
    <div className="rounded-surface border border-input bg-surface p-1 focus-within:border-(--ot-accent)">
      {above}
      <div className="flex items-end gap-1">
        {start}
        <textarea
          id="write"
          rows={1}
          value={text}
          aria-label={label}
          placeholder={label}
          onChange={(e) => set(e.target.value)}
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
          disabled={!can}
        >
          <Icon name="arrow-up" />
        </Button>
      </div>
    </div>
  )
}

/** The field of an entry, which says what becomes of the words once there are some. */
function Write({ of, asked }: { of: string; asked: ReturnType<typeof useAsked> }) {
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
      className="flex min-h-16 shrink-0 flex-col justify-center border-t border-default bg-raised p-2.5 pb-[max(--spacing(2.5),env(safe-area-inset-bottom))]"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      {!text.trim() && <Questions asked={asked} />}
      <Line label={t('Write to the agents')} text={text} set={setText} send={send} can={!!text.trim() && !busy} />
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
