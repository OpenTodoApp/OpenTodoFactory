// What a requirement means for whoever uses the product: one card for each thing that happens, and what is different
// from now. The exact words of the spec are there on request.
import { useState, type ReactNode } from 'react'
import type { FeatureDelta, FullChange, Scenario, TestState } from './api'
import { diff } from './diff'
import { many, t } from './i18n'
import { inline, Markdown } from './md'
import { OP, TEST } from './parts'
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

/** The words of a norm, as people write them: a spec shouts its shalls, a page need not. */
const calm = (s: string) => s.replace(/\b(?:SHALL|MUST|SHOULD|MAY)(?: NOT)?\b/g, (w) => w.toLowerCase())

export const sentences = (text: string) =>
  calm(text)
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
        {inline(p.text, true)}
      </mark>
    ) : (
      <span key={n}>{inline(p.text, true)}</span>
    ),
  )
}

const capital = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())

/** What has to happen, and what happens then. */
function halves(b: Behaviour): { when: string[]; then: string[] } {
  const at = b.steps.findIndex((s) => s.word === 'then')
  const cut = at < 0 ? 0 : at
  const say = (all: Step[]) => all.map((s) => capital(calm(s.text)))
  return { when: say(b.steps.slice(0, cut)), then: say(b.steps.slice(cut)) }
}

type Mark = 'new' | 'changed' | 'gone'
const MARK: Record<Mark, { name: string; tone: string }> = {
  new: { name: 'New', tone: 'text-accent' },
  changed: { name: 'Changes', tone: 'text-info' },
  gone: { name: 'Goes away', tone: 'text-danger' },
}

function Side({ of, was, quiet }: { of: Behaviour; was?: Behaviour; quiet?: boolean }) {
  const h = halves(of)
  const old = was && halves(was)
  const line = (now: string, before?: string) =>
    before !== undefined && before !== now ? <Marked before={before} after={now} /> : inline(now, true)
  return (
    <div className="grid gap-2.5">
      {h.when.length > 0 && (
        <div className="grid gap-1 text-body text-muted wrap-anywhere">
          {h.when.map((x, n) => (
            <p key={n}>{line(x, old && (old.when[n] ?? ''))}</p>
          ))}
        </div>
      )}
      <div className={`grid gap-1 text-prose wrap-anywhere ${quiet ? 'text-muted' : 'text-default'}`}>
        {h.then.map((x, n) => (
          <p key={n} className="flex gap-2.5">
            <Icon name="arrow-right" className={`mt-1 ${quiet ? 'text-faint' : 'text-accent'}`} />
            <span className="min-w-0">{line(x, old && (old.then[n] ?? ''))}</span>
          </p>
        ))}
      </div>
    </div>
  )
}

function BehaviourCard({
  b,
  was,
  mark,
  state,
  wide,
}: {
  b: Behaviour
  was?: Behaviour
  mark?: Mark
  state?: TestState
  wide?: boolean
}) {
  return (
    <li className={`panel flex flex-col overflow-hidden ${was || wide ? 'md:col-span-2' : 'md:only:col-span-2'}`}>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3.5">
        <h4 className={`min-w-0 flex-1 text-title wrap-anywhere ${mark === 'gone' ? 'text-muted' : 'text-strong'}`}>
          {b.name}
        </h4>
        {mark && <span className={`shrink-0 text-meta font-semibold ${MARK[mark].tone}`}>{t(MARK[mark].name)}</span>}
      </div>
      {was ? (
        <div className="grid flex-1 border-t border-soft md:grid-cols-2">
          <div className="bg-sunken px-5 py-4">
            <p className="mb-2.5 text-meta font-semibold text-muted">{t('Before')}</p>
            <Side of={was} quiet />
          </div>
          <div className="border-soft px-5 py-4 max-md:border-t md:border-s">
            <p className="mb-2.5 text-meta font-semibold text-accent">{t('After')}</p>
            <Side of={b} was={was} />
          </div>
        </div>
      ) : (
        <div className="flex-1 border-t border-soft bg-sunken px-5 py-4">
          <Side of={b} quiet={mark === 'gone'} />
        </div>
      )}
      {!!state && (
        <p className="flex items-center gap-2 border-t border-soft px-5 py-2.5 text-meta text-muted">
          <span aria-hidden="true" className={`size-2 rounded-full ${TEST[state].dot}`} />
          {t(TEST[state].name)}
        </p>
      )}
    </li>
  )
}

