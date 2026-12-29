// A message that holds several things: its text, with the words of each piece marked, beside the pieces.
import { useState, type ReactNode } from 'react'
import { ask, type Input, type Piece, type Split } from './api'
import { Teller } from './Chat'
import { many, t } from './i18n'
import { run, useHere } from './parts'
import { short } from './queue'
import { Link } from './router'
import type { Hue } from './ui/Chip'
import { Face } from './ui/Face'

const HUES: Hue[] = ['blue', 'violet', 'teal', 'pink', 'orange', 'green', 'indigo', 'lime', 'red', 'cyan']
const hue = (id: number) => HUES[(id - 1) % HUES.length]
/** Words, and not only signs between two pieces. */
const says = (s: string) => /[\p{L}\p{N}]/u.test(s)

/** The pieces a yes would build. */
export const open = (s: Split | null) => s?.pieces.filter((p) => !p.state && !p.became) ?? []

/** What was read in the message, in a few words. */
export function reads(s: Split): string {
  const things = many('One thing to do|{n} things to do', s.pieces.filter((p) => !p.state).length)
  const talk = s.pieces.filter((p) => p.state === 'talk').length
  return talk ? things + ', ' + many('one to talk about|{n} to talk about', talk) : things
}

type Step = 'join' | 'divide' | 'talk' | 'off' | 'on' | 'rest' | 'whole' | 'yes'

/** The steps of a person on the pieces of an entry, one at a time. */
export function useSteps(i: Input) {
  const { project } = useHere()
  const [busy, setBusy] = useState(false)
  return {
    busy,
    step: async (what: Step, piece = 0) => {
      if (busy) return
      setBusy(true)
      await run(() =>
        ask('POST', `/projects/${project.slug}/inputs/${i.ref}/pieces`, { version: i.split!.version, do: what, piece }),
      )
      setBusy(false)
    },
  }
}

export function Pieces({ i, steps }: { i: Input; steps: ReturnType<typeof useSteps> }) {
  const { project, edit } = useHere()
  const [held, hold] = useState<number>()
  const [over, setOver] = useState<number>()
  const s = i.split!
  const on = over ?? held
  const can = edit && i.state === 'new'
  const left = s.text.filter((x) => !x.id && says(x.text))
  const button = (name: string, what: Step, p?: Piece) => (
    <button
      type="button"
      disabled={steps.busy}
      aria-label={p ? `${name}: ${p.title}` : undefined}
      className="min-h-7 hover:text-strong hover:underline pointer-coarse:min-h-10"
      onClick={() => void steps.step(what, p?.id)}
    >
      {name}
    </button>
  )
  const acts = (p: Piece, n: number): ReactNode =>
    p.state ? (
      button(p.state === 'off' ? t('Put it back') : t('Build it all the same'), 'on', p)
    ) : (
      <>
        {p.divides && button(t('Divide'), 'divide', p)}
        {n > 0 && !s.pieces[n - 1].state && !s.pieces[n - 1].became && button(t('Join above'), 'join', p)}
        {button(t('Talk about it'), 'talk', p)}
        {button(t('Drop'), 'off', p)}
      </>
    )
  const row = (id: number) => ({
    onMouseEnter: () => setOver(id),
    onMouseLeave: () => setOver(undefined),
  })
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-6 @xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section aria-label={t('The message')} className="min-w-0">
          <Teller name={i.by} at={i.created} />
          <p className="rounded-surface rounded-ss-none bg-accent-soft p-4 text-prose leading-7 whitespace-pre-line text-default wrap-anywhere">
            {s.text.map((x, n) =>
              x.id ? (
                <mark
                  key={n}
                  data-hue={hue(x.id)}
                  data-piece={x.id}
                  className={`scroll-my-28 rounded-chip box-decoration-clone text-inherit transition ${
                    on === x.id
                      ? 'bg-hue-soft text-strong'
                      : `bg-transparent ${on === undefined ? 'underline decoration-(--hue-solid) decoration-2 underline-offset-4' : 'opacity-50'}`
                  }`}
                >
                  {x.text}
                </mark>
              ) : (
                <span key={n} className={on === 0 ? 'rounded-chip bg-surface text-strong' : 'text-muted'}>
                  {x.text}
                </span>
              ),
            )}
          </p>
        </section>
        <section aria-label={t('The pieces')} className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-meta text-muted">
            <Face name={s.by} kind="agent" />
            <span>
              <span className="font-medium text-default">{short(s.by)}</span> {t('reads in it:')} {reads(s)}
            </span>
          </p>
          <ol className="panel divide-y divide-(--ot-border-soft)">
            {s.pieces.map((p, n) => (
              <li key={p.id} data-hue={hue(p.id)} className="px-3 py-2" {...row(p.id)}>
                <div className="flex items-start gap-3">
                  <span
                    className={`mt-[7px] size-2.5 shrink-0 rounded-full bg-hue-solid ${p.state === 'off' ? 'opacity-40' : ''}`}
                  />
                  <button
                    type="button"
                    aria-pressed={held === p.id}
                    data-tip={t('Find it in the message')}
                    className={`min-w-0 flex-1 text-start text-body font-medium wrap-anywhere ${p.state === 'off' ? 'text-muted line-through' : 'text-strong'}`}
                    onClick={() => {
                      hold(held === p.id ? undefined : p.id)
                      if (held !== p.id)
                        document
                          .querySelector(`mark[data-piece="${p.id}"]`)
                          ?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
                    }}
                  >
                    {p.title}
                  </button>
                  {p.became && (
                    <Link
                      href={`/${project.slug}/inbox/${p.became}`}
                      className="shrink-0 text-meta text-accent hover:underline"
                    >
                      {p.became}
                    </Link>
                  )}
                </div>
                {p.state === 'talk' && (
                  <p className="ps-5.5 text-meta text-default">{p.ask || t('You talk about it first, in the chat.')}</p>
                )}
                {can && !p.became && (
                  <div className="flex flex-wrap gap-x-3 ps-5.5 text-meta text-muted">{acts(p, n)}</div>
                )}
              </li>
            ))}
            {left.length > 0 && (
              <li className="px-3 py-2" {...row(0)}>
                <div className="flex items-start gap-3">
                  <span className="mt-[7px] size-2.5 shrink-0 rounded-full border border-strong" />
                  <p className="min-w-0 flex-1 text-body text-muted wrap-anywhere">
                    {t('Not taken up:')}{' '}
                    <span className="line-clamp-2">{left.map((x) => `“${x.text.trim()}”`).join(' ')}</span>
                  </p>
                </div>
                {can && <div className="ps-5.5 text-meta text-muted">{button(t('Make a piece of it'), 'rest')}</div>}
              </li>
            )}
          </ol>
        </section>
      </div>
    </div>
  )
}
