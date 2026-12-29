// One question at a time, with what is needed to answer it: a choice an agent put, a change to accept, something to try.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Decision, type Finding, type Image, type Input } from './api'
import { t } from './i18n'
import { inline } from './md'
import { Ago, run, TextArea, useHere, Who } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon, type IconName } from './ui/Icon'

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
  icon: IconName
  kind: string
  question: string
  context: string
  reason?: string
  choices: Choice[]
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
  const urgent = (d: Decision) =>
    d.refs.some((r) => changes.some((c) => c.ref === r && (c.stage === 'building' || c.stage === 'review'))) ? 0 : 1
  return [
    ...decisions.toSorted((a, b) => urgent(a) - urgent(b) || a.created - b.created).map(make.decision),
    ...trials.map(make.trial),
    ...changes.filter((c) => c.stage === 'proposed' && !asked.has(c.ref)).map(make.proposed),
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
          icon: 'check',
          kind: t('Chosen elsewhere'),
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
        icon: 'circle-help',
        kind: t('A choice for you'),
        question: d.question,
        context: d.context,
        reason: d.reason,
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
      icon: 'sparkles',
      kind: c.inputs.length
        ? t('From what people said')
        : c.links.some((l) => l.kind === 'pr')
          ? t('From a pull request')
          : t('Proposed'),
      question: c.title,
      context: c.summary || c.gist,
      choices: [
        {
          label: t('Yes, build it'),
          effect: t('It is next up, and an agent can take it.'),
          best: true,
          do: () => move(c.ref, 'next', t('{ref} is next up.', { ref: c.ref })),
        },
        {
          label: t('Yes, but later'),
          effect: t('It goes to the backlog, after what is next up.'),
          do: () => move(c.ref, 'backlog', t('It waits in the backlog.')),
        },
        {
          label: t('No'),
          effect: t('It is given up, and stays on record.'),
          do: () => move(c.ref, 'dropped', t('It is given up, and stays on record.')),
        },
      ],
      more: { name: t('Read all of it'), href: at('/changes/' + c.ref) },
      by: { name: c.by, kind: c.byKind, at: c.created },
    }),
    trial: (c: Change): Turn => ({
      key: c.ref + '?',
      icon: 'eye',
      kind: t('Out, to be tried'),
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
      icon: 'users',
      kind: t('Someone from outside'),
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
      icon: 'circle-help',
      kind: t('A question for you'),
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

export function TurnCard({ turn: d, footer, children }: { turn: Turn; footer?: ReactNode; children?: ReactNode }) {
  const { project, edit } = useHere()
  const [busy, setBusy] = useState(false)
  const [words, setWords] = useState<string>()
  const answer = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
  }
  const pictures = d.choices.some((c) => c.image)
  return (
    <article className="deck-in rounded-popover border border-default bg-surface p-5 shadow-2 sm:p-7">
      <p className="flex items-center gap-2 text-meta text-muted">
        <span className="grid size-6 place-items-center rounded-full bg-accent-soft text-on-accent-soft">
          <Icon name={d.icon} size="xs" />
        </span>
        {d.kind}
      </p>
      <h2 className="mt-3 text-h1 text-balance text-strong wrap-anywhere">{d.question}</h2>
      {d.context && (
        <p className="mt-2 max-w-2xl text-prose whitespace-pre-line text-muted wrap-anywhere">{inline(d.context)}</p>
      )}
      {children}
      {edit && (
        <div className={`mt-5 grid gap-2.5 ${pictures ? 'sm:grid-cols-2' : ''}`}>
          {d.choices.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={busy}
              onClick={() => answer(c.do)}
              className={`group overflow-hidden rounded-card border text-start transition-colors disabled:opacity-60 ${c.best ? 'border-accent bg-accent-soft' : 'border-default hover:border-strong hover:bg-hover'}`}
            >
              {!!c.image && (
                <img
                  src={`/api/v1/projects/${project.slug}/images/${c.image}`}
                  alt=""
                  className="max-h-72 w-full border-b border-soft bg-sunken object-contain"
                />
              )}
              <span className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 text-h3 text-strong">
                    {c.label}
                    {c.best && d.choices.length > 1 && (
                      <span className="text-meta font-medium text-accent">{t('Recommended')}</span>
                    )}
                  </span>
                  <span className="text-body text-muted">{c.effect}</span>
                  {c.best && d.reason && <span className="text-body text-muted">{inline(d.reason)}</span>}
                </span>
                <Icon
                  name="arrow-right"
                  className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </button>
          ))}
          {d.words && words === undefined && (
            <button
              type="button"
              className="flex min-h-11 items-center gap-2 rounded-card border border-dashed border-strong px-4 text-start text-body text-muted hover:bg-hover hover:text-default"
              onClick={() => setWords('')}
            >
              <Icon name="pencil" size="xs" />
              {d.words.ask}…
            </button>
          )}
          {d.words && words !== undefined && (
            <form
              className="grid gap-2 sm:col-span-full"
              onSubmit={(e) => {
                e.preventDefault()
                if (words.trim()) void answer(() => d.words!.do(words))
              }}
            >
              <TextArea
                label={d.words.ask}
                rows={2}
                autoFocus
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="justify-self-start"
                disabled={!words.trim() || busy}
              >
                {t('Send')}
              </Button>
            </form>
          )}
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-meta text-muted">
        {d.by && (
          <span className="flex min-w-0 items-center gap-2">
            <Who name={d.by.name} kind={d.by.kind} />
            <Ago at={d.by.at} />
          </span>
        )}
        {d.more && (
          <Link href={d.more.href} className="text-accent hover:underline">
            {d.more.name}
          </Link>
        )}
        {footer && <span className="ms-auto flex items-center gap-3">{footer}</span>}
      </div>
    </article>
  )
}

/** What waits, one after the other. An answer brings the next one; what is put off comes last. */
export function Deck({ turns, all }: { turns: Turn[]; all?: ReactNode }) {
  const [later, setLater] = useState<string[]>([])
  const line = turns.toSorted((a, b) => later.indexOf(a.key) - later.indexOf(b.key))
  const d = line[0]
  if (!d) return null
  return (
    <TurnCard
      key={d.key}
      turn={d}
      footer={
        turns.length > 1 && (
          <>
            {all}
            <span className="tabular-nums">{t('{n} more', { n: turns.length - 1 })}</span>
            <button
              type="button"
              className="ui-btn ui-btn--ghost ui-btn--sm"
              onClick={() => setLater([...later.filter((k) => k !== d.key), d.key])}
            >
              {t('Later')}
              <Icon name="arrow-right" size="xs" />
            </button>
          </>
        )
      }
    />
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

const KIND: Record<Image['kind'], string> = { before: 'Before', after: 'After', variant: 'Variant', '': '' }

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
              {t(k ? KIND[k as Image['kind']] : 'Add a picture')}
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
