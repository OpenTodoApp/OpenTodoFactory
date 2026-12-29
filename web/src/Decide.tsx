// One question at a time, with what is needed to answer it: a choice an agent put, a change to accept, something to try.
import { useRef, useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Decision, type Finding, type FullChange, type Image, type Input } from './api'
import { Glimpse } from './Behaviour'
import { many, t } from './i18n'
import { inline } from './md'
import { Ago, run, TextArea, useHere, Who } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

interface Choice {
  label: string
  effect: string
  best?: boolean
  image?: number
  do: () => Promise<unknown>
}

/** Something that waits for a person, and what they can answer. */
export interface Turn {
  key: string
  kind: string
  /** Something to look at and try, not to decide. */
  look?: boolean
  question: string
  context: string
  /** What is advised, and why. */
  advice?: string
  reason?: string
  choices: Choice[]
  /** The choices are different ways to go, shown as such, and not a yes or a no. */
  pick?: boolean
  /** The change it is about, and its pictures. */
  about?: string
  images?: { before: number; after: number }
  /** What an answer in one's own words does. */
  words?: { ask: string; do: (text: string) => Promise<unknown> }
  more?: { name: string; href: string }
  by?: { name: string; kind: string; at: number }
}

/** Where a number or a slug leads. */
export function useWhere() {
  const { project } = useHere()
  return (ref: string) =>
    `/${project.slug}/${ref.startsWith(project.key + '-') ? 'changes/' + ref : 'features/' + ref.split('#')[0]}`
}

/** What waits for this person, what holds others up first. */
export function useTurns(): Turn[] | undefined {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const { data: decisions } = useData<Decision[]>(base + '/decisions?state=waiting')
  const { data: changes } = useData<Change[]>(base + '/changes')
  const { data: trials } = useData<Change[]>(base + '/changes?stage=trial')
  const { data: inputs } = useData<Input[]>(base + '/inputs?state=new')
  const { data: findings } = useData<Finding[]>(base + '/findings?state=open')
  const make = useMake()
  if (!decisions || !changes || !trials || !inputs || !findings) return undefined
  const asked = new Set(decisions.flatMap((d) => [...d.accepts, ...d.options.flatMap((o) => o.accepts ?? [])]))
  // Sent back with a wish: it is the agents' turn until they answered it.
  const back = new Set(inputs.flatMap((i) => /\((\S+-\d+)\)$/.exec(i.text.trim())?.[1] ?? []))
  const urgent = (d: Decision) =>
    d.refs.some((r) => changes.some((c) => c.ref === r && (c.stage === 'building' || c.stage === 'review'))) ? 0 : 1
  return [
    ...decisions.toSorted((a, b) => urgent(a) - urgent(b) || a.created - b.created).map(make.decision),
    ...trials.map(make.trial),
    ...changes.filter((c) => c.stage === 'proposed' && !asked.has(c.ref) && !back.has(c.ref)).map(make.proposed),
    ...inputs.filter((i) => i.held).map(make.held),
    ...findings.filter((f) => f.kind === 'question').map(make.question),
  ]
}

