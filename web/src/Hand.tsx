// The way from a person's word to an agent: handing something over, where it is in the line.
import { useState, type ReactNode } from 'react'
import { ask, type Input, type Note, type Queued } from './api'
import { ago, t } from './i18n'
import { InputRow } from './List'
import { copy, Num, run, TextArea, useHere, useMinute } from './parts'
import { place, theLine, useQueue } from './queue'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

type Wish = '' | 'go' | 'look' | 'note'

export function useTell() {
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
        ? t('{name} looked {time}', { name: queue.checkedBy, time: ago(queue.checked) })
        : t('No agent has looked yet')}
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

const MOST = 6

/** The line as a drawing: the agent, who is before this one, this one with its number, and who comes after. */
function Places({ at }: { at: number }) {
  const { project } = useHere()
  const { queue } = useQueue()
  const items = queue?.items ?? []
  const from = Math.max(0, Math.min(at - MOST + 2, items.length - MOST))
  return (
    <Link
      href={`/${project.slug}`}
      aria-label={t('See the whole line')}
      data-tip={
        queue?.checked
          ? t('{name} looked {time}', { name: queue.checkedBy, time: ago(queue.checked) })
          : t('No agent has looked yet')
      }
      className="flex w-fit items-center gap-1.5 text-meta"
    >
      <Icon name="bot" size="md" className="me-0.5 text-hue-solid" />
      {from > 0 && <span className="text-faint">…</span>}
      {items.slice(from, from + MOST).map((i, n) =>
        from + n + 1 === at ? (
          <span
            key={i.ref}
            className="grid h-5 min-w-5 place-items-center rounded-full bg-hue-solid px-1.5 font-semibold text-white tabular-nums dark:text-canvas"
          >
            {at}
          </span>
        ) : (
          <span
            key={i.ref}
            className={`size-2 rounded-full ${from + n + 1 < at ? 'bg-hue-solid/45' : 'bg-stat-track'}`}
          />
        ),
      )}
      {from + MOST < items.length && <span className="text-faint">…</span>}
    </Link>
  )
}

/** That it waits for an agent: where in the line and for what, and how to take it back. */
export function InLine({
  item: q,
  talk,
  children,
}: {
  item: Queued & { place: number }
  talk: Note[]
  children?: ReactNode
}) {
  const { status, edit } = useHere()
  const { tell, unsay, move } = useTell()
  const waits = talk.filter((n) => n.waits)
  const last = waits.findLast((n) => n.wish === 'go' || n.wish === 'look') ?? waits.at(-1)
  const mine = last && last.by === status.me!.name
  const what =
    last?.wish === 'go'
      ? ''
      : last?.wish === 'look'
        ? t('to be looked into')
        : {
            build: '',
            merge: t('to be merged'),
            finish: t('to be finished'),
            write: t('steps to try, to be written'),
            shape: t('to be looked into'),
            answer: t('to be answered'),
          }[q.why]
  return (
    <section data-hue="blue" className="overflow-hidden rounded-card border border-hue-solid/50 bg-surface">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 ps-3 pe-2">
        <Places at={q.place} />
        <p className="text-body text-muted">
          <span className="inline-block font-semibold text-strong first-letter:uppercase">
            {q.waits.length ? t('Waits for {refs}', { refs: q.waits.join(', ') }) : place(q.place)}
          </span>
          {what && <>, {what}</>}
        </p>
        {edit && (mine || q.why === 'build') && (
          <div className="ms-auto flex items-center gap-1">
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
          </div>
        )}
      </div>
      {children}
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
