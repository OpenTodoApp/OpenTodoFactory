// A rule is a sentence, and its words are the choices. Offered after an answer; its page has them all.
import { useState } from 'react'
import { ask, useData, type Decision, type Exception, type Preview, type Rule, type Rules } from './api'
import { many, t } from './i18n'
import { Ago, run, useHere } from './parts'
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
export const EXCEPT: Record<Exception, string> = {
  again: 'whoever wrote it said once that it still happens',
  data: 'it speaks of something that is lost',
  ours: 'it is from people you trust',
}
/** What cannot be made undone. */
export const STAYS: Record<Kind, string> = {
  solved: 'A reply that is posted stays readable on GitHub. If your answer is another, an agent reopens the issue.',
  look: 'What is built already stays until you answer.',
  merge: 'After “Undo it” you choose: it stays in, or an agent takes it out again.',
}

export const useRules = () => {
  const { project } = useHere()
  return useData<Rules>(`/projects/${project.slug}/rules`)
}
export function useSetRule() {
  const { project } = useHere()
  return (r: Pick<Rule, 'kind' | 'answer' | 'from' | 'except' | 'on' | 'made'>, said: string) =>
    run(() => ask('PUT', `/projects/${project.slug}/rules/${r.kind}`, r), said)
}

/** The rule as a sentence. With `set`, the words that can be chosen are pressed to change them. */
export function Sentence({
  of: r,
  set,
  large,
  small,
}: {
  of: Rule
  set?: (r: Rule) => void
  large?: boolean
  /** Also where its words can be chosen. */
  small?: boolean
}) {
  const [on, setOn] = useState<Slot>()
  const words = { from: r.kind === 'solved' ? FROM : {}, answer: ANSWERS[r.kind] }
  const word = (k: Slot) =>
    set && Object.keys(words[k]).length > 1 ? (
      // No <button>: that is one box, which breaks a sentence apart where its line ends.
      <span
        role="button"
        tabIndex={0}
        aria-expanded={on === k}
        onClick={() => setOn(on === k ? undefined : k)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          setOn(on === k ? undefined : k)
        }}
        className={`cursor-pointer rounded-sm font-semibold text-strong underline decoration-accent decoration-dotted decoration-2 underline-offset-[0.3em] ${on === k ? 'bg-accent-soft' : 'hover:bg-hover'}`}
      >
        {t(words[k][r[k]])}
      </span>
    ) : (
      <span className="font-semibold text-strong">{t(words[k][r[k]])}</span>
    )
  return (
    <>
      <p
        className={`text-default ${large ? 'text-title leading-snug font-normal' : set && !small ? 'text-title leading-8 font-normal' : small ? 'text-prose leading-7' : 'text-prose'}`}
      >
        {t('When')} <span className="font-semibold text-strong">{t(WHEN[r.kind])}</span>
        {r.kind === 'solved' && <>, {word('from')}</>}
        {r.except.map((x, n) => (
          <span key={x}>
            {n ? ' ' + t('or') : ', ' + t('except when')}{' '}
            <span className="font-semibold text-strong">{t(EXCEPT[x])}</span>
          </span>
        ))}
        , {word('answer')}.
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
              onClick={() => {
                const next = { ...r, [on]: id }
                set({ ...next, except: next.except.filter((x) => x !== 'ours' || next.from !== 'trusted') })
                setOn(undefined)
              }}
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
export const saved = (r: Rule, asked: Preview[]) =>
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

/** A rule that is changed: its words, its exceptions, and what each of its decisions would be with them. */
export function Change({ of, add = [], close }: { of: Rule; add?: Exception[]; close: () => void }) {
  const [r, setR] = useState<Rule>({ ...of, except: [...new Set([...of.except, ...add])] })
  const [busy, setBusy] = useState(false)
  const set = useSetRule()
  const back = (d: Decision) => r.except.some((x) => of.spared[x]?.includes(d.ref))
  const all = [...of.decided].sort((a, b) => Number(back(b)) - Number(back(a)))
  const can = (Object.keys(EXCEPT) as Exception[]).filter((x) => x !== 'ours' || r.from !== 'trusted')
  return (
    <section aria-label={t('Change the rule')} className="panel p-4">
      <Sentence of={r} set={setR} />
      {r.kind === 'solved' && (
        <>
          <h3 className="mt-4 mb-2 text-meta font-semibold text-muted">{t('Ask me all the same when')}</h3>
          <div className="flex flex-wrap gap-2">
            {can.map((x) => {
              const on = r.except.includes(x)
              return (
                <button
                  key={x}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setR({ ...r, except: on ? r.except.filter((y) => y !== x) : [...r.except, x] })}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-start text-body ${on ? 'border-accent text-strong' : 'border-default text-muted hover:bg-hover'}`}
                >
                  {on && <Icon name="check" size="xs" className="text-accent" />}
                  {t(EXCEPT[x])}
                </button>
              )
            })}
          </div>
          {all.length > 0 && (
            <>
              <h3 className="mt-4 mb-1 text-meta font-semibold text-muted">
                {t('What it decided would be, with this rule')}
              </h3>
              <ul className="divide-y divide-(--ot-border-soft)">
                {all.slice(0, 8).map((d) => (
                  <li key={d.ref} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-body">
                    <Icon
                      name={back(d) ? 'bell' : 'zap'}
                      size="xs"
                      className={back(d) ? 'text-warning' : 'text-muted'}
                    />
                    <span className="min-w-40 flex-1 text-default wrap-anywhere">{local(d).question}</span>
                    <span className="text-meta text-muted">
                      {back(d) ? t('comes to you') : t('stays with the rule')}
                    </span>
                  </li>
                ))}
              </ul>
              {all.length > 8 && (
                <p className="text-meta text-muted">
                  {many('And one more, {back} of all to you.|And {n} more, {back} of all to you.', all.length - 8, {
                    back: all.filter(back).length,
                  })}
                </p>
              )}
            </>
          )}
        </>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {t('Cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const done = await set(r, t('The rule is changed.'))
            setBusy(false)
            if (done !== undefined) close()
          }}
        >
          {t('Change the rule')}
        </Button>
      </div>
    </section>
  )
}

/** What brought a decision of a rule back: what the rule did and what whoever reported it replied, and the way to correct it. */
export function CameBack({ of: d }: { of: Decision }) {
  const { project } = useHere()
  const { data } = useRules()
  const [open, setOpen] = useState(false)
  if (!d.reply) return null
  const rule = data?.rules.find((r) => r.kind === d.kind)
  return (
    <div className="mt-6 grid gap-3">
      <ul className="panel divide-y divide-(--ot-border-soft)">
        <li className="flex gap-3 px-4 py-3">
          <Icon name="zap" className="mt-1 shrink-0 text-muted" />
          <p className="min-w-0 flex-1 text-prose text-default wrap-anywhere">
            {t('Your rule answered: “{answer}”.', { answer: d.reply.did })}
          </p>
          <span className="text-meta text-muted">
            <Ago at={d.reply.then} />
          </span>
        </li>
        <li className="flex gap-3 px-4 py-3">
          <Icon name="message-square" className="mt-1 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="text-prose whitespace-pre-line text-default wrap-anywhere">{d.reply.text}</p>
            <a
              href={d.reply.url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-meta text-accent hover:underline"
            >
              {t('@{name}, who reported it, on GitHub', { name: d.reply.by })}
            </a>
          </div>
          <span className="text-meta text-muted">
            <Ago at={d.reply.at} />
          </span>
        </li>
      </ul>
      {rule &&
        project.role === 'admin' &&
        (open ? (
          <Change of={rule} add={['again']} close={() => setOpen(false)} />
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-body text-muted">
            <span>{t('Was the rule wrong here?')}</span>
            <Button size="sm" onClick={() => setOpen(true)}>
              {t('Add an exception')}
            </Button>
          </div>
        ))}
    </div>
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
        of={{ kind, answer: d.chosen, from, on: true, by: '', made: d.ref, at: 0, except: [], decided: [], spared: {} }}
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
const REPLIED = /^A rule answered “(.*)”, and whoever reported it replied\. Look into it again\?$/
/** What the server itself asks, in the language of the person. */
export function local(d: Decision): Decision {
  if (d.step) {
    const [, how, more] = /^(Done|Not now|Rejected)(?:\. ([\s\S]+))?$/.exec(d.answer) ?? []
    return {
      ...d,
      answer: how ? t(how) + (more ? '. ' + more : '') : d.answer,
      options: d.options.map((o) => ({ ...o, label: t(o.label) })),
    }
  }
  if (!d.reply && (d.kind !== 'merge' || !(d.ruled || d.undone))) return d
  const title = MERGED.exec(d.question)?.[1]
  const replied = REPLIED.exec(d.question)?.[1]
  const words: Record<string, string> = {
    'Look into it again': t('Look into it again'),
    'An agent opens the issue again if it is closed, and finds out what still happens.': t(
      'An agent opens the issue again if it is closed, and finds out what still happens.',
    ),
    'Leave it as it is': t('Leave it as it is'),
    'What the rule did stays.': t('What the rule did stays.'),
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
    question: title
      ? t('A rule let agents merge “{title}”. Shall it stay in?', { title })
      : replied
        ? t('A rule answered “{title}”, and whoever reported it replied. Look into it again?', { title: replied })
        : d.question,
    answer: words[d.answer] ?? d.answer,
    options: d.options.map((o) => ({ ...o, label: words[o.label] ?? o.label, effect: words[o.effect] ?? o.effect })),
  }
}