export function useMake() {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const move = (ref: string, stage: string, said: string) =>
    run(() => ask('POST', base + '/move', { refs: [ref], stage }), said)
  return {
    decision: (d: Decision): Turn => {
      const put = (option: number, text = '') =>
        run(
          () => ask('PUT', `${base}/decisions/${d.ref}`, { option, text }),
          t('Decided. Whoever works on it is told.'),
        )
      if (d.state === 'heard')
        return {
          key: d.ref,
          kind: t('Confirm'),
          question: d.question,
          context: t('{name} chose “{answer}” ({place}). Confirm it, and what waits for it goes on.', {
            name: d.decidedBy,
            answer: d.answer,
            place: d.place,
          }),
          choices: [
            {
              label: t('Yes, that is right'),
              effect: t('Accepts {refs}.', { refs: d.accepts.join(', ') }),
              best: true,
              do: () => put(-1),
            },
            {
              label: t('No, it was not chosen'),
              effect: t('The record goes, and the changes stay proposed.'),
              do: () => run(() => ask('PUT', `${base}/decisions/${d.ref}`, { withdraw: true, option: -1 })),
            },
          ],
          more: d.accepts[0] ? { name: t('Read it'), href: at('/changes/' + d.accepts[0]) } : undefined,
          by: { name: d.by, kind: d.byKind, at: d.created },
        }
      const about = d.refs[0]
      return {
        key: d.ref,
        kind: t('Choose'),
        question: d.question,
        context: d.context,
        advice: d.options[d.recommended]
          ? t('{name} suggests “{answer}”.', { name: d.by, answer: d.options[d.recommended].label })
          : undefined,
        reason: d.reason,
        pick: true,
        choices: d.options.map((o, n) => ({ ...o, best: n === d.recommended, do: () => put(n) })),
        words: { ask: t('Something else'), do: (text) => put(-1, text) },
        more: about
          ? {
              name: t('Where it comes from'),
              href: at((about.startsWith(project.key + '-') ? '/changes/' : '/features/') + about),
            }
          : undefined,
        by: { name: d.by, kind: d.byKind, at: d.created },
      }
    },
    proposed: (c: Change): Turn => ({
      key: c.ref,
      kind: t('Decide'),
      about: c.ref,
      images: c.before || c.after ? { before: c.before, after: c.after } : undefined,
      question: c.title,
      context: c.summary || c.gist,
      advice: c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by }),
      reason: c.summary ? c.gist : undefined,
      choices: [
        {
          label: t('Build it'),
          effect: t('It is next up, and an agent can take it.'),
          best: true,
          do: () => move(c.ref, 'next', t('{ref} is next up.', { ref: c.ref })),
        },
        {
          label: t('Later'),
          effect: t('It goes to the backlog, after what is next up.'),
          do: () => move(c.ref, 'backlog', t('It waits in the backlog.')),
        },
        {
          label: t('No'),
          effect: t('It is given up, and stays on record.'),
          do: () => move(c.ref, 'dropped', t('It is given up, and stays on record.')),
        },
      ],
      words: {
        ask: t('Ask for something else'),
        do: (text) =>
          run(
            () =>
              ask('POST', base + '/inputs', {
                kind: 'idea',
                feature: c.features[0] ?? '',
                text: `${text}\n\n(${c.ref})`,
              }),
            t('An agent takes it up, and brings it back changed.'),
          ),
      },
      more: { name: t('See the details'), href: at('/changes/' + c.ref) },
      by: { name: c.by, kind: c.byKind, at: c.created },
    }),
    trial: (c: Change): Turn => ({
      key: c.ref + '?',
      kind: t('Try it'),
      look: true,
      about: c.ref,
      images: c.before || c.after ? { before: c.before, after: c.after } : undefined,
      question: c.trial,
      context: c.title + (c.summary ? '. ' + c.summary : ''),
      choices: [
        {
          label: t('It works'),
          effect: t('Nothing is left to do.'),
          best: true,
          do: () =>
            run(() => ask('POST', `${base}/changes/${c.ref}/tried`, { works: true }), t('Good. It is finished.')),
        },
      ],
      words: {
        ask: t('Something is wrong'),
        do: (text) =>
          run(
            () => ask('POST', `${base}/changes/${c.ref}/tried`, { works: false, text }),
            t('It is in the feedback, for an agent to take up.'),
          ),
      },
      more: { name: t('What it does'), href: at('/changes/' + c.ref) },
    }),
    held: (i: Input): Turn => ({
      key: i.ref,
      kind: t('Let in'),
      question: t('Shall agents take this up?'),
      context: i.text.length > 400 ? i.text.slice(0, 400) + '…' : i.text,
      choices: [
        {
          label: t('Let it in'),
          effect: t('Agents see it and turn it into work.'),
          do: () => run(() => ask('POST', `${base}/inputs/${i.ref}/in`)),
        },
        {
          label: t('Dismiss'),
          effect: t('Nothing is made of it.'),
          do: () => run(() => ask('PUT', `${base}/inputs/${i.ref}`, { state: 'dismissed', outcome: '' })),
        },
      ],
      more: { name: t('Read all of it'), href: at('/inbox/' + i.ref) },
      by: { name: i.by, kind: i.byKind, at: i.created },
    }),
    question: (f: Finding): Turn => ({
      key: f.ref,
      kind: t('Answer'),
      question: f.title,
      context: f.detail.length > 500 ? f.detail.slice(0, 500) + '…' : f.detail,
      choices: [
        {
          label: t('It is fine as it is'),
          effect: t('Nothing changes, and it is not asked again.'),
          do: () => run(() => ask('PUT', `${base}/findings/${f.ref}`, { state: 'dismissed', outcome: '' })),
        },
      ],
      words: {
        ask: t('Answer'),
        do: (outcome) => run(() => ask('PUT', `${base}/findings/${f.ref}`, { state: 'resolved', outcome })),
      },
      more: { name: t('Where it comes from'), href: at('/findings?at=' + f.ref) },
      by: { name: f.by, kind: f.byKind, at: f.created },
    }),
  }
}

