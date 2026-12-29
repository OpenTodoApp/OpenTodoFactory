// A rule is a sentence, and its words are the choices. Offered after an answer; its page has them all.
import { useState } from 'react'
import { ask, useData, type Decision, type Preview, type Rule, type Rules } from './api'
import { many, t } from './i18n'
import { run, useHere } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

type Kind = Rule['kind']
type Slot = 'from' | 'answer'

const WHEN: Record<Kind, string> = {
  solved: 'a report is solved already',
  look: 'something people see changes',
  merge: 'the checks of a change pass',
}
const FROM: Record<string, string> = { anyone: 'from anyone', trusted: 'only from people you trust' }
export const ANSWERS: Record<Kind, Record<string, string>> = {
  solved: { close: 'post the reply and close the issue', open: 'post the reply and leave the issue open' },
  look: { designs: 'show me designs first', build: 'build it without designs' },
  merge: { merge: 'merge it without asking' },
}
/** What cannot be made undone. */
export const STAYS: Record<Kind, string> = {
  solved: 'A reply that is posted stays readable on GitHub. If your answer is another, an agent reopens the issue.',
  look: 'What is built already stays until you answer.',
  merge: 'What is not merged yet waits for you. What is merged stays in until you answer.',
}

export const useRules = () => {
  const { project } = useHere()
  return useData<Rules>(`/projects/${project.slug}/rules`)
}
export function useSetRule() {
  const { project } = useHere()
  return (r: Pick<Rule, 'kind' | 'answer' | 'from' | 'on' | 'made'>, said: string) =>
    run(() => ask('PUT', `/projects/${project.slug}/rules/${r.kind}`, r), said)
}

/** The rule as a sentence. With `set`, the words that can be chosen are pressed to change them. */
export function Sentence({ of: r, set }: { of: Rule; set?: (r: Rule) => void }) {
  const [on, setOn] = useState<Slot>()
  const words = { from: r.kind === 'solved' ? FROM : {}, answer: ANSWERS[r.kind] }
  const word = (k: Slot) =>
    set && Object.keys(words[k]).length > 1 ? (
      <button
        type="button"
        aria-expanded={on === k}
        onClick={() => setOn(on === k ? undefined : k)}
        className={`border-b-2 border-dotted border-accent text-start font-semibold text-strong ${on === k ? 'bg-accent-soft' : 'hover:bg-hover'}`}
      >
        {t(words[k][r[k]])}
      </button>
    ) : (
      <span className="font-semibold text-strong">{t(words[k][r[k]])}</span>
    )
  return (
    <>
      <p className={`text-default ${set ? 'text-title leading-8 font-normal' : 'text-prose'}`}>
        {t('When')} <span className="font-semibold text-strong">{t(WHEN[r.kind])}</span>
        {r.kind === 'solved' && <>, {word('from')}</>}, {word('answer')}.
      </p>
      {set && on && (
        <div
          role="radiogroup"
          aria-label={t('Choose the words')}
          className="mt-2 grid rounded-card border border-default bg-pop p-1"
        >
          {Object.entries(words[on]).map(([id, name]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={r[on] === id}
              onClick={() => (set({ ...r, [on]: id }), setOn(undefined))}
              className="flex min-h-9 items-center gap-2 rounded-control px-2.5 text-start text-body hover:bg-hover"
            >
              <span className="w-4 shrink-0 text-accent">{r[on] === id && <Icon name="check" />}</span>
              {t(name)}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

/** The questions of the last days that a rule would have answered. */
const saved = (r: Rule, asked: Preview[]) =>
  asked.filter((p) => p.answers.includes(r.answer) && (r.from !== 'trusted' || p.trusted))

/** A rule before it is on: its sentence to change, what it would have saved, and the button that switches it on. */
export function Draft({ of, asked, close }: { of: Rule; asked: Preview[]; close: () => void }) {
  const [r, setR] = useState(of)
  const [busy, setBusy] = useState(false)
  const set = useSetRule()
  const got = saved(r, asked)
  return (
    <section aria-label={t('New rule')} className="panel p-4">
      <Sentence of={r} set={setR} />
      <p className="mt-3 text-meta text-muted">
        {got.length
          ? many(
              'In the last 7 days it would have saved you one question: {refs}.|In the last 7 days it would have saved you {n} questions: {refs}.',
              got.length,
              { refs: got.map((p) => p.about).join(', ') },
            )
          : t('In the last 7 days it would have saved you no question.')}
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {t('Cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await set({ ...r, on: true }, t('The rule is on. You are not asked this any more.'))
            setBusy(false)
          }}
        >
          {t('Switch the rule on')}
        </Button>
      </div>
    </section>
  )
}

/** After an answer: always like this? Only for a kind that rules can cover, and for who may make one. */
export function Offer({ of: d }: { of: Decision }) {
  const { project } = useHere()
  const { data } = useRules()
  const [step, setStep] = useState<'ask' | 'draft' | 'no'>('ask')
  const kind = d.kind as Kind
  if (!data || project.role !== 'admin' || d.state !== 'decided' || d.ruled || !ANSWERS[kind]?.[d.chosen]) return null
  if (data.rules.some((r) => r.kind === kind && r.on))
    return step === 'draft' ? (
      <p className="flex flex-wrap items-center gap-2 text-body text-muted">
        <Icon name="check" className="text-success" />
        {t('The rule is on.')}
        <Link href={`/${project.slug}/rules`} className="text-accent hover:underline">
          {t('See it')}
        </Link>
      </p>
    ) : null
  if (step === 'no') return null
  const asked = data.asked[kind] ?? []
  if (step === 'draft') {
    const trusted = asked.find((p) => p.ref === d.ref)?.trusted
    const from = kind === 'solved' ? (trusted ? 'trusted' : 'anyone') : ''
    return (
      <Draft
        of={{ kind, answer: d.chosen, from, on: true, by: '', made: d.ref, at: 0, decided: [] }}
        asked={asked}
        close={() => setStep('ask')}
      />
    )
  }
  return (
    <div className="panel flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-body">
      <Icon name="zap" className="text-accent" />
      <span className="min-w-40 flex-1 text-strong">{t('Always answer like this?')}</span>
      <span className="flex gap-1">
        <Button variant="ghost" onClick={() => setStep('no')}>
          {t('No')}
        </Button>
        <Button onClick={() => setStep('draft')}>{t('Make a rule of it')}</Button>
      </span>
    </div>
  )
}

const MERGED = /^A rule let agents merge “(.*)”\. Shall it stay in\?$/
/** What the server itself asks, in the language of the person. */
export function local(d: Decision): Decision {
  if (d.kind !== 'merge' || !(d.ruled || d.undone)) return d
  const title = MERGED.exec(d.question)?.[1]
  const words: Record<string, string> = {
    'Merge it': t('Merge it'),
    'Leave it in': t('Leave it in'),
    'The change stays as it is.': t('The change stays as it is.'),
    'Take it out again': t('Take it out again'),
    'An agent takes the change back out, with a pull request.': t(
      'An agent takes the change back out, with a pull request.',
    ),
  }
  return {
    ...d,
    question: title ? t('A rule let agents merge “{title}”. Shall it stay in?', { title }) : d.question,
    answer: words[d.answer] ?? d.answer,
    options: d.options.map((o) => ({ ...o, label: words[o.label] ?? o.label, effect: words[o.effect] ?? o.effect })),
  }
}
