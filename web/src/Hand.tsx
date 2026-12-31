// The way from a person's word to an agent: handing something over, where it is in the line.
import { useState, type ReactNode } from 'react'
import { ask, type Input, type Note, type Queued } from './api'
import { ago, hour, t } from './i18n'
import { InputRow } from './List'
import { copy, Num, run, TextArea, useHere, useMinute } from './parts'
import { place, short, theLine, useQueue } from './queue'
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
export function HandOver({ refs, done }: { refs: string[]; done?: () => void }) {
  const { tell } = useTell()
  const [text, setText] = useState('')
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
      <TextArea
        label={t('Anything the agent should know? (optional)')}
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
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

/** When what waits is read: about when agents usually look, or else when one last did; and how to make one look now. */
export function WhenRead({ last }: { /** Say also when one last looked. */ last?: boolean }) {
  const { project } = useHere()
  const { queue } = useQueue()
  useMinute()
  if (!queue) return null
  const line = theLine(project.slug)
  // A look that is due may come any moment; one that did not come is no rhythm any more.
  const next = queue.next && Date.now() / 1000 - queue.next < 300 ? queue.next : 0
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {(last || !next) && (
        <span>
          {queue.checked
            ? t('{name} looked {time}', { name: short(queue.checkedBy), time: ago(queue.checked) })
            : t('No agent has looked yet')}
        </span>
      )}
      {!!next && <span>{t('Agents usually look around {time}', { time: hour(next) })}</span>}
      <button
        type="button"
        data-tip={line}
        className="inline-flex items-center gap-1.5 text-accent hover:underline"
        onClick={() => void copy(line, t('Copied. Paste it to Claude.'))}
      >
        <Icon name="copy" size="xs" />
        {t('Copy what to tell Claude')}
      </button>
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

/** That it waits for an agent, for the bar: where in the line and for what, and how to take it back. */
export function useInLine(q: (Queued & { place: number }) | undefined, talk: Note[]) {
  const { status, edit } = useHere()
  const { tell, unsay, move } = useTell()
  if (!q) return undefined
  const waits = talk.filter((n) => n.waits)
  const last = waits.findLast((n) => n.wish === 'go' || n.wish === 'look') ?? waits.at(-1)
  const what =
    last?.wish === 'go'
      ? ''
      : last?.wish === 'look'
        ? t('to be looked into')
        : {
            build: '',
            opened: t('to be brought in, now that the main branch is open'),
            merge: t('to be merged'),
            finish: t('to be finished'),
            write: t('steps to try, to be written'),
            shape: t('to be looked into'),
            answer: t('to be answered'),
          }[q.why]
  const state = (
    <span data-hue="blue" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <Places at={q.place} />
      <span>
        <span className="inline-block font-medium text-strong first-letter:uppercase">
          {q.waits.length ? t('Waits for {refs}', { refs: q.waits.join(', ') }) : place(q.place)}
        </span>
        {what && <>, {what}</>}
      </span>
    </span>
  )
  const own = last?.by === status.me!.name
  const undo = !edit ? null : own ? (
    <Button size="lg" onClick={() => unsay(last!.id)}>
      {t('Take it back')}
    </Button>
  ) : (
    q.why === 'build' && (
      <Button size="lg" onClick={() => move({ refs: [q.ref], stage: 'backlog' })}>
        {t('Not now')}
      </Button>
    )
  )
  const acts = undo && (
    <>
      {undo}
      {!own && q.place > 1 && !q.waits.length && (
        <Button size="lg" onClick={() => tell([q.ref], '', 'go')}>
          <Icon name="arrow-up" />
          {t('Do it sooner')}
        </Button>
      )}
    </>
  )
  return { state, acts, undo }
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