/** The buttons that answer something, the advised one first; or a field, to answer in one's own words. */
export function Answers({ turn: d, more }: { turn: Turn; more?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [words, setWords] = useState<string>()
  const answer = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
  }
  const own = d.words
  if (own && words !== undefined)
    return (
      <form
        className="grid w-full gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (words.trim()) void answer(() => own.do(words)).then(() => setWords(undefined))
        }}
      >
        <TextArea label={own.ask} rows={3} autoFocus value={words} onChange={(e) => setWords(e.target.value)} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={!words.trim() || busy}>
            {t('Send')}
          </Button>
          <Button variant="ghost" onClick={() => setWords(undefined)}>
            {t('Cancel')}
          </Button>
        </div>
      </form>
    )
  const cards = d.pick
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {!cards &&
        d.choices.map((c, n) => (
          <Button
            key={c.label}
            size="lg"
            variant={c.best || d.choices.length === 1 ? 'primary' : n === d.choices.length - 1 ? 'ghost' : 'secondary'}
            disabled={busy}
            data-tip={c.effect}
            onClick={() => answer(c.do)}
          >
            {c.best && <Icon name="check" />}
            {c.label}
          </Button>
        ))}
      {own && (
        <Button size="lg" variant={cards || d.choices.length < 3 ? 'secondary' : 'ghost'} onClick={() => setWords('')}>
          {own.ask}
        </Button>
      )}
      {more}
    </div>
  )
}

/** The options of a choice, side by side with their pictures. */
function Options({ of: d }: { of: Turn }) {
  const { project, edit } = useHere()
  const [busy, setBusy] = useState(false)
  return (
    <div className="grid w-full content-center gap-3">
      {d.choices.map((c) => (
        <button
          key={c.label}
          type="button"
          disabled={busy || !edit}
          onClick={async () => {
            setBusy(true)
            await c.do()
            setBusy(false)
          }}
          className={`panel group overflow-hidden bg-(--ot-sheet) text-start disabled:opacity-60 ${c.best ? 'outline-2 outline-(--ot-accent-text)' : ''}`}
        >
          {!!c.image && (
            <img src={picture(project.slug, c.image)} alt="" className="max-h-60 w-full bg-sunken object-contain" />
          )}
          <span className="flex items-center gap-4 px-4 py-3.5">
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2.5 text-h3 text-strong">
                {c.label}
                {c.best && <span className="text-meta font-semibold text-accent">{t('Recommended')}</span>}
              </span>
              <span className="text-body text-muted">{c.effect}</span>
            </span>
            <Icon name="arrow-right" className="text-muted transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>
      ))}
    </div>
  )
}

const picture = (project: string, id: number) => `/api/v1/projects/${project}/images/${id}`

/** What something looks like now and after, one over the other. */
export function BeforeAfter({ before, after }: { before: number; after: number }) {
  const { project } = useHere()
  const [old, setOld] = useState(false)
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4">
      {before > 0 && after > 0 && (
        <div className="flex self-end rounded-control bg-canvas p-0.5 text-meta font-medium inset-ring inset-ring-(--ot-border)">
          {[true, false].map((x) => (
            <button
              key={String(x)}
              type="button"
              aria-pressed={old === x}
              onClick={() => setOld(x)}
              className={`rounded-[0.5rem] px-3 py-1 ${old === x ? 'bg-raised text-strong' : 'text-muted hover:text-default'}`}
            >
              {x ? t('Before') : t('After')}
            </button>
          ))}
        </div>
      )}
      <img
        src={picture(project.slug, (old ? before : after) || before)}
        alt={old ? t('Before') : t('After')}
        className="max-h-80 max-w-full rounded-card object-contain shadow-3"
      />
    </div>
  )
}

function GlimpseOf({ name }: { name: string }) {
  const { project } = useHere()
  const { data } = useData<FullChange>(`/projects/${project.slug}/changes/${name}`)
  return data ? <Glimpse c={data} /> : null
}

