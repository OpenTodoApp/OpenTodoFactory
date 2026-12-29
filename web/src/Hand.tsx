// The way from a person's word to an agent: handing something over, where it is in the line, and the talk under it.
import { useState, type ReactNode } from 'react'
import { ask, type Input, type Note, type Queued } from './api'
import { ago, t } from './i18n'
import { InputRow, Verdict } from './List'
import { Markdown } from './md'
import { Ago, copy, Num, run, TextArea, useHere, useMinute, Who } from './parts'
import { place, theLine, useQueue } from './queue'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

type Wish = '' | 'go' | 'look' | 'note'

function useTell() {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  return {
    tell: (refs: string[], text: string, wish: Wish, said?: string) =>
      run(async () => {
        await ask('POST', base + '/talk', { refs, text, wish })
        return true
      }, said),
    unsay: (id: number) => run(() => ask('DELETE', `${base}/talk/${id}`), t('Taken back.')),
    move: (body: object) => run(() => ask('POST', base + '/move', body)),
  }
}

/** The two ways to hand something over, with a word to go with it. */
export function HandOver({
  refs,
  brief,
  more,
  done,
}: {
  refs: string[]
  /** The field for a word only when it is asked for: there is one to write in on the same page. */
  brief?: boolean
  more?: ReactNode
  done?: () => void
}) {
  const { tell } = useTell()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(!brief)
  const [busy, setBusy] = useState(false)
  const hand = async (wish: Wish) => {
    setBusy(true)
    if (await tell(refs, text, wish, t('It is in line for an agent.'))) {
      setText('')
      done?.()
    }
    setBusy(false)
  }
  return (
    <div className="grid gap-3">
      {open && (
        <TextArea
          label={t('Anything the agent should know? (optional)')}
          rows={2}
          autoFocus={brief}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={busy}
          data-tip={t('This is your yes: an agent makes it, and you are asked to check it.')}
          onClick={() => hand('go')}
        >
          <Icon name="play" />
          {t('Build it')}
        </Button>
        <Button
          disabled={busy}
          data-tip={t('An agent finds out what is behind it and comes back with ways to go. Nothing is built.')}
          onClick={() => hand('look')}
        >
          <Icon name="search" />
          {t('Look into it first')}
        </Button>
        {!open && (
          <Button variant="ghost" onClick={() => setOpen(true)}>
            {t('With a note')}
          </Button>
        )}
        {more}
      </div>
    </div>
  )
}

/** When an agent last asked for work, and what to do when none has for long. */
export function LastCheck({ wait }: { wait?: boolean }) {
  const { project } = useHere()
  const { queue } = useQueue()
  useMinute()
  if (!queue) return null
  const line = theLine(project.slug)
  const long = Date.now() / 1000 - queue.checked > 3 * 3600
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {queue.checked
        ? t('{name} last looked for work {time}.', { name: queue.checkedBy, time: ago(queue.checked) })
        : t('No agent has looked for work here yet.')}
      {wait && long && (
        <button
          type="button"
          data-tip={line}
          className="inline-flex items-center gap-1.5 text-accent hover:underline"
          onClick={() => void copy(line, t('Copied. Paste it to Claude.'))}
        >
          <Icon name="copy" size="xs" />
          {t('Copy what to tell Claude')}
        </button>
      )}
    </span>
  )
}

/** That it waits for an agent: where in the line, since when and by whose word, and how to take it back. */
export function InLine({
  item: q,
  talk,
  asks,
  children,
}: {
  item: Queued & { place: number }
  talk: Note[]
  /** There is something for the person besides. */
  asks?: boolean
  children?: ReactNode
}) {
  const { project, status, edit } = useHere()
  const { tell, unsay, move } = useTell()
  const waits = talk.filter((n) => n.waits)
  const last = waits.findLast((n) => n.wish === 'go' || n.wish === 'look') ?? waits.at(-1)
  const mine = last && last.by === status.me!.name
  const said = last
    ? last.wish === 'go'
      ? t('{name} said “Build it” {time}.', { name: last.by, time: ago(last.at) })
      : last.wish === 'look'
        ? t('{name} asked to look into it first {time}.', { name: last.by, time: ago(last.at) })
        : t('{name} wrote {time}.', { name: last.by, time: ago(last.at) })
    : {
        build: t('It is accepted, and is built in its turn.'),
        merge: t('It is built, and an agent merges it once its checks pass.'),
        finish: t('It was begun, and an agent finishes it in its turn.'),
        write: t('An agent has to write the steps of what you may try.'),
        shape: t('It is new, and an agent looks into it before you decide.'),
        answer: '',
      }[q.why]
  return (
    <Verdict
      hue="blue"
      title={t('Queued for an agent, {place}', { place: place(q.place) })}
      said={
        <>
          <p className="text-default">
            {said}{' '}
            {q.waits.length > 0
              ? t('It waits for {refs} to be out.', { refs: q.waits.join(', ') })
              : last?.read
                ? t('{name} read it {time}, and has not answered yet.', { name: last.readBy, time: ago(last.read) })
                : t('Nobody is on it yet.')}{' '}
            {!asks && t('Nothing for you to do.')}
          </p>
          <p className="mt-1 text-meta">
            <LastCheck wait />
          </p>
        </>
      }
      foot={
        edit && (mine || q.why === 'build') ? (
          <div className="flex flex-wrap items-center gap-2">
            {mine ? (
              <Button size="sm" onClick={() => unsay(last.id)}>
                {t('Take it back')}
              </Button>
            ) : (
              <>
                {q.place > 1 && !q.waits.length && (
                  <Button size="sm" onClick={() => tell([q.ref], '', 'go')}>
                    <Icon name="arrow-up" />
                    {t('Do it sooner')}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => move({ refs: [q.ref], stage: 'backlog' })}>
                  {t('Not now')}
                </Button>
              </>
            )}
            <Link href={`/${project.slug}`} className="ms-auto text-meta text-accent hover:underline">
              {t('See the whole line')}
            </Link>
          </div>
        ) : undefined
      }
    >
      {children}
    </Verdict>
  )
}

const PRESSED: Record<string, string> = { go: 'Build it', look: 'Look into it first' }

/** The talk under an entry: a person writes, an agent answers when it next looks. */
export function Conversation({ of, talk, closed }: { of: string; talk: Note[]; closed?: boolean }) {
  const { edit, status } = useHere()
  const { tell, unsay } = useTell()
  const { find } = useQueue()
  const [text, setText] = useState('')
  const [note, setNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const line = find(of)
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    if (await tell([of], text, note ? 'note' : '')) setText('')
    setBusy(false)
  }
  if (!talk.length && (closed || !edit)) return null
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <Icon name="message-square" className="text-muted" />
        <h2 className="font-semibold text-strong">{t('Talk with the agents')}</h2>
        <Num n={talk.length || undefined} />
      </header>
      {talk.length > 0 && (
        <ol>
          {talk.map((n) => (
            <li key={n.id} className="border-t border-soft px-4 py-3 first:border-0">
              <p className="flex flex-wrap items-center gap-x-2 text-meta text-muted">
                <span className="text-body font-medium text-strong">
                  <Who name={n.by} kind={n.byKind} />
                </span>
                <Ago at={n.at} />
                {n.wish === 'note' && <span>{t('Just a note')}</span>}
              </p>
              <div className="mt-1.5 ps-7">
                {PRESSED[n.wish] && (
                  <p className="text-body font-medium text-strong">
                    {t('Handed it over: {what}', { what: t(PRESSED[n.wish]) })}
                  </p>
                )}
                {n.text && <Markdown small>{n.text}</Markdown>}
                {n.waits && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-meta text-muted">
                    <Icon name="clock" size="xs" />
                    {n.read
                      ? t('{name} read it {time}, and has not answered yet.', { name: n.readBy, time: ago(n.read) })
                      : line
                        ? t('Waits for an agent, {place}', { place: place(line.place) })
                        : t('Waits for an agent')}
                    {n.by === status.me!.name && (
                      <button type="button" className="text-accent hover:underline" onClick={() => unsay(n.id)}>
                        {t('Take it back')}
                      </button>
                    )}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {edit && !closed && (
        <form
          className="grid grid-cols-1 gap-2 border-t border-soft px-4 py-3.5 first-of-type:border-t"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <textarea
            rows={2}
            value={text}
            aria-label={t('Write to the agents')}
            placeholder={t('“Fix it”, “is this the same as OT-12?”, or whatever you want to say')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && void send()}
            className="ui-input field-sizing-content max-h-[50dvh] min-h-16"
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex min-h-8 cursor-pointer items-center gap-2 text-meta text-default">
              <input
                type="checkbox"
                className="size-4 accent-(--ot-accent)"
                checked={note}
                onChange={(e) => setNote(e.target.checked)}
              />
              {t('Just a note, no agent needed')}
            </label>
            <Button type="submit" className="ms-auto" disabled={!text.trim() || busy}>
              {t('Send')}
            </Button>
          </div>
          {!note && (
            <p className="text-meta text-muted">
              {status.ai
                ? t('The AI of the server answers here. If you tell it to go ahead, that is your yes.')
                : t('It goes in line for an agent, which answers here. If you tell it to go ahead, that is your yes.')}
            </p>
          )}
        </form>
      )}
    </section>
  )
}

/** Ideas or feedback as a list, of which several can be handed over at once. */
export function InputList({
  title,
  inputs,
  hand,
  label,
}: {
  title: string
  inputs: Input[]
  hand?: (refs: string[]) => void
  label?: (i: Input) => ReactNode
}) {
  const [picked, setPicked] = useState<string[]>([])
  const now = picked.filter((r) => inputs.some((i) => i.ref === r))
  const box = 'size-4 shrink-0 accent-(--ot-accent)'
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        {hand && (
          <input
            type="checkbox"
            className={box + ' me-1'}
            aria-label={t('Choose all')}
            checked={now.length === inputs.length}
            onChange={(e) => setPicked(e.target.checked ? inputs.map((i) => i.ref) : [])}
          />
        )}
        <h2 className="font-semibold text-strong">{now.length ? t('{n} chosen', { n: now.length }) : title}</h2>
        {!now.length && <Num n={inputs.length} />}
        {hand && now.length > 0 && (
          <Button size="sm" className="ms-auto" onClick={() => hand(now)}>
            <Icon name="bot" />
            {t('Hand to an agent')}
          </Button>
        )}
      </header>
      <ul>
        {inputs.map((i) => (
          <li key={i.ref} className="border-t border-soft first:border-0">
            <InputRow
              input={i}
              lead={
                hand && (
                  <input
                    type="checkbox"
                    className={box + ' z-raised mt-[3px] me-1'}
                    aria-label={t('Choose {ref}', { ref: i.ref })}
                    checked={now.includes(i.ref)}
                    onChange={() => setPicked(now.includes(i.ref) ? now.filter((r) => r !== i.ref) : [...now, i.ref])}
                  />
                )
              }
            >
              {label?.(i)}
            </InputRow>
          </li>
        ))}
      </ul>
    </section>
  )
}
