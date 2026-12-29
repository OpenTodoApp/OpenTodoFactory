// The line: everything that is being made, from what comes in on the left to what is out on the right.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Event, type Finding, type Input, type Ready, type Stage } from '../api'
import { AddInput } from '../AddInput'
import { many, t } from '../i18n'
import {
  Ago,
  FINDING,
  LinkMark,
  Page,
  PriorityMark,
  Progress,
  QualityBar,
  Ref,
  run,
  Section,
  useHere,
  Waiting,
  Who,
  WorkLine,
  Empty,
} from '../parts'
import { Link } from '../router'
import { EventLine } from '../Trace'
import { Button } from '../ui/Button'
import { Chip, type Hue } from '../ui/Chip'
import { Icon, type IconName } from '../ui/Icon'

const MONTH = 30 * 86400
/** What moved last comes first. */
const fresh = (c: Change) => (c.work && !c.work.quiet ? 1e10 : 0) + c.updated
const card = 'block rounded-control border border-default bg-surface p-2.5 shadow-1 transition hover:border-strong'

export default function LinePage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const inputs = useData<Input[]>(base + '/inputs?state=new')
  const open = useData<Change[]>(base + '/changes')
  const shipped = useData<Change[]>(base + '/changes?stage=shipped')
  const ready = useData<Ready>(base + '/ready')
  const findings = useData<Finding[]>(base + '/findings?state=open')
  const events = useData<Event[]>(base + '/events')
  const [adding, setAdding] = useState(false)
  if (!inputs.data || !open.data || !shipped.data)
    return (
      <Page title={t('Line')} wide>
        <Waiting error={inputs.error ?? open.error ?? shipped.error} />
      </Page>
    )
  const of = (...stages: Stage[]) => open.data!.filter((c) => stages.includes(c.stage))
  const now = Date.now() / 1000
  const out = shipped.data.filter((c) => c.shipped > now - MONTH)
  const free = new Set(ready.data?.ready.map((r) => r.ref))
  const queue = [...of('next'), ...of('backlog').filter((c) => free.has(c.ref))]
  const nothing = !inputs.data.length && !open.data.length && !shipped.data.length
  return (
    <Page
      title={t('Line')}
      wide
      actions={
        edit && (
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('Add an idea')}
          </Button>
        )
      }
    >
      {nothing ? (
        <Empty icon="activity" title={t('The line is empty')}>
          <p>
            {t(
              'Add an idea in your own words, or read in what a repository already has. From here you see it become requirements, code and tests.',
            )}
          </p>
          <Link href={`/${project.slug}/settings/project`} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </Empty>
      ) : (
        <>
          <div className="relative -mx-4 overflow-x-auto px-4 pb-2 lg:-mx-5 lg:px-5">
            <ol className="grid min-w-[60rem] grid-cols-6 gap-0">
              <Station
                hue="yellow"
                icon="inbox"
                name={t('Raw material')}
                count={inputs.data.length}
                href="/inbox"
                about={t('Ideas, feedback and issues, as they were said')}
              >
                {inputs.data.slice(0, 3).map((i) => (
                  <Link key={i.ref} href={`/${project.slug}/inbox/${i.ref}`} className={card}>
                    <span className="line-clamp-3 text-body text-default wrap-anywhere">{i.text}</span>
                    <span className="mt-2 flex flex-wrap items-center gap-2 text-meta text-muted">
                      <Who name={i.by} kind={i.byKind} />
                      {i.source && <Icon name="circle-alert" size="xs" label={t('A GitHub issue')} />}
                      {i.held && <Chip hue="orange">{t('Held')}</Chip>}
                      {i.notes.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Icon name="message-square" size="xs" />
                          {i.notes.length}
                        </span>
                      )}
                      <span className="ms-auto">
                        <Ago at={i.created} />
                      </span>
                    </span>
                  </Link>
                ))}
              </Station>
              <Station
                hue="violet"
                icon="sparkles"
                name={t('Shaped')}
                count={of('proposed').length}
                href="/pipeline?stage=proposed"
                about={t('Turned into requirements, waiting for your yes')}
              >
                {of('proposed')
                  .slice(0, 3)
                  .map((c) => (
                    <Piece key={c.ref} c={c}>
                      {edit && (
                        <Button
                          size="sm"
                          className="w-full"
                          onClick={() =>
                            run(
                              () => ask('POST', base + '/move', { refs: [c.ref], stage: 'next' }),
                              t('{ref} is next up.', { ref: c.ref }),
                            )
                          }
                        >
                          <Icon name="check" />
                          {t('Accept')}
                        </Button>
                      )}
                    </Piece>
                  ))}
              </Station>
              <Station
                hue="blue"
                icon="arrow-right"
                name={t('Ready to build')}
                count={queue.length}
                href="/pipeline"
                about={t('Accepted, and nothing it needs is missing')}
              >
                {queue.slice(0, 3).map((c) => (
                  <Piece key={c.ref} c={c} />
                ))}
              </Station>
              <Station
                hue="orange"
                icon="zap"
                name={t('Being built')}
                count={of('building').length}
                href="/pipeline?stage=building"
                about={t('Who is on it, live')}
              >
                {[...of('building')]
                  .sort((a, b) => fresh(b) - fresh(a))
                  .slice(0, 3)
                  .map((c) => (
                    <Piece key={c.ref} c={c} />
                  ))}
              </Station>
              <Station
                hue="cyan"
                icon="shield-check"
                name={t('Tested and reviewed')}
                count={of('review').length}
                href="/pipeline?stage=review"
                about={t('Pull request open, tests in')}
              >
                {[...of('review')]
                  .sort((a, b) => fresh(b) - fresh(a))
                  .slice(0, 3)
                  .map((c) => (
                    <Piece key={c.ref} c={c} />
                  ))}
              </Station>
              <Station
                hue="green"
                icon="check"
                name={t('Out')}
                count={out.length}
                href="/pipeline?stage=shipped"
                about={t('Shipped in the last 30 days')}
                last
              >
                {(out.length ? out : shipped.data).slice(0, 3).map((c) => (
                  <Piece key={c.ref} c={c} />
                ))}
              </Station>
            </ol>
          </div>
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            <Attention inputs={inputs.data} open={open.data} findings={findings.data ?? []} />
            <Section
              title={t('Just happened')}
              action={
                <Link href={`/${project.slug}/activity`} className="ui-btn ui-btn--link text-meta">
                  {t('All activity')}
                </Link>
              }
            >
              {events.data?.slice(0, 12).map((e) => (
                <EventLine key={e.id} e={e} whole />
              ))}
            </Section>
          </div>
        </>
      )}
      {adding && <AddInput onClose={() => setAdding(false)} />}
    </Page>
  )
}

