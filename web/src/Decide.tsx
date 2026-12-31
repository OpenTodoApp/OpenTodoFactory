// What waits for a person, with what is needed to answer it: a choice an agent put, a change to accept, something to try.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Decision, type Finding, type Image, type Input, type Takes } from './api'
import { PICTURES, useAddPictures } from './Drop'
import { t } from './i18n'
import { Enlarge } from './Large'
import { inline } from './md'
import { Label, Verdict } from './List'
import { need } from './need'
import { open, reads } from './Pieces'
import { plain } from './plain'
import { Ago, run, TextArea, useHere, Who } from './parts'
import { go, Link } from './router'
import { understood } from './Understood'
import { local } from './Rules'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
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
  /** The entries it is about, when it is several at once. */
  of?: string[]
  /** What answering takes of the person. */
  takes: Takes
  /** What is wanted, in a list. */
  kind: string
  icon: IconName
  hue: Hue
  href: string
  question: string
  /** What to try, one line each. */
  asks?: string[]
  context: string
  /** What is advised, and why. */
  advice?: string
  reason?: string
  choices: Choice[]
  /** Where it is done, when that is elsewhere. */
  page?: { label: string; url: string }
  /** The choices are different ways to go, shown as such, and not a yes or a no. */
  pick?: boolean
  images?: { before: number; after: number }
  /** What an answer in one's own words does. */
  words?: { ask: string; do: (text: string) => Promise<unknown> }
  more?: { name: string; href: string }
  by?: { name: string; kind: string; at: number }
}

type Look = Pick<Turn, 'kind' | 'icon' | 'hue'>

/** Whether something that waits is answered on the page of an entry. */
export const isFor = (d: Turn, ref?: string) => d.key.replace(/\?$/, '') === ref || (!!ref && !!d.of?.includes(ref))

/** What an answer given elsewhere accepts and gives up. */
export const does = (d: Decision) =>
  [
    d.accepts.length && t('Accepts {refs}.', { refs: d.accepts.join(', ') }),
    d.options[d.picked]?.drops?.length && t('Gives up {refs}.', { refs: d.options[d.picked].drops!.join(', ') }),
  ]
    .filter(Boolean)
    .join(' ')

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
    d.step || d.refs.some((r) => changes.some((c) => c.ref === r && (c.stage === 'building' || c.stage === 'review')))
      ? 0
      : 1
  // Several that were chosen elsewhere are one thing to do.
  const heard = decisions.filter((d) => d.state === 'heard')
  const together = heard.length > 1
  return [
    ...(together ? [make.heard(heard)] : []),
    ...decisions
      .filter((d) => !together || d.state !== 'heard')
      .toSorted((a, b) => urgent(a) - urgent(b) || a.created - b.created)
      .map(make.decision),
    ...changes
      .filter((c) => c.stage === 'review' || c.stage === 'release')
      .filter(
        (c) => need(c, project) === 'try' || (c.stage === 'review' && ['look', 'release'].includes(need(c, project))),
      )
      .map(make.review),
    // Only what its page asks for too: an entry without a button could never leave the list.
    ...trials.filter((c) => need(c, project) === 'try').map(make.trial),
    ...changes
      .filter((c) => c.stage === 'proposed' && !c.waiting && !asked.has(c.ref) && !back.has(c.ref))
      .map((c) => make.proposed(c)),
    ...inputs.filter((i) => i.held).map(make.held),
    ...inputs.filter((i) => !i.held && open(i.split).length > 0).map(make.split),
    ...inputs
      .filter(
        (i) =>
          !i.held &&
          !open(i.split).length &&
          i.notes.at(-1)?.byKind === 'agent' &&
          !i.notes.at(-1)!.calm &&
          !decisions.some((d) => d.refs.includes(i.ref)),
      )
      .map(make.answered),
    ...findings.filter((f) => f.kind === 'question').map(make.question),
  ]
}

