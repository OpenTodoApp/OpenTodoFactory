// What a requirement means for whoever uses the product: one card for each thing that happens, and what is different
// from now. The exact words of the spec are there on request.
import { useState, type ReactNode } from 'react'
import type { FeatureDelta, Scenario, TestState } from './api'
import { diff } from './diff'
import { many, t } from './i18n'
import { inline, Markdown } from './md'
import { OP, TEST } from './parts'
import { Chip } from './ui/Chip'
import { Icon } from './ui/Icon'

interface Step {
  word: string
  text: string
}
export interface Behaviour {
  name: string
  steps: Step[]
}

/** Takes the text of a requirement apart: its rules, and its scenarios. */
export function parse(text: string): { rules: string; behaviours: Behaviour[] } {
  const [rules, ...rest] = text.split(/^####\s+Scenario:\s*/m)
  return {
    rules: rules.trim(),
    behaviours: rest.map((part) => {
      const [name, ...lines] = part.split('\n')
      const steps: Step[] = []
      for (const line of lines) {
        const m = /^\s*[-*]\s+(?:\*\*)?(GIVEN|WHEN|THEN|AND|BUT)(?:\*\*)?:?\s+(.*)$/i.exec(line)
        if (m) steps.push({ word: m[1].toLowerCase(), text: m[2] })
        else if (line.trim() && steps.length) steps.at(-1)!.text += ' ' + line.trim().replace(/^[-*]\s+/, '')
        else if (line.trim()) steps.push({ word: '', text: line.trim() })
      }
      return { name: name.trim(), steps }
    }),
  }
}

export const sentences = (text: string) =>
  text
    .split('\n')
    .flatMap((l) => l.replace(/^\s*[-*]\s+/, '').split(/(?<=[.!?])\s+(?=[A-Z“"`(])/))
    .filter((s) => s.trim())

const parts = (s: string) => s.match(/`[^`]*`|[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? []

/** How much two sentences have in common, from 0 to 1. */
function alike(a: string, b: string): number {
  const x = new Set(parts(a).filter((w) => w.trim()))
  const y = new Set(parts(b).filter((w) => w.trim()))
  return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size, 1)
}

/** The new sentence, with what is new in it marked. */
function Marked({ before, after }: { before: string; after: string }) {
  const out: { fresh: boolean; text: string }[] = []
  for (const d of diff(parts(before), parts(after))) {
    if (d.op === '-') continue
    const last = out.at(-1)
    if (last && (last.fresh === (d.op === '+') || !d.text.trim())) last.text += d.text
    else out.push({ fresh: d.op === '+', text: d.text })
  }
  return out.map((p, n) =>
    p.fresh ? (
      <mark key={n} className="rounded-chip bg-success-soft px-0.5 text-on-success-soft">
        {inline(p.text)}
      </mark>
    ) : (
      <span key={n}>{inline(p.text)}</span>
    ),
  )
}

const WORD: Record<string, string> = { given: 'Given', when: 'When', then: 'Then', and: 'And', but: 'But', '': '' }

function Steps({ of, was, quiet }: { of: Step[]; was?: Step[]; quiet?: boolean }) {
  return (
    <dl className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-body">
      {of.map((s, n) => {
        const old = was?.[n]?.word === s.word ? was[n].text : undefined
        return (
          <div key={n} className="contents">
            <dt className="text-muted">{t(WORD[s.word] ?? '')}</dt>
            <dd className={`wrap-anywhere ${quiet ? 'text-muted' : 'text-default'}`}>
              {was && old !== s.text ? <Marked before={old ?? ''} after={s.text} /> : inline(s.text)}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

const same = (a: Step[], b: Step[]) => JSON.stringify(a) === JSON.stringify(b)

function BehaviourCard({
  b,
  was,
  mark,
  state,
}: {
  b: Behaviour
  was?: Behaviour
  mark?: 'new' | 'changed' | 'gone'
  state?: TestState
}) {
  return (
    <li className="rounded-card border border-default bg-surface p-4">
      <div className="flex items-start gap-3">
        <h4 className={`min-w-0 flex-1 text-h3 wrap-anywhere ${mark === 'gone' ? 'text-muted' : 'text-strong'}`}>
          {b.name}
        </h4>
        {mark && (
          <Chip hue={{ new: 'green', changed: 'blue', gone: 'red' }[mark] as 'green'}>
            {t({ new: 'New', changed: 'Changes', gone: 'Goes away' }[mark])}
          </Chip>
        )}
      </div>
      {was ? (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <p className="mb-1.5 text-meta font-medium text-muted">{t('Today')}</p>
            <Steps of={was.steps} quiet />
          </div>
          <div className="border-default max-md:border-t max-md:pt-3 md:border-s md:ps-4">
            <p className="mb-1.5 text-meta font-medium text-accent">{t('After')}</p>
            <Steps of={b.steps} was={was.steps} />
          </div>
        </div>
      ) : (
        <div className="mt-2.5">
          <Steps of={b.steps} quiet={mark === 'gone'} />
        </div>
      )}
      {!!state && (
        <p className="mt-3 flex items-center gap-1.5 text-meta text-muted">
          <span aria-hidden="true" className={`size-2 rounded-full ${TEST[state].dot}`} />
          {t(TEST[state].name)}
        </p>
      )}
    </li>
  )
}

function More({ closed, open, children }: { closed: string; open: string; children: ReactNode }) {
  const [on, setOn] = useState(false)
  return (
    <div>
      <button
        type="button"
        aria-expanded={on}
        className="inline-flex min-h-8 items-center gap-1.5 text-body text-muted hover:text-default"
        onClick={() => setOn(!on)}
      >
        <Icon name="chevron-right" size="xs" className={`transition-transform ${on ? 'rotate-90' : ''}`} />
        {on ? open : closed}
      </button>
      {on && <div className="mt-2">{children}</div>}
    </div>
  )
}

const FEW = 4

/** The scenarios of a requirement as it is built. */
export function Behaviours({ text, scenarios }: { text: string; scenarios: Scenario[] }) {
  const { rules, behaviours } = parse(text)
  const [first, ...others] = sentences(rules)
  return (
    <div className="grid gap-3">
      <p className="text-prose text-default wrap-anywhere">{inline(first ?? '')}</p>
      {others.length > 0 && (
        <More closed={many('One more rule|{n} more rules', others.length)} open={t('The rules')}>
          <Rules all={others.map((s) => ({ text: s }))} />
        </More>
      )}
      <Few>
        {behaviours.map((b, n) => (
          <BehaviourCard key={n} b={b} state={scenarios.find((s) => s.name === b.name)?.state} />
        ))}
      </Few>
    </div>
  )
}

function Few({ children }: { children: ReactNode[] }) {
  const [all, setAll] = useState(false)
  if (!children.length) return null
  const cut = children.length > FEW + 1 && !all
  return (
    <>
      <ul className="grid gap-2.5">{cut ? children.slice(0, FEW) : children}</ul>
      {cut && (
        <button
          type="button"
          className="ui-btn ui-btn--link justify-self-start text-body"
          onClick={() => setAll(true)}
        >
          {t('Show all {n}', { n: children.length })}
        </button>
      )}
    </>
  )
}

function Rules({ all }: { all: { text: string; was?: string; mark?: 'new' | 'gone' }[] }) {
  return (
    <ul className="grid gap-2.5">
      {all.map((r, n) => (
        <li key={n} className="flex gap-2.5 text-body wrap-anywhere">
          <span
            aria-hidden="true"
            className={`mt-2 size-1.5 shrink-0 rounded-full ${r.mark === 'gone' ? 'bg-danger' : r.mark || r.was ? 'bg-success' : 'bg-stat-rest'}`}
          />
          <span className={r.mark === 'gone' ? 'text-muted line-through' : 'text-default'}>
            {r.was ? <Marked before={r.was} after={r.text} /> : inline(r.text)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The rules that are not the same any more, each new one beside the old one it takes the place of. */
export function changedRules(before: string, after: string) {
  const gone: string[] = []
  const fresh: { text: string; was?: string; mark?: 'new' | 'gone' }[] = []
  for (const d of diff(sentences(before), sentences(after))) {
    if (d.op === '-') gone.push(d.text)
    if (d.op === '+') fresh.push({ text: d.text, mark: 'new' })
  }
  for (const f of fresh) {
    const best = gone.toSorted((a, b) => alike(b, f.text) - alike(a, f.text))[0]
    if (best === undefined || alike(best, f.text) < 0.5) continue
    f.was = best
    f.mark = undefined
    gone.splice(gone.indexOf(best), 1)
  }
  return [...fresh, ...gone.map((text) => ({ text, mark: 'gone' as const }))]
}

/** What a change does to one requirement. */
export function DeltaView({ d, feature }: { d: FeatureDelta; feature?: ReactNode }) {
  const now = parse(d.text ?? '')
  const old = d.op === 'modify' && d.before ? parse(d.before) : undefined
  const state = (name: string) => d.scenarios.find((s) => s.name === name)?.state
  const rules = old ? changedRules(old.rules, now.rules) : []
  const was = (b: Behaviour) => old?.behaviours.find((o) => o.name === b.name)
  const fresh = now.behaviours.filter((b) => !was(b))
  const changed = now.behaviours.filter((b) => was(b) && !same(was(b)!.steps, b.steps))
  const kept = now.behaviours.filter((b) => was(b) && same(was(b)!.steps, b.steps))
  const gone = old?.behaviours.filter((o) => !now.behaviours.some((b) => b.name === o.name)) ?? []
  const lead = sentences(now.rules)
  return (
    <section className="grid grid-cols-1 gap-3">
      <header>
        <p className="flex items-center gap-2 text-meta text-muted">
          <span data-hue={OP[d.op].hue} className="text-hue">
            {t(OP[d.op].name)}
          </span>
          {feature}
        </p>
        <h3 className="mt-0.5 text-title text-strong wrap-anywhere">
          {d.name}
          {d.newName && ` → ${d.newName}`}
        </h3>
      </header>
      {d.op === 'remove' && d.text && <Markdown small>{d.text}</Markdown>}
      {d.op === 'add' && lead[0] && <p className="text-prose text-default wrap-anywhere">{inline(lead[0])}</p>}
      {(d.op === 'add' || d.op === 'modify') && (
        <>
          <Few>
            {[
              ...changed.map((b) => (
                <BehaviourCard key={b.name} b={b} was={was(b)} mark="changed" state={state(b.name)} />
              )),
              ...fresh.map((b) => (
                <BehaviourCard key={b.name} b={b} mark={old ? 'new' : undefined} state={state(b.name)} />
              )),
              ...gone.map((b) => <BehaviourCard key={b.name} b={b} mark="gone" />),
            ]}
          </Few>
          <div className="grid">
            {rules.length > 0 && (
              <More
                closed={many('One rule changes|{n} rules change', rules.length)}
                open={many('One rule changes|{n} rules change', rules.length)}
              >
                <Rules all={rules} />
              </More>
            )}
            {kept.length > 0 && (
              <More
                closed={many('One behaviour stays as it is|{n} behaviours stay as they are', kept.length)}
                open={many('One behaviour stays as it is|{n} behaviours stay as they are', kept.length)}
              >
                <ul className="grid gap-2.5">
                  {kept.map((b) => (
                    <BehaviourCard key={b.name} b={b} state={state(b.name)} />
                  ))}
                </ul>
              </More>
            )}
            <More closed={t('The exact text')} open={t('The exact text')}>
              <Markdown small>{d.text ?? ''}</Markdown>
            </More>
          </div>
        </>
      )}
    </section>
  )
}
