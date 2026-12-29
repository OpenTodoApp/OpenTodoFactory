// The way of a thing through the factory: what came in, what was made of it and by whom, what was built, how it is tested.
import { useState, type ReactNode } from 'react'
import { useData, type Event, type Input, type Pass, type Stage, type Trace } from './api'
import { many, t } from './i18n'
import { inline } from './md'
import { Ago, LinkMark, OP, Progress, QualityBar, Ref, StageMark, TestDot, useHere, Waiting, Who } from './parts'
import { Link } from './router'
import { Chip } from './ui/Chip'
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
  asked: 'asks',
  recorded: 'wrote down a choice',
  decided: 'decided',
  withdrew: 'took the question back',
  tried: 'tried it: it works',
  'found wrong': 'tried it: something is wrong',
  'to try': 'asks to try it',
  pictured: 'added a picture',
  added: 'added it',
  described: 'described it',
  arranged: 'moved {note} features between areas',
  restored: 'restored an earlier revision',
  said: 'said it',
  answered: 'turned it into work',
  dismissed: 'dismissed it',
  reopened: 'opened it again',
  resolved: 'resolved it',
  open: 'opened it again',
  found: 'found it',
  discussed: 'wrote under it',
  'let in': 'let it in',
  tended: 'took it up by itself',
  wrote: 'wrote the page',
  deleted: 'deleted it',
  imported: 'read the repository in',
  project: 'changed the project’s settings',
}

export function EventLine({ e, whole }: { e: Event; whole?: boolean }) {
  const { project } = useHere()
  const moved = e.verb === 'moved' || e.verb === 'accepted' || e.verb === 'shipped'
  const isRef = e.ref.startsWith(project.key + '-')
  return (
    <div className="flex min-w-0 items-start gap-2 py-1 text-body">
      <Who name={e.by} kind={e.byKind} />
      <span className="min-w-0 flex-1 wrap-anywhere text-muted">
        {t(VERB[e.verb] ?? e.verb, {
          note: t(
            (
              {
                next: 'Next up',
                building: 'Being built',
                review: 'In review',
                release: 'Ready for release',
                backlog: 'Backlog',
                dropped: 'Dropped',
                proposed: 'Proposed',
              } as Record<string, string>
            )[e.note] ?? e.note,
          ),
        })}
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
      <blockquote className="border-s-2 border-default ps-3 text-body whitespace-pre-line text-default wrap-anywhere">
        {link && i.text.length > 600 ? i.text.slice(0, 600) + '…' : i.text}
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

/** What happened to something, as a line of small notes. */
export function History({ of }: { of: string }) {
  const { project } = useHere()
  const { data } = useData<Trace>(`/projects/${project.slug}/trace/${encodeURIComponent(of)}`)
  const [all, setAll] = useState(false)
  const events = data?.changes[0]?.events ?? []
  if (!events.length) return null
  const cut = events.length > 7 && !all
  return (
    <section aria-label={t('Everything that happened')} className="ms-4 border-s-2 border-default ps-4">
      {cut && (
        <button type="button" className="py-1 text-meta text-accent hover:underline" onClick={() => setAll(true)}>
          {many('Show one earlier event|Show {n} earlier events', events.length - 5)}
        </button>
      )}
      {(cut ? events.slice(-5) : events).map((e) => (
        <EventLine key={e.id} e={e} />
      ))}
    </section>
  )
}

const ORDER: Stage[] = ['proposed', 'backlog', 'next', 'building', 'review', 'release', 'shipped']

function Step({
  icon,
  title,
  state,
  children,
}: {
  icon: IconName
  title: string
  state: 'done' | 'now' | 'later'
  children?: ReactNode
}) {
  return (
    <li className="relative flex gap-3 pb-6 last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-7 bottom-0 left-3.5 w-px -translate-x-1/2 bg-stat-track last:hidden"
      />
      <span
        className={`z-raised grid size-7 shrink-0 place-items-center rounded-full ${state === 'done' ? 'bg-accent-soft text-on-accent-soft' : state === 'now' ? 'bg-accent text-on-accent' : 'border border-dashed border-strong bg-surface text-faint'}`}
      >
        <Icon name={icon} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <h3 className={`text-h3 ${state === 'later' ? 'text-muted' : 'text-strong'}`}>{title}</h3>
        <div className="mt-1.5 grid gap-2">{children}</div>
      </div>
    </li>
  )
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-body text-muted">{children}</p>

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
  return (
    <ol className="max-w-3xl">
      <Step icon="inbox" title={t('Came in')} state="done">
        {mine.map((i) => (
          <Said key={i.ref} input={i} link />
        ))}
        {!mine.length && <Quiet>{t('Written as a change from the start, by {name}.', { name: c.by })}</Quiet>}
      </Step>
      <Step icon="sparkles" title={t('Turned into work')} state={at > 0 ? 'done' : 'now'}>
        <div>
          {shaped.map((e) => (
            <EventLine key={e.id} e={e} />
          ))}
        </div>
        <ul className="grid grid-cols-1 gap-1">
          {c.requirements.slice(0, 12).map((d, n) => (
            <li key={n} className="flex min-w-0 items-center gap-2 text-body">
              <Chip hue={OP[d.op].hue}>{t(OP[d.op].name)}</Chip>
              <Link
                href={`/${project.slug}/features/${d.feature}?r=${encodeURIComponent(d.name)}`}
                className="min-w-0 truncate hover:underline"
              >
                <span className="text-muted">{d.feature} › </span>
                {d.name}
              </Link>
            </li>
          ))}
          {c.requirements.length > 12 && <Quiet>{t('and {n} more', { n: c.requirements.length - 12 })}</Quiet>}
        </ul>
      </Step>
      <Step icon="zap" title={t('Built')} state={at > 3 ? 'done' : at === 3 ? 'now' : 'later'}>
        {built.length > 0 && (
          <div>
            {built.slice(-12).map((e) => (
              <EventLine key={e.id} e={e} />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {c.links.map((l) => (
            <LinkMark key={l.url} link={l} />
          ))}
          <Progress done={c.done} all={c.tasks} />
        </div>
        {!built.length && !c.links.length && (
          <Quiet>{at > 3 ? t('No trace of the work was kept.') : t('Nobody has begun.')}</Quiet>
        )}
      </Step>
      <Step icon="shield-check" title={t('Tested')} state={tested ? 'done' : at === 4 ? 'now' : 'later'}>
        {c.quality.scenarios > 0 && <QualityBar q={c.quality} wide />}
        <ul className="grid grid-cols-1 gap-1">
          {c.checks.map((x) => (
            <li key={x.id} className="flex min-w-0 items-center gap-2 text-body">
              <TestDot state={x.state} />
              <span className="min-w-0 truncate">{x.title || x.scenario || x.requirement}</span>
              {x.ref && <span className="min-w-0 truncate font-mono text-hint text-muted max-sm:hidden">{x.ref}</span>}
            </li>
          ))}
        </ul>
        {!c.checks.length && <Quiet>{t('No test is known for what it adds or changes.')}</Quiet>}
      </Step>
      <Step icon="check" title={t('Out')} state={c.stage === 'shipped' ? 'done' : 'later'}>
        {out ? (
          <EventLine e={out} />
        ) : c.stage === 'shipped' ? (
          c.shipped > 0 && (
            <Quiet>
              <Ago at={c.shipped} />
            </Quiet>
          )
        ) : (
          <Quiet>{t('Not yet.')}</Quiet>
        )}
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
