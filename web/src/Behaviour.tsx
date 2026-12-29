// What a requirement means for whoever uses the product: one row for each thing that happens, which opens on when it
// happens and what is different from now.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FeatureDelta, FullChange, Scenario, TestState } from './api'
import { diff } from './diff'
import { many, t } from './i18n'
import { inline, Markdown } from './md'
import { Label } from './List'
import { Empty, Num, OP, TestDot, useHere } from './parts'
import { Link, usePlace } from './router'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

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
export function alike(a: string, b: string): number {
  const x = new Set(parts(a).filter((w) => w.trim()))
  const y = new Set(parts(b).filter((w) => w.trim()))
  return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size, 1)
}

/** The new sentence, with what is new in it marked. */
export function Marked({ before, after, gone }: { before: string; after: string; gone?: boolean }) {
  const out: { fresh: boolean; text: string }[] = []
  for (const d of diff(parts(before), parts(after))) {
    if (d.op === '-') continue
    const last = out.at(-1)
    if (last && (last.fresh === (d.op === '+') || !d.text.trim())) last.text += d.text
    else out.push({ fresh: d.op === '+', text: d.text })
  }
  return out.map((p, n) =>
    p.fresh ? (
      <mark
        key={n}
        className={`rounded-chip px-0.5 ${gone ? 'bg-danger-soft text-on-danger-soft' : 'bg-success-soft text-on-success-soft'}`}
      >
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

/** How many things people will notice of a change. */
export const effects = (c: FullChange) => c.requirements.reduce((n, d) => n + noticed(d).length, 0)

const title = (c: FullChange) => (c.stage === 'shipped' ? t('What people notice') : t('What people will notice'))

/** That people will notice something, which opens on all of it where it stands. */
export function Noticed({ c, open, toggle }: { c: FullChange; open: boolean; toggle: () => void }) {
  const n = effects(c)
  if (!n) return null
  return (
    <Opens on={open}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="group panel flex min-h-12 w-full items-center gap-x-2.5 px-4 text-start text-body hover:bg-hover"
      >
        <Icon name="eye" className="text-accent" />
        <span className="font-semibold text-strong">{title(c)}</span>
        <Num n={n} />
        <Icon
          name="chevron-right"
          className={`ms-auto text-muted transition-transform group-hover:text-accent ${open ? 'rotate-90' : ''}`}
        />
      </button>
      {open && (
        <div className="pt-5">
          <Effects c={c} />
        </div>
      )}
    </Opens>
  )
}

/** What opens where it stands. The page moves only as far as it takes to read it, with its name in sight. */
export function Opens({ on, children }: { on: unknown; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const port = box.current?.closest('[data-scroll]')
    if (!on || !port) return
    const [me, view] = [box.current!.getBoundingClientRect(), port.getBoundingClientRect()]
    const top = me.top - 24 - view.top
    // Above the window when something longer over it closed.
    const by = top < 0 ? top : Math.max(0, Math.min(me.bottom + 24 - view.bottom, top))
    if (by) port.scrollBy({ top: by, behavior: 'smooth' })
  }, [on])
  return <div ref={box}>{children}</div>
}

/** All that people will notice of a change, in the open. */
export function Effects({ c }: { c: FullChange }) {
  const some = c.requirements.map((d) => ({ d, cases: noticed(d) })).filter((x) => x.cases.length)
  if (!some.length) return <Empty icon="eye" title={t('Nobody will notice anything')} />
  return (
    <div className="grid grid-cols-1 gap-7">
      <h2 className="sr-only">{title(c)}</h2>
      {some.map(({ d, cases }, n) => (
        <section key={n}>
          <h3 className="mb-3 text-title text-strong wrap-anywhere">{d.newName || d.name}</h3>
          <ul className="grid grid-cols-1 gap-3">
            {cases.map((x) => (
              <Case key={x.b.name + x.mark} {...x} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** One thing that happens, in the open: when, and what happens then; for what differs, before beside after. */
function Case({ b, was, mark, state }: Shown) {
  const side = (of: Behaviour, old?: Behaviour, quiet?: boolean) => {
    const h = halves(of)
    const o = old && halves(old)
    const say = (now: string, before?: string) =>
      before !== undefined && before !== now ? <Marked before={before} after={now} /> : inline(now, true)
    const row = (word: string, lines: string[], from: string[] | undefined, strong: boolean) =>
      lines.length > 0 && (
        <>
          <dt className={`pt-px text-meta font-semibold ${strong && !quiet ? 'text-accent' : 'text-muted'}`}>{word}</dt>
          <dd className={`grid gap-1 text-body wrap-anywhere ${strong && !quiet ? 'text-strong' : 'text-muted'}`}>
            {lines.map((x, n) => (
              <p key={n}>{say(x, from && (from[n] ?? ''))}</p>
            ))}
          </dd>
        </>
      )
    return (
      <dl className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">
        {row(t('When'), h.when, o?.when, false)}
        {row(t('Then'), h.then, o?.then, true)}
      </dl>
    )
  }
  return (
    <li className="@container panel overflow-hidden">
      <header className="flex items-start gap-2.5 px-4 pt-3.5 pb-2">
        <h4
          className={`min-w-0 flex-1 text-body font-semibold wrap-anywhere ${mark === 'gone' ? 'text-muted line-through' : 'text-strong'}`}
        >
          {b.name}
        </h4>
        {!!state && (
          <span className="mt-0.5">
            <TestDot state={state} />
          </span>
        )}
        {mark && <Label hue={MARK[mark].hue}>{t(MARK[mark].name)}</Label>}
      </header>
      {was ? (
        <div className="grid border-t border-soft @xl:grid-cols-2">
          <div className="bg-sunken px-4 py-3">
            <p className="mb-2 text-meta font-semibold text-muted">{t('Before')}</p>
            {side(was, undefined, true)}
          </div>
          <div className="border-soft px-4 py-3 border-t @xl:border-s @xl:border-t-0">
            <p className="mb-2 text-meta font-semibold text-strong">{t('After')}</p>
            {side(b, was)}
          </div>
        </div>
      ) : (
        <div className="px-4 pb-4">{side(b, undefined, mark === 'gone')}</div>
      )}
    </li>
  )
}

/** What a change does to the requirements: their names at the side, one at a time beside them, with every case open. */
export function Requirements({ all, at }: { all: FeatureDelta[]; at: string }) {
  const { project } = useHere()
  const { query } = usePlace()
  const n = Math.min(all.length - 1, Math.max(0, Number(query.get('r') ?? 1) - 1 || 0))
  if (!all.length) return <Empty icon="layers" title={t('It changes no requirement')} />
  const to = (i: number) => `${at}&r=${i + 1}`
  const features = [...new Set(all.map((d) => d.feature))]
  const step = (i: number, icon: IconName, name: string) =>
    all[i] ? (
      <Link stay href={to(i)} className="flex min-w-0 items-center gap-2 text-body text-accent hover:underline">
        {icon === 'arrow-left' && <Icon name={icon} />}
        <span className="truncate" data-tip={name}>
          {all[i].name}
        </span>
        {icon === 'arrow-right' && <Icon name={icon} />}
      </Link>
    ) : (
      <span />
    )
  return (
    <div className={`grid grid-cols-1 items-start gap-6 ${all.length > 1 ? 'lg:grid-cols-[14rem_minmax(0,1fr)]' : ''}`}>
      {all.length > 1 && (
        <nav
          aria-label={t('Requirements')}
          className="panel max-h-[calc(100dvh-3rem)] overflow-y-auto max-lg:max-h-64 lg:sticky lg:top-6"
        >
          {features.map((f) => (
            <section key={f}>
              <h3 className="border-b border-soft bg-raised px-4 py-2 text-meta font-semibold text-muted">
                <Link href={`/${project.slug}/features/${f}`} className="hover:underline">
                  {f}
                </Link>
              </h3>
              <ul>
                {all.map((d, i) => {
                  const count = noticed(d).length
                  return (
                    d.feature === f && (
                      <li key={i} className="border-b border-soft">
                        <Link
                          stay
                          href={to(i)}
                          aria-current={i === n ? 'true' : undefined}
                          className={`flex items-start gap-2.5 border-s-2 px-3.5 py-2.5 text-body ${i === n ? 'border-(--ot-accent) bg-selected text-strong' : 'border-transparent text-default hover:bg-hover'}`}
                        >
                          <span data-hue={OP[d.op].hue} data-tip={t(OP[d.op].name)} className="mt-[3px] text-hue-solid">
                            <Icon name={SIGN[d.op]} label={t(OP[d.op].name)} />
                          </span>
                          <span className="min-w-0 flex-1 wrap-anywhere">{d.name}</span>
                          <Num n={count} />
                        </Link>
                      </li>
                    )
                  )
                })}
              </ul>
            </section>
          ))}
        </nav>
      )}
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <OneDelta key={n} d={all[n]} />
        {all.length > 1 && (
          <nav className="grid grid-cols-2 gap-6 border-t border-soft pt-4 [&>*]:max-w-full [&>:last-child]:justify-self-end">
            {step(n - 1, 'arrow-left', t('The one before'))}
            {step(n + 1, 'arrow-right', t('The next one'))}
          </nav>
        )}
      </div>
    </div>
  )
}

const SIGN: Record<FeatureDelta['op'], IconName> = { add: 'plus', modify: 'pencil', remove: 'x', rename: 'tag' }

/** What a change does to one requirement. */
function OneDelta({ d }: { d: FeatureDelta }) {
  const { now, old, kept } = compare(d)
  const state = (name: string) => d.scenarios.find((s) => s.name === name)?.state
  const rules: Rule[] = old ? changedRules(old.rules, now.rules) : sentences(now.rules).map((text) => ({ text }))
  const cases = noticed(d)
  const [first, ...more] = rules
  return (
    <article className="grid grid-cols-1 gap-5">
      <header>
        <p className="mb-1.5 flex items-center gap-2 text-meta text-muted">
          <Label hue={OP[d.op].hue}>{t(OP[d.op].name)}</Label>
          {d.feature}
        </p>
        <h2 className="text-h2 text-strong wrap-anywhere">
          {d.name}
          {d.newName && (
            <span className="flex items-center gap-2">
              <Icon name="arrow-right" className="text-muted" />
              {d.newName}
            </span>
          )}
        </h2>
        {d.op === 'remove' && d.text && (
          <div className="mt-3">
            <Markdown airy>{d.text}</Markdown>
          </div>
        )}
        {(d.op === 'add' || d.op === 'modify') && first && (
          <div className="mt-3 max-w-3xl">
            {old ? (
              <Rules all={rules.slice(0, 3)} />
            ) : (
              <p className="text-prose leading-relaxed text-default wrap-anywhere">{inline(first.text, true)}</p>
            )}
            {(old ? rules.length > 3 : more.length > 0) && (
              <div className="mt-2">
                <More name={many('One more rule|{n} more rules', old ? rules.length - 3 : more.length)}>
                  <div className="py-1">
                    <Rules all={old ? rules.slice(3) : more} />
                  </div>
                </More>
              </div>
            )}
          </div>
        )}
      </header>
      {cases.length > 0 && (
        <ul className={`grid grid-cols-1 gap-3 ${cases.some((x) => x.was) ? '' : '2xl:grid-cols-2'}`}>
          {cases.map((x) => (
            <Case key={x.b.name + x.mark} {...x} />
          ))}
        </ul>
      )}
      {(d.op === 'add' || d.op === 'modify') && (
        <div>
          {kept.length > 0 && (
            <More name={many('One behaviour stays as it is|{n} behaviours stay as they are', kept.length)}>
              <List of={kept.map((b) => ({ b, state: state(b.name) }))} />
            </More>
          )}
          <More name={t('The exact words')}>
            <div className="panel p-4">
              <Markdown small>{d.text ?? ''}</Markdown>
            </div>
          </More>
        </div>
      )}
    </article>
  )
}