function More({ name, children }: { name: string; children: ReactNode }) {
  const [on, setOn] = useState(false)
  return (
    <div>
      <button
        type="button"
        aria-expanded={on}
        className="inline-flex min-h-9 items-center gap-2 text-body text-muted hover:text-default"
        onClick={() => setOn(!on)}
      >
        <Icon name="chevron-right" size="xs" className={`transition-transform ${on ? 'rotate-90' : ''}`} />
        {name}
      </button>
      {on && <div className="mt-2 mb-4">{children}</div>}
    </div>
  )
}

const FEW = 4

function Few({ children }: { children: ReactNode[] }) {
  const [all, setAll] = useState(false)
  if (!children.length) return null
  const cut = children.length > FEW + 1 && !all
  return (
    <>
      <ul className="grid gap-4 md:grid-cols-2">{cut ? children.slice(0, FEW) : children}</ul>
      {cut && (
        <button
          type="button"
          className="ui-btn ui-btn--secondary ui-btn--sm justify-self-start"
          onClick={() => setAll(true)}
        >
          {t('Show all {n}', { n: children.length })}
        </button>
      )}
    </>
  )
}

/** A requirement as it is built, by what happens. */
export function Behaviours({ text, scenarios }: { text: string; scenarios: Scenario[] }) {
  const { rules, behaviours } = parse(text)
  const [first, ...others] = sentences(rules)
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="max-w-3xl text-prose text-default wrap-anywhere">{inline(first ?? '', true)}</p>
      <Few>
        {behaviours.map((b, n) => (
          <BehaviourCard key={n} b={b} state={scenarios.find((s) => s.name === b.name)?.state} />
        ))}
      </Few>
      {others.length > 0 && (
        <More name={many('One more rule|{n} more rules', others.length)}>
          <Rules all={others.map((s) => ({ text: s }))} />
        </More>
      )}
    </div>
  )
}

interface Rule {
  text: string
  was?: string
  mark?: 'new' | 'gone'
}

