// What a person asks most, answered at once by Factory from what it knows, in its own name. No agent is asked, and nothing
// of it goes in line.
import { useState, type ReactNode } from 'react'
import { useData, type Change } from './api'
import { Bubble, Teller } from './Chat'
import { isFor, useTurns, type Turn } from './Decide'
import { WhenRead } from './Hand'
import { many, t } from './i18n'
import { useHere } from './parts'
import { place, useQueue } from './queue'
import { Link } from './router'
import { Face } from './ui/Face'
import { isQuiet, Working } from './Yours'

const FEW = 3
const QUESTIONS = { work: 'Are you working?', need: 'What do you need from me?' }
type Question = keyof typeof QUESTIONS

/** What was asked on the page that is open, each once, the last at the end. */
export function useAsked(of = '') {
  const [asked, setAsked] = useState<{ of: string; all: { what: Question; at: number }[] }>({ of, all: [] })
  const all = asked.of === of ? asked.all : []
  return {
    of,
    all,
    put: (what: Question) =>
      setAsked({ of, all: [...all.filter((q) => q.what !== what), { what, at: Math.floor(Date.now() / 1000) }] }),
  }
}
type Asked = ReturnType<typeof useAsked>

/** The questions, to press. */
export const Questions = ({ asked }: { asked: Asked }) => (
  <div className="mb-2 flex flex-wrap gap-1.5">
    {(Object.keys(QUESTIONS) as Question[]).map((what) => (
      <button
        key={what}
        type="button"
        className="min-h-8 rounded-full border border-default bg-surface px-3 text-meta text-default hover:bg-hover hover:text-strong"
        onClick={() => asked.put(what)}
      >
        {t(QUESTIONS[what])}
      </button>
    ))}
  </div>
)

/** The questions that were asked, each with its answer, which stays true while things change. */
export const Answers = ({ asked, asks }: { asked: Asked; asks?: string[] }) =>
  asked.all.map(({ what, at }) => (
    <li key={what} className="grid grid-cols-1 gap-3">
      <div className="flex flex-col items-end ps-10">
        <Teller name="" at={at} mine />
        <Bubble mine>{t(QUESTIONS[what])}</Bubble>
      </div>
      <div className="flex items-start gap-2.5 pe-6">
        <span className="mt-0.5">
          <Face name="Factory" kind="server" />
        </span>
        <div className="flex min-w-0 flex-col items-start">
          <Teller name="Factory" at={at} />
          <Bubble mine={false}>
            <div className="grid grid-cols-1 gap-1.5">
              {what === 'work' ? <Work of={asked.of} /> : <Need of={asked.of} asks={asks} />}
            </div>
          </Bubble>
        </div>
      </div>
    </li>
  ))

const At = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="font-medium text-strong hover:text-accent hover:underline">
    {children}
  </Link>
)
const OnIt = ({ c }: { c: Change }) => (
  <p className="flex flex-wrap items-center gap-x-2 text-meta text-muted">
    <Working c={c} />
  </p>
)

function Work({ of }: { of: string }) {
  const { project } = useHere()
  const { queue, find } = useQueue()
  const { data: changes } = useData<Change[]>(`/projects/${project.slug}/changes`)
  if (!queue || !changes) return <p>…</p>
  const works = changes.filter((c) => c.work && !c.work.hold)
  const live = works.filter((c) => !isQuiet(c.work!))
  if (!of)
    return live.length ? (
      <>
        <p>{many('Yes, on one thing.|Yes, on {n} things.', live.length)}</p>
        {live.slice(0, FEW).map((c) => (
          <div key={c.ref}>
            <At href={`/${project.slug}/changes/${c.ref}`}>{c.title}</At>
            <OnIt c={c} />
          </div>
        ))}
      </>
    ) : (
      <>
        <p>{t('No agent is at work now.')}</p>
        <p>
          {queue.items.length
            ? many('One thing is in line.|{n} things are in line.', queue.items.length)
            : t('Nothing is in line.')}
        </p>
        <p className="text-meta text-muted">
          <WhenRead last />
        </p>
      </>
    )
  const here = works.find((c) => c.ref === of)
  if (here)
    return (
      <>
        <p>{live.includes(here) ? t('Yes, on this.') : t('An agent began this, and has been silent for a while.')}</p>
        <OnIt c={here} />
      </>
    )
  const line = find(of)
  return (
    <>
      <p>{t('No agent works on this now.')}</p>
      <p>
        {line
          ? t('It is {place}.', { place: place(line.place) })
          : changes.find((c) => c.ref === of)?.work?.hold
            ? t('It is built, and waits.')
            : t('It is not in line.')}
      </p>
      {live.length > 0 && (
        <p>{many('Agents work on one other thing.|Agents work on {n} other things.', live.length)}</p>
      )}
      {line && (
        <p className="text-meta text-muted">
          <WhenRead last />
        </p>
      )}
    </>
  )
}

const One = ({ turn: d, here }: { turn: Turn; here?: boolean }) => (
  <div>
    {here ? <p className="font-medium text-strong">{d.question}</p> : <At href={d.href}>{d.question}</At>}
    <p className="text-meta text-muted">{[d.kind, ...(d.asks ?? [])].join(' · ')}</p>
  </div>
)

function Need({ of, asks = [] }: { of: string; asks?: string[] }) {
  const turns = useTurns()
  if (!turns) return <p>…</p>
  if (!of)
    return (
      <>
        <p>
          {turns.length
            ? many('One thing waits for you|{n} things wait for you', turns.length) + '.'
            : t('Nothing waits for you') + '.'}
        </p>
        {turns.slice(0, FEW).map((d) => (
          <One key={d.key} turn={d} />
        ))}
      </>
    )
  // What agents asked about it comes before what it waits for itself.
  const turn = turns.find((d) => asks.some((ref) => isFor(d, ref))) ?? turns.find((d) => isFor(d, of))
  return turn ? (
    <>
      <p>{t('This:')}</p>
      <One turn={turn} here={!asks.some((ref) => isFor(turn, ref))} />
    </>
  ) : (
    <p>{t('Nothing here waits for you.')}</p>
  )
}
