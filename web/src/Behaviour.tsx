// What a requirement means for whoever uses the product: one row for each thing that happens, which opens on when it
// happens and what is different from now.
import { useState, type ReactNode } from 'react'
import type { FeatureDelta, FullChange, Scenario, TestState } from './api'
import { diff } from './diff'
import { many, t } from './i18n'
import { inline, Markdown } from './md'
import { Label } from './List'
import { Num, OP, TestDot } from './parts'
import { Link } from './router'
import type { Hue } from './ui/Chip'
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
const MARK: Record<Mark, { name: string; hue: Hue }> = {
  new: { name: 'New', hue: 'green' },
  changed: { name: 'Differs', hue: 'blue' },
  gone: { name: 'Goes away', hue: 'red' },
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
      <div className={`grid gap-1 text-body wrap-anywhere ${quiet ? 'text-muted' : 'text-default'}`}>
        {h.then.map((x, n) => (
          <p key={n} className="flex gap-2.5">
            <Icon name="arrow-right" className={`mt-[3px] ${quiet ? 'text-faint' : 'text-accent'}`} />
            <span className="min-w-0">{line(x, old && (old.then[n] ?? ''))}</span>
          </p>
        ))}
      </div>
    </div>
  )
}

interface Shown {
  b: Behaviour
  was?: Behaviour
  mark?: Mark
  state?: TestState
}

function BehaviourRow({ b, was, mark, state }: Shown) {
  return (
    <li className="border-t border-soft first:border-0">
      <details className="group">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2.5 px-4 py-1.5 hover:bg-hover">
          <Icon name="chevron-right" size="xs" className="text-muted transition-transform group-open:rotate-90" />
          <span className={`min-w-0 flex-1 text-body wrap-anywhere ${mark === 'gone' ? 'text-muted' : 'text-strong'}`}>
            {b.name}
          </span>
          {!!state && <TestDot state={state} />}
          {mark && <Label hue={MARK[mark].hue}>{t(MARK[mark].name)}</Label>}
        </summary>
        {was ? (
          <div className="mx-4 mb-4 grid overflow-hidden rounded-card border border-default md:grid-cols-2">
            <div className="bg-sunken px-4 py-3">
              <p className="mb-1.5 text-meta font-semibold text-muted">{t('Before')}</p>
              <Side of={was} quiet />
            </div>
            <div className="border-default px-4 py-3 max-md:border-t md:border-s">
              <p className="mb-1.5 text-meta font-semibold text-strong">{t('After')}</p>
              <Side of={b} was={was} />
            </div>
          </div>
        ) : (
          <div className="px-4 pb-4 ps-10">
            <Side of={b} quiet={mark === 'gone'} />
          </div>
        )}
      </details>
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
        className="inline-flex min-h-8 items-center gap-2 text-body text-muted hover:text-default"
        onClick={() => setOn(!on)}
      >
        <Icon name="chevron-right" size="xs" className={`transition-transform ${on ? 'rotate-90' : ''}`} />
        {name}
      </button>
      {on && <div className="mt-1 mb-2">{children}</div>}
    </div>
  )
}

const List = ({ of }: { of: Shown[] }) =>
  of.length > 0 && (
    <ul className="rounded-card border border-default">
      {of.map((x) => (
        <BehaviourRow key={x.b.name + x.mark} {...x} />
      ))}
    </ul>
  )

/** A requirement as it is built, by what happens. */
export function Behaviours({ text, scenarios }: { text: string; scenarios: Scenario[] }) {
  const { rules, behaviours } = parse(text)
  const [first, ...others] = sentences(rules)
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="max-w-3xl text-body text-default wrap-anywhere">{inline(first ?? '', true)}</p>
      <List of={behaviours.map((b) => ({ b, state: scenarios.find((s) => s.name === b.name)?.state }))} />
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

/** What is different once it is out, the new and the altered first. */
function noticed(d: FeatureDelta): Shown[] {
  const { old, changed, fresh, gone } = compare(d)
  const state = (name: string) => d.scenarios.find((s) => s.name === name)?.state
  return [
    ...fresh.map((b) => ({ b, mark: 'new' as const, state: state(b.name) })),
    ...changed.map(({ b, was }) => ({ b, was, mark: 'changed' as const, state: state(b.name) })),
    ...(old ? gone.map((b) => ({ b, mark: 'gone' as const })) : []),
  ]
}

const FEW = 5

/** What people will notice of a change, by name; each opens on the rest. */
export function Noticed({ c, all }: { c: FullChange; all: string }) {
  const some = c.requirements.flatMap(noticed)
  if (!some.length) return null
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <h2 className="font-semibold text-strong">
          {c.stage === 'shipped' ? t('What people notice') : t('What people will notice')}
        </h2>
        <Num n={some.length} />
      </header>
      <ul>
        {some.slice(0, FEW).map((x, n) => (
          <BehaviourRow key={n} {...x} />
        ))}
        {some.length > FEW && (
          <li className="border-t border-soft px-4 py-2 text-meta">
            <Link href={all} className="text-accent hover:underline">
              {t('Show all {n}', { n: some.length })}
            </Link>
          </li>
        )}
      </ul>
    </section>
  )
}

/** What a change does to one requirement. */
export function DeltaView({ d, feature }: { d: FeatureDelta; feature: ReactNode }) {
  const { now, old, kept } = compare(d)
  const state = (name: string) => d.scenarios.find((s) => s.name === name)?.state
  const rules = old ? changedRules(old.rules, now.rules) : []
  const lead = sentences(now.rules)
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <Label hue={OP[d.op].hue}>{t(OP[d.op].name)}</Label>
        <h3 className="min-w-0 font-semibold text-strong wrap-anywhere">
          {d.name}
          {d.newName && ` → ${d.newName}`}
        </h3>
        <span className="ms-auto">{feature}</span>
      </header>
      <div className="grid grid-cols-1 gap-3 p-4 empty:hidden">
        {d.op === 'remove' && d.text && <Markdown small>{d.text}</Markdown>}
        {d.op === 'add' && lead[0] && (
          <p className="max-w-3xl text-body text-default wrap-anywhere">{inline(lead[0], true)}</p>
        )}
        {(d.op === 'add' || d.op === 'modify') && (
          <>
            <List of={noticed(d)} />
            <div>
              {rules.length > 0 && (
                <More name={many('One rule changes|{n} rules change', rules.length)}>
                  <Rules all={rules} />
                </More>
              )}
              {kept.length > 0 && (
                <More name={many('One behaviour stays as it is|{n} behaviours stay as they are', kept.length)}>
                  <List of={kept.map((b) => ({ b, state: state(b.name) }))} />
                </More>
              )}
              <More name={t('The exact words')}>
                <Markdown small>{d.text ?? ''}</Markdown>
              </More>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