function Station({
  hue,
  icon,
  name,
  about,
  count,
  href,
  last,
  children,
}: {
  hue: Hue
  icon: IconName
  name: string
  about: string
  count: number
  href: string
  last?: boolean
  children: ReactNode
}) {
  const { project } = useHere()
  const shown = Array.isArray(children) ? children.length : 0
  return (
    <li data-hue={hue} className="min-w-0 pe-3 last:pe-0">
      <div className="relative mb-3 flex items-center">
        <span className="z-raised grid size-8 shrink-0 place-items-center rounded-full bg-hue-soft text-hue ring-4 ring-(--ot-surface)">
          <Icon name={icon} />
        </span>
        {!last && <span aria-hidden="true" className="absolute left-8 -right-3 h-px bg-stat-mid" />}
      </div>
      <Link href={`/${project.slug}${href}`} className="block hover:underline" data-tip={about}>
        <span className="text-h2 text-strong tabular-nums">{count === 200 ? '200+' : count}</span>
        <h2 className="truncate text-body font-medium text-strong">{name}</h2>
      </Link>
      <p className="mb-3 line-clamp-2 min-h-9 text-meta text-muted">{about}</p>
      <div className="grid grid-cols-1 gap-2">
        {children}
        {!shown && (
          <p className="rounded-control border border-dashed border-default px-2.5 py-4 text-center text-meta text-muted">
            {t('Nothing here now')}
          </p>
        )}
        {count > shown && shown > 0 && (
          <Link href={`/${project.slug}${href}`} className="py-1 text-center text-meta text-muted hover:text-default">
            {t('and {n} more', { n: count - shown })}
          </Link>
        )}
      </div>
    </li>
  )
}