export function Kind({ of: d }: { of: Turn }) {
  return (
    <span className={`inline-flex items-center gap-2 text-meta font-semibold ${d.look ? 'text-info' : 'text-accent'}`}>
      {d.look ? (
        <Icon name="eye" />
      ) : (
        <span
          aria-hidden="true"
          className="mx-1 size-2 rounded-full bg-(--ot-accent-text) ring-4 ring-(--ot-accent-text)/20"
        />
      )}
      {d.kind}
    </span>
  )
}

/** Something to answer, large: what it is about, what is advised and why, and beside it what it looks like. */
export function TurnCard({ turn: d, place, side }: { turn: Turn; place?: string; side?: ReactNode }) {
  const { edit } = useHere()
  const beside =
    side ??
    (d.pick ? (
      <Options of={d} />
    ) : d.images ? (
      <BeforeAfter {...d.images} />
    ) : d.about ? (
      <GlimpseOf name={d.about} />
    ) : null)
  return (
    <article
      className={`deck-in panel panel--up grid grid-cols-1 overflow-hidden ${beside ? 'lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]' : ''}`}
    >
      <div className="flex min-w-0 flex-col gap-4 p-6 sm:p-9">
        <p className="flex items-center gap-3 text-meta text-muted">
          <Kind of={d} />
          {place}
        </p>
        <h2
          className={`text-balance text-strong wrap-anywhere ${d.question.length > 90 ? 'text-h1' : 'text-display min-[1700px]:text-[2.375rem] min-[1700px]:leading-[1.15]'}`}
        >
          {d.question}
        </h2>
        {d.context && (
          <p className="max-w-2xl text-[1.0625rem] leading-relaxed whitespace-pre-line text-default wrap-anywhere">
            {inline(d.context, true)}
          </p>
        )}
        {(d.advice || d.reason) && (
          <p className="advice max-w-2xl">
            <Icon name="sparkles" className="mt-0.5 text-accent" />
            <span className="min-w-0 wrap-anywhere">
              {d.advice && <strong className="font-semibold text-strong">{d.advice} </strong>}
              {d.reason && inline(d.reason, true)}
            </span>
          </p>
        )}
        {side && d.pick && <Options of={d} />}
        <div className="mt-auto pt-2">{edit && <Answers turn={d} />}</div>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-meta text-muted">
          {d.by && (
            <span className="flex min-w-0 items-center gap-2">
              <Who name={d.by.name} kind={d.by.kind} />
              <Ago at={d.by.at} />
            </span>
          )}
          {d.more && (
            <Link
              href={d.more.href}
              className="ms-auto inline-flex items-center gap-2 text-body font-medium text-accent hover:underline"
            >
              {d.more.name}
              <Icon name="arrow-right" />
            </Link>
          )}
        </p>
      </div>
      {beside && (
        <div className="stage-lit grid place-items-center p-6 max-lg:border-t max-lg:border-soft sm:p-9 lg:border-s lg:border-default">
          {beside}
        </div>
      )}
    </article>
  )
}

/** What waits: one large, the next ones small below it. A press on one of those brings it up. */
export function Deck({ turns, all }: { turns: Turn[]; all?: ReactNode }) {
  const [up, setUp] = useState<string>()
  const top = useRef<HTMLDivElement>(null)
  const at = Math.max(
    0,
    turns.findIndex((d) => d.key === up),
  )
  const d = turns[at]
  if (!d) return null
  const rest = [...turns.slice(at + 1), ...turns.slice(0, at)]
  return (
    <div ref={top} className="scroll-mt-6">
      <div className="relative">
        {rest.length > 0 && (
          <>
            <span aria-hidden="true" className="panel absolute inset-x-9 -bottom-4 h-16 opacity-40" />
            <span aria-hidden="true" className="panel absolute inset-x-4 -bottom-2 h-16 opacity-75" />
          </>
        )}
        <div className="relative">
          <TurnCard
            key={d.key}
            turn={d}
            place={turns.length > 1 ? t('{n} of {all}', { n: at + 1, all: turns.length }) : undefined}
          />
        </div>
      </div>
      {rest.length > 0 && (
        <div className="mt-8 grid gap-3.5 md:grid-cols-3">
          {rest.slice(0, 3).map((x) => (
            <button
              key={x.key}
              type="button"
              className="panel flex min-w-0 flex-col items-start px-5 py-4 text-start"
              onClick={() => {
                setUp(x.key)
                top.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
              }}
            >
              <Kind of={x} />
              <span className="mt-2 line-clamp-2 text-h3 text-strong wrap-anywhere">{x.question}</span>
              <span className="mt-0.5 line-clamp-2 text-body text-muted wrap-anywhere">{x.context}</span>
            </button>
          ))}
        </div>
      )}
      {rest.length > 3 && (
        <p className="mt-4 flex items-center gap-3 text-body text-muted">
          {many('and one more|and {n} more', rest.length - 3)}
          {all}
        </p>
      )}
    </div>
  )
}