/** A question with pictures is looked at in peace, and any other is a yes or no, unless the agent said what it takes. */
const takesOf = (d: Decision): Takes => d.takes || (d.options.some((o) => o.image) ? 'calm' : 'minute')
/** What is to be tried names the phone when it needs one. */
const tryOn = (c: Change): Takes =>
  /phone|ipad|android|mobile|telefon|cellulare/i.test(
    [c.title, c.trial, ...(c.asks ?? []).map((a) => a.text)].join(' '),
  )
    ? 'phone'
    : 'computer'

export function useMake() {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const move = (ref: string, stage: string, said: string) =>
    run(() => ask('POST', base + '/move', { refs: [ref], stage }), said)
  // What is out is answered with its open task, when it has one.
  const tried = (c: Change, said: { works: boolean; text?: string }) =>
    c.asks?.length
      ? ask('POST', `${base}/changes/${c.ref}/answer`, { line: c.asks[0].line, ...said })
      : ask('POST', `${base}/changes/${c.ref}/tried`, said)
  return {
    heard: (all: Decision[]): Turn => ({
      key: 'confirm',
      of: all.map((d) => d.ref),
      takes: 'minute',
      kind: t('To confirm'),
      icon: 'circle-help',
      hue: 'orange',
      href: at('/decisions/confirm'),
      question: t('{n} choices you made elsewhere', { n: all.length }),
      asks: all.map((d) => d.question),
      context: '',
      choices: [],
    }),
    decision: (d: Decision): Turn => {
      const look = { icon: 'circle-help', hue: 'orange', href: at('/decisions/' + d.ref) } as const
      const put = (option: number, text = '') =>
        run(
          () => ask('PUT', `${base}/decisions/${d.ref}`, { option, text }),
          t('Decided. Whoever works on it is told.'),
        )
      if (d.state === 'heard')
        return {
          key: d.ref,
          takes: takesOf(d),
          ...look,
          kind: t('A choice to confirm'),
          question: d.question,
          context: t('{name} chose “{answer}” ({place}). Confirm it, and what waits for it goes on.', {
            name: d.decidedBy,
            answer: d.answer,
            place: d.place,
          }),
          choices: [
            {
              label: t('Yes, that is right'),
              effect: does(d) || t('It counts, and whoever works on it goes on.'),
              best: true,
              do: () => put(-1),
            },
            {
              label: t('No, it was not chosen'),
              effect: d.options.length
                ? t('The question is open again, with all its answers.')
                : t('The record goes, and the changes stay proposed.'),
              do: () => run(() => ask('PUT', `${base}/decisions/${d.ref}`, { withdraw: true, option: -1 })),
            },
          ],
          more: d.accepts[0] ? { name: t('Read it'), href: at('/changes/' + d.accepts[0]) } : undefined,
          by: { name: d.by, kind: d.byKind, at: d.created },
        }
      const about = d.refs[0]
      if (d.step)
        return {
          key: d.ref,
          takes: takesOf(d),
          ...look,
          kind: t('A step for you'),
          icon: 'external-link',
          question: d.question,
          context: d.context,
          page: d.step.pages[0],
          choices: local(d).options.map((o, n) => ({ ...o, do: () => put(n) })),
          words: { ask: t('Something else'), do: (text) => put(-1, text) },
          by: { name: d.by, kind: d.byKind, at: d.created },
        }
      return {
        key: d.ref,
        takes: takesOf(d),
        ...look,
        kind: t('A choice for you'),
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
    /** `read` says that the old and the new words stand beside it. */
    proposed: (c: Change, read?: boolean): Turn => ({
      key: c.ref,
      takes: 'minute',
      kind: c.wordsOnly ? t('Words to correct') : t('Proposed'),
      icon: 'circle-dot',
      hue: 'violet',
      href: at('/changes/' + c.ref),
      images: c.before || c.after ? { before: c.before, after: c.after } : undefined,
      question: c.title,
      context: c.summary || c.gist,
      advice: c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by }),
      reason: c.summary ? c.gist : undefined,
      choices: c.wordsOnly
        ? [
            read
              ? {
                  label: t('Put these words in place'),
                  effect: t('The description reads like this from now on. Nothing is built.'),
                  best: true,
                  do: () => move(c.ref, 'next', t('The new words are in place.')),
                }
              : {
                  label: t('Read the old and the new'),
                  effect: t('The product stays as it is: only its description is corrected.'),
                  best: true,
                  do: async () => go(at('/changes/' + c.ref)),
                },
            {
              label: t('No'),
              effect: t('The words stay as they are. It is given up, and stays on record.'),
              do: () => move(c.ref, 'dropped', t('It is given up, and stays on record.')),
            },
          ]
        : [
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
            () => ask('POST', base + '/talk', { refs: [c.ref], text, wish: '' }),
            t('An agent takes it up, and brings it back changed.'),
          ),
      },
      more: { name: t('See the details'), href: at('/changes/' + c.ref) },
      by: { name: c.by, kind: c.byKind, at: c.created },
    }),
    trial: (c: Change): Turn => ({
      key: c.ref + '?',
      takes: tryOn(c),
      kind: t('Out, to be tried'),
      icon: 'rocket',
      hue: 'teal',
      href: at('/changes/' + c.ref),
      images: c.before || c.after ? { before: c.before, after: c.after } : undefined,
      question: c.trial || c.title,
      asks: c.asks?.map((a) => a.text),
      context: c.title + (c.summary ? '. ' + c.summary : ''),
      // Of several things to try, each is answered on the page of the change.
      choices:
        (c.asks?.length ?? 0) > 1
          ? []
          : [
              {
                label: t('It works'),
                effect: t('Nothing is left to do.'),
                best: true,
                do: () => run(() => tried(c, { works: true }), t('Good. It is finished.')),
              },
            ],
      words:
        (c.asks?.length ?? 0) > 1
          ? undefined
          : {
              ask: t('Something is wrong'),
              do: (text) =>
                run(() => tried(c, { works: false, text }), t('It is in the feedback, for an agent to take up.')),
            },
      more: { name: t('What it does'), href: at('/changes/' + c.ref) },
    }),
    review: (c: Change): Turn => ({
      key: c.ref,
      takes: need(c, project) === 'try' ? tryOn(c) : need(c, project) === 'look' ? 'computer' : 'minute',
      ...(({
        try: { kind: t('To try'), icon: 'bell', hue: 'orange' },
        look: {
          kind: project.agentsMerge ? t('Code to check') : t('Pull request to read'),
          icon: 'git-pull-request',
          hue: 'green',
        },
      }[need(c, project) as string] ?? { kind: t('Built, say when it is out'), icon: 'rocket', hue: 'teal' }) as Look),
      asks: c.asks?.map((a) => a.text),
      href: at('/changes/' + c.ref),
      question: c.title,
      context: c.summary || c.gist,
      choices: [],
      by: c.work && { name: c.work.who, kind: 'agent', at: c.updated },
    }),
    held: (i: Input): Turn => ({
      key: i.ref,
      takes: 'minute',
      kind: t('From outside'),
      icon: 'inbox',
      hue: 'yellow',
      href: at('/inbox/' + i.ref),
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
    split: (i: Input): Turn => ({
      key: i.ref,
      takes: 'calm',
      kind: t('Divided, for your yes'),
      icon: 'list-checks',
      hue: 'orange',
      href: at('/inbox/' + i.ref),
      question: plain(i.text).title,
      context: reads(i.split!),
      choices: [],
      by: { name: i.split!.by, kind: 'agent', at: i.split!.at },
    }),
    answered: (i: Input): Turn => ({
      key: i.ref,
      takes: 'minute',
      ...((understood(i.notes)
        ? { kind: t('Is it understood?'), icon: 'circle-help', hue: 'orange' }
        : { kind: t('An answer for you'), icon: 'message-square', hue: 'cyan' }) as Look),
      href: at('/inbox/' + i.ref),
      question: plain(i.text).title,
      context: i.notes.at(-1)!.text,
      choices: [],
      by: { name: i.notes.at(-1)!.by, kind: 'agent', at: i.notes.at(-1)!.at },
    }),
    question: (f: Finding): Turn => ({
      key: f.ref,
      takes: 'minute',
      kind: t('A question'),
      icon: 'circle-help',
      hue: 'blue',
      href: at('/findings?at=' + f.ref),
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
  const button = (c: Choice, n: number) => (
    <Button
      key={c.label}
      variant={c.best || d.choices.length === 1 ? 'primary' : n === d.choices.length - 1 ? 'ghost' : 'secondary'}
      disabled={busy}
      data-tip={c.effect}
      onClick={() => answer(c.do)}
    >
      {c.label}
    </Button>
  )
  return (
    <div className="flex flex-wrap items-center gap-2">
      {d.page && (
        <a href={d.page.url} target="_blank" rel="noreferrer noopener" className="ui-btn ui-btn--primary ui-btn--md">
          <Icon name="external-link" />
          {d.page.label}
        </a>
      )}
      {!d.pick && d.choices.map(button)}
      {own && (
        <Button variant="secondary" onClick={() => setWords('')}>
          {own.ask}
        </Button>
      )}
      {more}
    </div>
  )
}

/** The pictures of the answers, each by the name of its answer. */
export const pictured = (all: { label: string; image?: number }[]) =>
  all.flatMap((o) => (o.image ? [{ id: o.image, name: o.label }] : []))

/** The options of a choice, one under the other: what each means, and its picture. */
function Options({ of: d }: { of: Turn }) {
  const pictures = pictured(d.choices)
  const { project, edit } = useHere()
  const [busy, setBusy] = useState(false)
  return (
    <ul>
      {d.choices.map((c) => (
        <li key={c.label} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-soft px-4 py-3">
          <div className="min-w-0 flex-1 basis-60">
            <p className="flex flex-wrap items-center gap-x-2 text-body font-semibold text-strong">
              {c.label}
              {c.best && <Label hue="green">{t('Recommended')}</Label>}
            </p>
            <p className="text-body text-muted">{c.effect}</p>
            {!!c.image && (
              <Enlarge
                all={pictures}
                at={pictures.findIndex((p) => p.id === c.image)}
                className="mt-2 block max-w-full"
              >
                <img
                  src={picture(project.slug, c.image)}
                  alt={t('A picture of “{answer}”', { answer: c.label })}
                  className="max-h-72 max-w-full rounded-card border border-default bg-sunken object-contain"
                />
              </Enlarge>
            )}
          </div>
          {edit && (
            <Button
              variant={c.best ? 'primary' : 'secondary'}
              disabled={busy}
              aria-label={t('Choose “{answer}”', { answer: c.label })}
              onClick={async () => {
                setBusy(true)
                await c.do()
                setBusy(false)
              }}
            >
              {t('Choose')}
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

const picture = (project: string, id: number) => `/api/v1/projects/${project}/images/${id}`

/** What something looks like now and after, one over the other. */
export function BeforeAfter({ before, after }: { before: number; after: number }) {
  const { project } = useHere()
  const [old, setOld] = useState(false)
  const both = [
    { id: before, name: t('Before') },
    { id: after, name: t('After') },
  ].filter((p) => p.id > 0)
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4">
      {before > 0 && after > 0 && (
        <div className="flex self-end rounded-control bg-sunken p-0.5 text-meta font-medium inset-ring inset-ring-(--ot-border)">
          {[true, false].map((x) => (
            <button
              key={String(x)}
              type="button"
              aria-pressed={old === x}
              onClick={() => setOld(x)}
              className={`rounded-chip px-3 py-1 ${old === x ? 'bg-raised text-strong' : 'text-muted hover:text-default'}`}
            >
              {x ? t('Before') : t('After')}
            </button>
          ))}
        </div>
      )}
      <Enlarge all={both} at={old || !after ? 0 : both.length - 1} className="block max-w-full">
        <img
          src={picture(project.slug, (old ? before : after) || before)}
          alt={old ? t('Before') : t('After')}
          className="max-h-80 max-w-full rounded-card border border-default object-contain"
        />
      </Enlarge>
    </div>
  )
}

/** Something to answer: what it is about, what is advised and why, and the answers. */
export function TurnCard({ turn: d, children }: { turn: Turn; children?: ReactNode }) {
  const { edit } = useHere()
  return (
    <Verdict
      hue={d.hue}
      title={d.question}
      said={
        <>
          {d.context && <p className="whitespace-pre-line text-default">{inline(d.context, true)}</p>}
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
            {d.by && (
              <span className="inline-flex items-center gap-1.5">
                <Who name={d.by.name} kind={d.by.kind} />
                <Ago at={d.by.at} />
              </span>
            )}
            {d.more && (
              <Link href={d.more.href} className="text-accent hover:underline">
                {d.more.name}
              </Link>
            )}
          </p>
        </>
      }
      checks={[
        (d.advice || d.reason) && {
          tone: 'good',
          title: d.advice ?? inline(d.reason!, true),
          said: d.advice && d.reason && inline(d.reason, true),
        },
      ]}
      foot={edit && (!d.pick || d.words) ? <Answers turn={d} /> : undefined}
    >
      {d.images && (
        <div className="border-t border-soft p-4">
          <BeforeAfter {...d.images} />
        </div>
      )}
      {children}
      {d.pick && <Options of={d} />}
    </Verdict>
  )
}

/** Who chose: a person, or a rule a person made. */
export const byRule = (d: Decision) => d.state === 'decided' && d.ruled && !d.undone
export function DecidedBy({ of: d }: { of: Decision }) {
  const { project } = useHere()
  if (!byRule(d)) return <Who name={d.decidedBy} kind="human" />
  return (
    <Link href={`/${project.slug}/rules`} className="inline-flex items-center gap-1.5 text-accent hover:underline">
      <Icon name="zap" size="xs" />
      {t('A rule of {name}', { name: d.decidedBy })}
    </Link>
  )
}

/** Choices that were made: what was asked, what was chosen, by whom and where. */
export function Decided({ all }: { all: Decision[] }) {
  const { project } = useHere()
  const where = useWhere()
  return (
    <ul>
      {all.map(local).map((d) => (
        <li key={d.ref} className="border-t border-soft px-4 py-2.5 first:border-0">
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
            {d.state === 'decided' && <DecidedBy of={d} />}
            {d.place &&
              !byRule(d) &&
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
export function Pictures({
  of,
  images,
  only,
}: {
  of: string
  images: Image[]
  /** Only to look at. */ only?: boolean
}) {
  const { project, edit: may } = useHere()
  const edit = may && !only
  const [kind, setKind] = useState<Image['kind']>()
  const base = `/projects/${project.slug}/images`
  const add = useAddPictures(of)
  const choose = (as: string, name: string, className: string) => (
    <label key={as} className={`cursor-pointer focus-within:outline-2 ${className}`}>
      {name}
      <input
        type="file"
        multiple
        accept={PICTURES.join(',')}
        className="sr-only"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = '' // the same one can be chosen again
          setKind(undefined)
          if (files.length) void add(files, as)
        }}
      />
    </label>
  )
  return (
    <div className="grid gap-3">
      {images.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {images.map((i, n) => (
            <figure key={i.id} className="group relative overflow-hidden rounded-card border border-default">
              <Enlarge
                all={images.map((x) => ({ id: x.id, name: x.label || t(KIND[x.kind]) }))}
                at={n}
                className="block w-full"
              >
                <img
                  src={`/api/v1${base}/${i.id}`}
                  alt={i.label || t(KIND[i.kind])}
                  loading="lazy"
                  className="max-h-96 w-full bg-sunken object-contain"
                />
              </Enlarge>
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
        <div className="flex flex-wrap items-center gap-2 text-body text-muted">
          <span className="flex min-w-0 gap-2">
            <Icon name="upload" className="mt-[3px]" />
            <span>
              <span className="pointer-coarse:hidden">{t('Drop pictures anywhere on this page, paste them, or')} </span>
              {choose('', t('choose files'), 'text-accent hover:underline')}
            </span>
          </span>
          {kind !== undefined &&
            (['before', 'after', 'variant'] as const).map((k) =>
              choose(k, t(KIND[k]), 'ui-btn ui-btn--ghost ui-btn--sm'),
            )}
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
