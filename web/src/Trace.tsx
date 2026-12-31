// The way of a thing through the factory: what came in, what was made of it and by whom, what was built, how it is tested.
import { useState, type ReactNode } from 'react'
import { useData, type Event, type Input, type Pass, type Stage, type Trace } from './api'
import { many, t } from './i18n'
import { inline, Markdown } from './md'
import { Ago, LinkMark, OP, Progress, QualityBar, Ref, STAGE, StageMark, TestDot, useHere, Waiting, Who } from './parts'
import { Link } from './router'
import { Chip, type Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

const VERB: Record<string, string> = {
  proposed: 'proposed it',
  accepted: 'said yes to it',
  edited: 'edited it',
  moved: 'moved it to {note}',
  started: 'began to build it',
  progress: 'reported',
  linked: 'linked',
  shipped: 'released it',
  holds: 'built it, and it waits',
  'goes on': 'can go on: what it waited for is there',
  asked: 'asks',
  'needs you': 'needs a person for a step',
  recorded: 'wrote down a choice',
  decided: 'decided',
  ruled: 'answered by a rule',
  'came back': 'saw a reply to what a rule answered',
  undid: 'took back what a rule decided',
  'rule on': 'switched a rule on',
  'rule off': 'switched a rule off',
  withdrew: 'took the question back',
  'not chosen': 'says that it was not chosen',
  'to check': 'wants to check the code',
  checked: 'agreed to merge it',
  tried: 'tried it: it works',
  'found wrong': 'tried it: something is wrong',
  'could not try': 'cannot try it',
  untried: 'took their answer to the try back',
  'to try': 'asks to try it',
  pictured: 'added a picture',
  added: 'added it',
  described: 'described it',
  arranged: 'moved {note} features between areas',
  restored: 'restored an earlier revision',
  said: 'said it',
  answered: 'turned it into work',
  split: 'divided it into pieces',
  dismissed: 'dismissed it',
  reopened: 'opened it again',
  resolved: 'resolved it',
  open: 'opened it again',
  found: 'found it',
  discussed: 'wrote under it',
  'handed over': 'handed it to the agents',
  'took back': 'took their answer back',
  'let in': 'let it in',
  tended: 'took it up by itself',
  wrote: 'wrote the page',
  deleted: 'deleted it',
  imported: 'read the repository in',
  'branch closed': 'says that the main branch is closed',
  'branch open': 'says that the main branch is open again',
  project: 'changed the project’s settings',
}

/** Where an event leads. */
export function eventHref(project: { slug: string; key: string }, e: Event): string {
  if (
    ['said', 'answered', 'split', 'dismissed', 'reopened', 'discussed', 'handed over', 'let in', 'tended'].includes(
      e.verb,
    ) &&
    e.ref
  )
    return `/${project.slug}/inbox/${e.ref}`
  if (['found', 'resolved', 'open'].includes(e.verb)) return `/${project.slug}/findings?at=${e.ref}`
  if (e.note === 'doc') return `/${project.slug}/docs/${e.ref}`
  if (e.ref.startsWith(project.key + '-')) return `/${project.slug}/changes/${e.ref}`
  return e.ref ? `/${project.slug}/features/${e.ref}` : `/${project.slug}/activity`
}

export const verb = (e: Event) =>
  t(VERB[e.verb] ?? e.verb, {
    note: t(e.note in STAGE ? STAGE[e.note as Stage].name : e.note),
  })

export function EventLine({ e, whole }: { e: Event; whole?: boolean }) {
  const { project } = useHere()
  const moved = e.verb === 'moved' || e.verb === 'accepted' || e.verb === 'shipped'
  const isRef = e.ref.startsWith(project.key + '-')
  return (
    <div className="flex min-w-0 items-start gap-2 py-1 text-body">
      <Who name={e.by} kind={e.byKind} />
      <span className="min-w-0 flex-1 wrap-anywhere text-muted">
        {verb(e)}
        {whole && e.title && (
          <>
            {': '}
            {isRef && <Ref>{e.ref} </Ref>}
            <span className="text-default">{e.title}</span>
          </>
        )}
        {e.note && !moved && e.verb !== 'arranged' && !(whole && ['said', 'found', 'tended'].includes(e.verb)) && (
          <span className={whole ? '' : 'text-default'}>
            {whole ? ' · ' : ' '}
            {inline(e.note)}
          </span>
        )}
      </span>
      <span className="shrink-0 pt-0.5 text-meta text-muted">
        <Ago at={e.at} />
      </span>
    </div>
  )
}

export function Said({ input: i, link }: { input: Input; link?: boolean }) {
  const { project } = useHere()
  return (
    <figure className="min-w-0">
      <blockquote className="border-s-2 border-default ps-3">
        <Markdown small>
          {link && i.text.length > 600 ? i.text.slice(0, 600).replace(/\s+\S*$/, '') + ' …' : i.text}
        </Markdown>
      </blockquote>
      <figcaption className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-meta text-muted">
        <Who name={i.by} kind={i.byKind} />
        {link ? (
          <Link href={`/${project.slug}/inbox/${i.ref}`} className="hover:underline">
            <Ref>{i.ref}</Ref>
          </Link>
        ) : (
          <Ref>{i.ref}</Ref>
        )}
        {i.source && <LinkMark link={{ kind: 'issue', url: i.source, title: '', state: '' }} />}
        {i.feature && (
          <Link href={`/${project.slug}/features/${i.feature}`} className="hover:underline">
            {i.feature}
          </Link>
        )}
        <Ago at={i.created} />
      </figcaption>
    </figure>
  )
}

const SIGN: Record<string, [IconName, Hue]> = {
  proposed: ['lightbulb', 'violet'],
  accepted: ['check', 'green'],
  moved: ['arrow-right', 'slate'],
  started: ['play', 'blue'],
  linked: ['git-pull-request', 'violet'],
  holds: ['hourglass', 'teal'],
  'goes on': ['play', 'blue'],
  shipped: ['rocket', 'green'],
  tried: ['circle-check', 'green'],
  'found wrong': ['triangle-alert', 'red'],
  'could not try': ['circle-slash', 'yellow'],
  'to try': ['bell', 'orange'],
  untried: ['bell', 'orange'],
  'to check': ['eye', 'orange'],
  checked: ['check', 'green'],
  asked: ['circle-help', 'orange'],
  decided: ['check', 'green'],
  ruled: ['zap', 'green'],
  'came back': ['message-square', 'orange'],
  undid: ['rotate-cw', 'orange'],
  'rule on': ['zap', 'violet'],
  'rule off': ['zap', 'slate'],
  progress: ['activity', 'blue'],
  edited: ['pencil', 'slate'],
  'branch closed': ['lock', 'orange'],
  'branch open': ['play', 'blue'],
}

/** An event with its sign: who and what on one line, and what they wrote in brief, which opens. */
export function Happened({ e }: { e: Event }) {
  const [icon, hue] = SIGN[e.verb] ?? ['circle', 'slate']
  const [open, setOpen] = useState(false)
  const moved = e.verb === 'moved' || e.verb === 'accepted'
  return (
    <li className="group/event relative flex gap-3 pb-3.5 last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-6 bottom-0 left-3 w-px -translate-x-1/2 bg-(--ot-border) group-last/event:hidden"
      />
      <span data-hue={hue} className="grid size-6 shrink-0 place-items-center rounded-full bg-hue-soft text-hue-solid">
        <Icon name={icon} size="xs" />
      </span>
      <div className="min-w-0 flex-1 pt-0.5 text-meta">
        <p className="flex items-baseline gap-2 text-muted">
          <span className="min-w-0 flex-1">
            <span className="font-medium text-strong">{e.by}</span> {verb(e)}
          </span>
          <Ago at={e.at} />
        </p>
        {e.note && !moved && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={`mt-0.5 block w-full text-start text-default wrap-anywhere ${open ? '' : 'line-clamp-2'}`}
          >
            {inline(e.note.replace(/^https:\/\/github\.com\//, ''))}
          </button>
        )}
      </div>
    </li>
  )
}

const ORDER: Stage[] = ['proposed', 'backlog', 'next', 'building', 'review', 'release', 'shipped']

function Step({
  icon,
  hue,
  title,
  state,
  at,
  children,
}: {
  icon: IconName
  hue: Hue
  title: string
  state: 'done' | 'now' | 'later'
  /** When it was. */
  at?: number
  children?: ReactNode
}) {
  return (
    <li data-hue={hue} className="group/step relative flex gap-4 pb-5 last:pb-0">
      <span
        aria-hidden="true"
        className={`absolute top-10 bottom-0 left-5 w-0.5 -translate-x-1/2 group-last/step:hidden ${state === 'done' ? 'bg-hue-solid/40' : 'bg-stat-track'}`}
      />
      <span
        className={`z-raised grid size-10 shrink-0 place-items-center rounded-full ${state === 'done' ? 'bg-hue-soft text-hue-solid' : state === 'now' ? 'bg-hue-soft text-hue-solid outline-2 outline-offset-2 outline-(--hue-solid)' : 'border border-dashed border-strong bg-surface text-faint'}`}
      >
        <Icon name={icon} size="md" />
      </span>
      <div className={`min-w-0 flex-1 ${state === 'later' ? 'pt-2.5' : 'panel overflow-hidden'}`}>
        <header className={`flex items-baseline gap-3 ${state === 'later' ? '' : 'border-b border-soft px-4 py-2.5'}`}>
          <h3 className={`text-body font-semibold ${state === 'later' ? 'text-muted' : 'text-strong'}`}>{title}</h3>
          {state === 'now' && <span className="text-meta font-medium text-hue">{t('Here now')}</span>}
          {!!at && (
            <span className="ms-auto text-meta text-muted">
              <Ago at={at} />
            </span>
          )}
        </header>
        <div className={`grid gap-3 ${state === 'later' ? 'mt-0.5' : 'px-4 py-3.5'}`}>{children}</div>
      </div>
    </li>
  )
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-body text-muted">{children}</p>

/** What happened in a step, the last first, and the rest when asked. */
function Events({ all }: { all: Event[] }) {
  const [open, setOpen] = useState(false)
  if (!all.length) return null
  const shown = all.toReversed().slice(0, open ? undefined : 4)
  return (
    <div>
      <ol>
        {shown.map((e) => (
          <Happened key={e.id} e={e} />
        ))}
      </ol>
      {all.length > shown.length && (
        <button type="button" className="mt-3 text-meta text-accent hover:underline" onClick={() => setOpen(true)}>
          {many('Show one earlier event|Show {n} earlier events', all.length - shown.length)}
        </button>
      )}
    </div>
  )
}

function Way({ pass: c, inputs }: { pass: Pass; inputs: Input[] }) {
  const { project } = useHere()
  const at = ORDER.indexOf(c.stage)
  const mine = inputs.filter((i) => c.inputs.includes(i.ref))
  const began = c.events.findIndex((e) => e.verb === 'started' || (e.verb === 'moved' && e.note === 'building'))
  const shaped = c.events.filter(
    (e, n) => (began < 0 || n < began) && e.verb !== 'shipped' && e.verb !== 'linked' && e.verb !== 'progress',
  )
  const built = c.events.filter((e) => !shaped.includes(e) && e.verb !== 'shipped' && e.verb !== 'linked')
  const out = c.events.findLast((e) => e.verb === 'shipped')
  const tested = c.quality.passing + c.quality.failing > 0
  const few = 6
  return (
    <ol>
      <Step icon="message-square" hue="cyan" title={t('Came in')} state="done" at={mine[0]?.created ?? c.created}>
        {mine.map((i) => (
          <Said key={i.ref} input={i} link />
        ))}
        {!mine.length && <Quiet>{t('Written as a change from the start, by {name}.', { name: c.by })}</Quiet>}
      </Step>
      <Step
        icon="lightbulb"
        hue="violet"
        title={t('Turned into work')}
        state={at > 0 ? 'done' : 'now'}
        at={shaped.at(-1)?.at}
      >
        {c.requirements.length > 0 && (
          <ul className="grid grid-cols-1 gap-1.5">
            {c.requirements.slice(0, few).map((d, n) => (
              <li key={n} className="flex min-w-0 items-center gap-2 text-body">
                <Chip hue={OP[d.op].hue}>{t(OP[d.op].name)}</Chip>
                <Link
                  href={`/${project.slug}/changes/${c.ref}?tab=requirements&r=${n + 1}`}
                  className="min-w-0 truncate text-strong hover:text-accent"
                >
                  {d.name}
                </Link>
              </li>
            ))}
            {c.requirements.length > few && (
              <li>
                <Link
                  href={`/${project.slug}/changes/${c.ref}?tab=requirements`}
                  className="text-meta text-accent hover:underline"
                >
                  {t('Show all {n}', { n: c.requirements.length })}
                </Link>
              </li>
            )}
          </ul>
        )}
        {shaped.length > 0 && (
          <div className="border-t border-soft pt-3 first:border-0 first:pt-0">
            <Events all={shaped} />
          </div>
        )}
      </Step>
      <Step
        icon="zap"
        hue="blue"
        title={t('Built')}
        state={at > 3 ? 'done' : at === 3 ? 'now' : 'later'}
        at={built.at(-1)?.at}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 empty:hidden">
          <Progress done={c.done} all={c.tasks} />
          {c.links.map((l) => (
            <LinkMark key={l.url} link={l} />
          ))}
        </div>
        <Events all={built} />
        {!built.length && !c.links.length && (
          <Quiet>{at > 3 ? t('No trace of the work was kept.') : t('Nobody has begun.')}</Quiet>
        )}
      </Step>
      <Step
        icon="shield-check"
        hue="teal"
        title={t('Tested')}
        state={tested || c.stage === 'shipped' ? 'done' : at === 4 ? 'now' : 'later'}
      >
        {c.quality.scenarios > 0 && <QualityBar q={c.quality} wide />}
        {c.checks.length > 0 && (
          <ul className="grid grid-cols-1 gap-1.5">
            {c.checks.map((x) => (
              <li key={x.id} className="flex min-w-0 items-center gap-2 text-body">
                <TestDot state={x.state} />
                <span className="min-w-0 truncate" data-tip={x.ref || undefined}>
                  {x.title || x.scenario || x.requirement}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!c.checks.length && <Quiet>{t('No test is known for what it adds or changes.')}</Quiet>}
      </Step>
      <Step
        icon="rocket"
        hue="green"
        title={t('Released')}
        state={c.stage === 'shipped' ? 'done' : at === 5 ? 'now' : 'later'}
        at={out?.at || c.shipped}
      >
        {out ? <Events all={[out]} /> : <Quiet>{c.stage === 'shipped' ? t('People have it.') : t('Not yet.')}</Quiet>}
      </Step>
    </ol>
  )
}

export function TraceView({ of, one }: { of: string; one?: boolean }) {
  const { project } = useHere()
  const { data, error } = useData<Trace>(`/projects/${project.slug}/trace/${encodeURIComponent(of)}`)
  if (!data) return <Waiting error={error} />
  if (!data.changes.length) return <Quiet>{t('Nothing was made of it yet.')}</Quiet>
  if (one) return <Way pass={data.changes[0]} inputs={data.inputs} />
  return (
    <div className="grid grid-cols-1 gap-2">
      <Quiet>{many('{n} change|{n} changes', data.changes.length)}</Quiet>
      {data.changes.map((c, n) => (
        <details key={c.ref} open={n === 0} className="panel group overflow-hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 px-3">
            <Icon name="chevron-right" className="text-muted transition-transform group-open:rotate-90" />
            <Ref>{c.ref}</Ref>
            <span className="min-w-0 flex-1 truncate text-body font-medium text-strong">{c.title}</span>
            <QualityBar q={c.quality} />
            <StageMark stage={c.stage} />
          </summary>
          <div className="border-t border-soft p-4">
            <Way pass={c} inputs={data.inputs} />
            <Link href={`/${project.slug}/changes/${c.ref}`} className="ui-btn ui-btn--link mt-3 text-body">
              {t('Open the change')}
            </Link>
          </div>
        </details>
      ))}
    </div>
  )
}