/** Choices that were made: what was asked, what was chosen, by whom and where. */
export function Decided({ all }: { all: Decision[] }) {
  const { project } = useHere()
  const where = useWhere()
  return (
    <ul>
      {all.map((d) => (
        <li key={d.ref} className="border-b border-soft py-3 last:border-0">
          <p className="text-body text-muted wrap-anywhere">{d.question}</p>
          <p className="mt-0.5 text-body font-medium text-strong wrap-anywhere">
            {d.state === 'decided' ? (
              d.answer
            ) : d.state === 'withdrawn' ? (
              <span className="font-normal text-muted">{t('Taken back')}</span>
            ) : (
              <Link href={`/${project.slug}/decisions/${d.ref}`} className="text-warning hover:underline">
                {t('Waits for an answer')}
              </Link>
            )}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
            {d.state === 'decided' && <Who name={d.decidedBy} kind="human" />}
            {d.place &&
              (/^https?:/.test(d.place) ? (
                <a href={d.place} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
                  {t('Where it was chosen')}
                </a>
              ) : (
                <span>{d.place}</span>
              ))}
            <Ago at={d.decided || d.created} />
            {d.refs.slice(0, 4).map((r) => (
              <Link key={r} href={where(r)} className="hover:underline">
                {r}
              </Link>
            ))}
          </p>
        </li>
      ))}
    </ul>
  )
}

type Side = Image['kind']
const KIND: Record<Side, string> = { before: 'Before', after: 'After', variant: 'Variant', '': '' }

/** The pictures of something, before beside after; and a way to add one. */
export function Pictures({ of, images }: { of: string; images: Image[] }) {
  const { project, edit } = useHere()
  const [kind, setKind] = useState<Image['kind']>()
  const base = `/projects/${project.slug}/images`
  const send = async (file: File, as: string) => {
    await run(async () => {
      const q = new URLSearchParams({ ref: of, kind: as, label: '' })
      const res = await fetch(`/api/v1${base}?${q}`, { method: 'POST', body: file })
      if (!res.ok) throw new Error(((await res.json()) as { error: { message: string } }).error.message)
    })
    setKind(undefined)
  }
  return (
    <div className="grid gap-3">
      {images.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {images.map((i) => (
            <figure key={i.id} className="group relative overflow-hidden rounded-card border border-default">
              <a href={`/api/v1${base}/${i.id}`} target="_blank" rel="noreferrer">
                <img
                  src={`/api/v1${base}/${i.id}`}
                  alt={i.label || t(KIND[i.kind])}
                  loading="lazy"
                  className="max-h-96 w-full bg-sunken object-contain"
                />
              </a>
              <figcaption className="flex min-h-9 items-center gap-2 border-t border-soft px-3 text-meta text-muted">
                {i.kind && <span className="font-medium text-default">{t(KIND[i.kind])}</span>}
                <span className="min-w-0 flex-1 truncate">{i.label}</span>
                {edit && (
                  <button
                    type="button"
                    className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
                    aria-label={t('Delete')}
                    onClick={() => run(() => ask('DELETE', `${base}/${i.id}`))}
                  >
                    <Icon name="trash-2" size="xs" />
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {edit && (
        <div className="flex flex-wrap gap-2">
          {(kind === undefined ? [''] : ['', 'before', 'after', 'variant']).map((k) => (
            <label key={k} className="ui-btn ui-btn--ghost ui-btn--sm cursor-pointer focus-within:outline-2">
              <Icon name="upload" size="xs" />
              {t(k ? KIND[k as Side] : 'Add a picture')}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => e.target.files?.[0] && void send(e.target.files[0], k)}
              />
            </label>
          ))}
          {kind === undefined && (
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setKind('')}>
              {t('Before, after or a variant')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