function Piece({ c, children }: { c: Change; children?: ReactNode }) {
  const { project } = useHere()
  return (
    <div className={card}>
      <Link href={`/${project.slug}/changes/${c.ref}`} className="block">
        <span className="mb-1 flex items-center gap-2">
          <Ref>{c.ref}</Ref>
          {c.inputs.length > 0 && (
            <span
              className="inline-flex items-center gap-1 text-hint text-muted"
              data-tip={t('Made from {refs}', { refs: c.inputs.join(', ') })}
            >
              <Icon name="inbox" size="xs" />
              {c.inputs.length}
            </span>
          )}
          <span className="ms-auto">
            <PriorityMark value={c.priority} />
          </span>
        </span>
        <span className="line-clamp-2 text-body text-default wrap-anywhere">{c.title}</span>
      </Link>
      <span className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 empty:hidden">
        {c.work && <WorkLine change={c} />}
        <Progress done={c.done} all={c.stage === 'shipped' ? 0 : c.tasks} />
        <QualityBar q={c.quality} />
        {c.links.slice(-2).map((l) => (
          <LinkMark key={l.url} link={l} />
        ))}
      </span>
      {children && <div className="mt-2">{children}</div>}
    </div>
  )
}

/** What only a person can move on. */
function Attention({ inputs, open, findings }: { inputs: Input[]; open: Change[]; findings: Finding[] }) {
  const { project } = useHere()
  const base = '/' + project.slug
  const count = (n: number, words: string, icon: IconName, to: string, hue: Hue) => ({ n, words, icon, to, hue })
  const rows = [
    count(
      open.filter((c) => c.stage === 'proposed').length,
      '{n} proposal waits for your yes|{n} proposals wait for your yes',
      'sparkles',
      '/pipeline?stage=proposed',
      'violet',
    ),
    count(
      inputs.filter((i) => i.held).length,
      '{n} input from outside waits to be let in|{n} inputs from outside wait to be let in',
      'lock',
      '/inbox',
      'orange',
    ),
    count(
      inputs.filter((i) => i.notes.at(-1)?.byKind === 'agent').length,
      '{n} talk about an input waits for your answer|{n} talks about inputs wait for your answer',
      'message-square',
      '/inbox',
      'blue',
    ),
    count(
      findings.filter((f) => f.kind === 'question').length,
      '{n} question only you can answer|{n} questions only you can answer',
      'circle-help',
      '/findings?kind=question',
      'blue',
    ),
    count(
      open.filter((c) => c.work?.quiet).length,
      '{n} change went quiet while being built|{n} changes went quiet while being built',
      'clock',
      '/pipeline?stage=building',
      'yellow',
    ),
    count(
      open.filter((c) => c.quality.failing).length,
      '{n} change has failing tests|{n} changes have failing tests',
      'x',
      '/pipeline',
      'red',
    ),
  ].filter((r) => r.n)
  const worst = findings.filter((f) => f.severity === 'high' && f.kind !== 'question').slice(0, 5)
  return (
    <Section title={t('Needs you')}>
      {!rows.length && !worst.length && (
        <p className="text-body text-muted">{t('Nothing waits for you. Agents can go on with what is ready.')}</p>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.words}>
            <Link
              href={base + r.to}
              data-hue={r.hue}
              className="flex min-h-9 items-center gap-2.5 rounded-control px-2 text-body hover:bg-hover"
            >
              <Icon name={r.icon} className="text-hue" />
              <span className="flex-1">{many(r.words, r.n)}</span>
              <Icon name="chevron-right" className="text-muted" />
            </Link>
          </li>
        ))}
        {worst.map((f) => (
          <li key={f.ref}>
            <Link
              href={`${base}/findings?at=${f.ref}`}
              data-hue={FINDING[f.kind].hue}
              className="flex min-h-9 items-center gap-2.5 rounded-control px-2 text-body hover:bg-hover"
            >
              <Icon name={FINDING[f.kind].icon} className="text-hue" />
              <span className="min-w-0 flex-1 truncate">{f.title}</span>
              <Icon name="chevron-right" className="text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  )
}