function Rules({ all }: { all: Rule[] }) {
  return (
    <ul className="grid max-w-3xl gap-2.5">
      {all.map((r, n) => (
        <li key={n} className="flex gap-3 text-body wrap-anywhere">
          <span
            aria-hidden="true"
            className={`mt-2 size-1.5 shrink-0 rounded-full ${r.mark === 'gone' ? 'bg-danger' : r.mark || r.was ? 'bg-success' : 'bg-stat-rest'}`}
          />
          <span className={r.mark === 'gone' ? 'text-muted line-through' : 'text-default'}>
            {r.was ? <Marked before={r.was} after={r.text} /> : inline(r.text, true)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The rules that are not the same any more, each new one beside the old one it takes the place of. */
export function changedRules(before: string, after: string): Rule[] {
  const gone: string[] = []
  const fresh: Rule[] = []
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

/** What a delta does to the scenarios of its requirement. */
function compare(d: FeatureDelta) {
  const now = parse(d.text ?? '')
  const old = d.op === 'modify' && d.before ? parse(d.before) : undefined
  const was = (b: Behaviour) => old?.behaviours.find((o) => o.name === b.name)
  const same = (b: Behaviour) => JSON.stringify(was(b)?.steps) === JSON.stringify(b.steps)
  return {
    now,
    old,
    changed: now.behaviours.filter((b) => was(b) && !same(b)).map((b) => ({ b, was: was(b)! })),
    fresh: now.behaviours.filter((b) => !was(b)),
    kept: now.behaviours.filter((b) => was(b) && same(b)),
    gone: old?.behaviours.filter((o) => !now.behaviours.some((b) => b.name === o.name)) ?? [],
  }
}

/** The first things someone would notice, small, for where a change has no picture. */
export function Glimpse({ c }: { c: FullChange }) {
  const all = c.requirements.flatMap((d) => {
    const x = compare(d)
    return [...x.fresh, ...x.changed.map((y) => y.b)]
  })
  if (!all.length) return null
  return (
    <ul className="grid w-full max-w-md gap-3">
      {all.slice(0, 2).map((b, n) => {
        const h = halves(b)
        return (
          <li key={n} className="panel bg-(--ot-sheet) px-4 py-3.5">
            <p className="line-clamp-2 text-body text-muted">{inline(h.when[0] ?? b.name, true)}</p>
            <p className="mt-1.5 flex gap-2.5 text-body font-medium text-strong">
              <Icon name="arrow-right" className="mt-0.5 text-accent" />
              <span className="line-clamp-3 min-w-0">{inline(h.then[0] ?? '', true)}</span>
            </p>
          </li>
        )
      })}
      {all.length > 2 && (
        <li className="text-center text-meta text-muted">
          {many('and one more behaviour|and {n} more behaviours', all.length - 2)}
        </li>
      )}
    </ul>
  )
}

/** What a change does to one requirement. */
export function DeltaView({ d, feature, title = true }: { d: FeatureDelta; feature?: ReactNode; title?: boolean }) {
  const { now, old, changed, fresh, kept, gone } = compare(d)
  const state = (name: string) => d.scenarios.find((s) => s.name === name)?.state
  const rules = old ? changedRules(old.rules, now.rules) : []
  const lead = sentences(now.rules)
  // The last of an odd number takes the whole row, so that no hole is left beside it.
  const small = fresh.length + gone.length
  const alone = (n: number) => small % 2 === 1 && n === small - 1 && small + changed.length <= FEW + 1
  return (
    <section className="grid grid-cols-1 gap-4">
      {title && (
        <header>
          <p className="flex items-center gap-2 text-meta text-muted">
            <span data-hue={OP[d.op].hue} className="font-semibold text-hue">
              {t(OP[d.op].name)}
            </span>
            {feature}
          </p>
          <h3 className="mt-0.5 text-title text-strong wrap-anywhere">
            {d.name}
            {d.newName && ` → ${d.newName}`}
          </h3>
        </header>
      )}
      {d.op === 'remove' && d.text && <Markdown small>{d.text}</Markdown>}
      {d.op === 'add' && lead[0] && (
        <p className="max-w-3xl text-prose text-default wrap-anywhere">{inline(lead[0], true)}</p>
      )}
      {(d.op === 'add' || d.op === 'modify') && (
        <>
          <Few>
            {[
              ...changed.map(({ b, was }) => (
                <BehaviourCard key={b.name} b={b} was={was} mark="changed" state={state(b.name)} />
              )),
              ...fresh.map((b, n) => (
                <BehaviourCard
                  key={b.name}
                  b={b}
                  mark={old ? 'new' : undefined}
                  state={state(b.name)}
                  wide={alone(n)}
                />
              )),
              ...gone.map((b, n) => <BehaviourCard key={b.name} b={b} mark="gone" wide={alone(fresh.length + n)} />),
            ]}
          </Few>
          <div className="grid">
            {rules.length > 0 && (
              <More name={many('One rule changes|{n} rules change', rules.length)}>
                <Rules all={rules} />
              </More>
            )}
            {kept.length > 0 && (
              <More name={many('One behaviour stays as it is|{n} behaviours stay as they are', kept.length)}>
                <ul className="grid gap-4 md:grid-cols-2">
                  {kept.map((b) => (
                    <BehaviourCard key={b.name} b={b} state={state(b.name)} />
                  ))}
                </ul>
              </More>
            )}
          </div>
        </>
      )}
    </section>
  )
}
