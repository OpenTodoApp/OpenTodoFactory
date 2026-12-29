import { useState } from 'react'
import { ask, useData, type Decision, type Image, type Input, type Job, type Trace } from '../api'
import { Quote } from '../Cards'
import { Compose } from '../Compose'
import { Decided, Pictures, TurnCard, useMake } from '../Decide'
import { t } from '../i18n'
import { Markdown } from '../md'
import {
  Ago,
  Card,
  ChangeRow,
  copy,
  Dialog,
  Empty,
  Fold,
  IdeasTabs,
  Menu,
  Page,
  Ref,
  run,
  TextArea,
  useHere,
  Waiting,
  Who,
} from '../parts'
import { go, Link, usePlace } from '../router'
import { TraceView } from '../Trace'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'

export default function InboxPage({ open }: { open?: string }) {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const state = query.get('state') ?? 'new'
  const base = `/projects/${project.slug}`
  const { data, error } = useData<Input[]>(open ? base + '/inputs' : `${base}/inputs?state=${state}`)
  const { data: decisions } = useData<Decision[]>(open ? null : base + '/decisions?state=waiting')
  const job = useJob()
  const at = (s: string) => `/${project.slug}/inbox${s === 'new' ? '' : '?state=' + s}`
  if (open) {
    const i = data?.find((x) => x.ref === open)
    return (
      <Page
        title={open}
        head={<></>}
        crumbs={[
          i?.kind === 'feedback'
            ? { name: t('Feedback'), href: `/${project.slug}/feedback` }
            : { name: t('Ideas'), href: at('new') },
        ]}
      >
        {i ? (
          <One input={i} job={job} />
        ) : (
          <Waiting error={error ?? (data && Object.assign(new Error(), { code: '', status: 404 }))} />
        )}
      </Page>
    )
  }
  const ideas = data?.filter((i) => i.kind === 'idea').toSorted((a, b) => b.created - a.created)
  const waiting = ideas?.filter((i) => !i.held) ?? []
  const asks = new Set(decisions?.flatMap((d) => d.refs))
  return (
    <Page
      title={t('Ideas')}
      lead={t('Write down what comes to mind. An agent brings you ways to do it, and you choose.')}
      actions={
        edit && (
          <>
            {state === 'new' && waiting.length > 0 && (
              <Button disabled={!!job.running} onClick={() => job.start('inbox', [], prompt(project.slug))}>
                <Icon name="sparkles" />
                {t('Turn into work')}
              </Button>
            )}
          </>
        )
      }
    >
      {edit && state === 'new' && (
        <div className="stage-lit mb-9 rounded-popover border border-default px-4 py-8 sm:px-10 sm:py-12">
          <div className="mx-auto max-w-3xl">
            <h2 className="mb-5 text-center text-h1 text-balance text-strong">{t('What should get better?')}</h2>
            <Compose large />
          </div>
        </div>
      )}
      <IdeasTabs at={state} />
      <JobPanel job={job} />
      {!data && <Waiting error={error} />}
      {ideas && !ideas.length && (
        <Empty icon="inbox" title={state === 'new' ? t('No idea is waiting') : t('Nothing here now')}>
          {state === 'new' && (
            <>
              <p>{t('Write one above. An agent helps you shape it, one step at a time.')}</p>
              {project.issues === 'off' && project.repo && (
                <Link href={`/${project.slug}/settings/automation`} className="ui-btn ui-btn--secondary ui-btn--md">
                  {t('Bring in GitHub issues')}
                </Link>
              )}
            </>
          )}
        </Empty>
      )}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {ideas?.map((i) => (
          <Quote key={i.ref} i={i}>
            {asks.has(i.ref) && <Chip hue="orange">{t('Waits for you')}</Chip>}
            <Marks i={i} />
            {i.changes.length > 0 && (
              <span>
                {t('Became')} {i.changes.join(', ')}
              </span>
            )}
            {i.outcome && <span className="min-w-0 truncate">{i.outcome}</span>}
          </Quote>
        ))}
      </div>
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
  )
}

const isPull = (url: string) => /[/]pull[/]/.test(url)

function Marks({ i }: { i: Input }) {
  return (
    <>
      {i.kind === 'feedback' && <Chip hue="pink">{t('Feedback')}</Chip>}
      {i.source && <Chip hue="slate">{t(isPull(i.source) ? 'Pull request' : 'GitHub issue')}</Chip>}
      {i.held ? <Chip hue="orange">{t('Held')}</Chip> : !i.known && <Chip hue="orange">{t('From outside')}</Chip>}
      {i.feature && <span>{i.feature}</span>}
      {i.notes.length > 0 && (
        <span className="inline-flex items-center gap-1">
          <Icon name="message-square" size="xs" />
          {i.notes.length}
        </span>
      )}
    </>
  )
}

const prompt = (project: string, refs?: string) =>
  refs
    ? t(
        'In the OpenTodo Factory project “{project}”, turn {refs} into work: read it and what is near it, then propose.',
        { project, refs },
      )
    : t('In the OpenTodo Factory project “{project}”, call inbox and turn everything in it into work with propose.', {
        project,
      })

type Doing = ReturnType<typeof useJob>

/** The server's own model at work in this project, or the words for an agent when it has none. */
export function useJob() {
  const { project, status } = useHere()
  const base = `/projects/${project.slug}/jobs`
  const { data } = useData<Job[]>(base)
  const [told, setTold] = useState<string>()
  const [hidden, setHidden] = useState(0)
  const last = data?.[0]
  return {
    last:
      last && last.id !== hidden && (last.state === 'running' || Date.now() / 1000 - last.ended < 1800)
        ? last
        : undefined,
    running: last?.state === 'running',
    told,
    close: () => setTold(undefined),
    hide: () => setHidden(last?.id ?? 0),
    stop: () => run(() => ask('DELETE', base)),
    start: (kind: Job['kind'], refs: string[], forAgent: string, text = '') =>
      status.ai ? run(() => ask('POST', base, { kind, refs, text })) : setTold(forAgent),
  }
}

const TOOL: Record<string, string> = {
  project_map: 'Reads the map',
  read: 'Reads',
  search: 'Searches',
  inbox: 'Reads the inbox',
  pipeline: 'Reads the pipeline',
  findings: 'Reads the findings',
  propose: 'Writes',
  discuss: 'Writes under',
  ask: 'Asks',
  decisions: 'Reads the decisions',
  status: 'Looks at the work',
  edit_requirement: 'Edits',
  settle_finding: 'Settles',
  write_doc: 'Writes the page',
}

export function JobPanel({ job }: { job: Doing }) {
  const j = job.last
  if (!j) return null
  const running = j.state === 'running'
  const said = j.steps.filter((s) => s.what === 'said').at(-1)
  return (
    <Card className="mb-4 p-3">
      <div className="flex items-center gap-2 text-body">
        <Icon name="sparkles" className={running ? 'text-accent pulse-dot' : 'text-muted'} />
        <span className="flex-1 font-medium text-strong">
          {running
            ? t('The AI is at work')
            : j.state === 'done'
              ? t('The AI is done')
              : j.state === 'stopped'
                ? t('The AI was stopped')
                : t('The AI could not finish')}
        </span>
        <span className="text-meta text-muted tabular-nums" data-tip={t('Tokens read and written')}>
          {Math.round(j.in / 1000)}k / {Math.round(j.out / 1000)}k
        </span>
        {running ? (
          <Button size="sm" onClick={job.stop}>
            {t('Stop')}
          </Button>
        ) : (
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
            aria-label={t('Close')}
            onClick={job.hide}
          >
            <Icon name="x" />
          </button>
        )}
      </div>
      {running && (
        <ul className="mt-2 grid gap-1 text-meta text-muted">
          {j.steps
            .filter((s) => s.what !== 'said')
            .slice(-4)
            .map((s, n) => (
              <li key={n} className="truncate">
                {t(TOOL[s.what] ?? s.what)} {s.text}
              </li>
            ))}
        </ul>
      )}
      {j.error && (
        <div className="mt-2">
          <Notice tone="danger">{t(j.error)}</Notice>
        </div>
      )}
      {!running && said && (
        <div className="mt-2 max-h-80 overflow-y-auto">
          <Markdown small>{said.text}</Markdown>
        </div>
      )}
    </Card>
  )
}

export function NoKey({ prompt, onClose }: { prompt: string; onClose: () => void }) {
  const { project, status } = useHere()
  return (
    <Dialog title={t('Give this to your agent')} onClose={onClose}>
      <div className="grid grid-cols-1 gap-3 text-body">
        <p className="text-muted">
          {t(
            'This server has no AI key of its own, so an agent of yours does it: Claude Projects, Claude Code or Codex, connected to Factory.',
          )}
        </p>
        <p className="rounded-control bg-sunken p-3 text-meta select-all">{prompt}</p>
        <div className="flex flex-wrap gap-2">
          <Button data-focus variant="primary" onClick={() => copy(prompt)}>
            <Icon name="copy" />
            {t('Copy the prompt')}
          </Button>
          <Link href={`/${project.slug}/settings/connect`} className="ui-btn ui-btn--ghost ui-btn--md">
            {t('How to connect one')}
          </Link>
          {status.me!.role === 'owner' && (
            <Link href={`/${project.slug}/settings/server`} className="ui-btn ui-btn--ghost ui-btn--md">
              {t('Add an AI key')}
            </Link>
          )}
        </div>
      </div>
    </Dialog>
  )
}

const STEPS = ['The idea', 'The direction', 'The shape', 'In development', 'Out']

/** One idea on its way to being built: where it is, and the one thing to do next. */
function One({ input: i, job }: { input: Input; job: Doing }) {
  const { project, edit, status } = useHere()
  const root = `/projects/${project.slug}`
  const base = `${root}/inputs/${i.ref}`
  const { data: waiting } = useData<Decision[]>(`${root}/decisions?ref=${i.ref}`)
  const { data: trace } = useData<Trace>(i.changes.length ? `${root}/trace/${i.ref}` : null)
  const { data: images } = useData<Image[]>(`${root}/images?ref=${i.ref}`)
  const make = useMake()
  const [answer, setAnswer] = useState('')
  const [dismissing, setDismissing] = useState(false)
  const [why, setWhy] = useState('')
  const settle = (state: string, outcome = '') => run(() => ask('PUT', base, { state, outcome }))
  const asked = waiting?.filter((d) => d.state === 'open' || d.state === 'heard') ?? []
  const chosen = waiting?.filter((d) => d.state === 'decided') ?? []
  const made = trace?.changes ?? []
  const proposed = made.filter((c) => c.stage === 'proposed')
  const out = made.length > 0 && made.every((c) => c.stage === 'shipped' || c.stage === 'dropped')
  const at = made.length ? (proposed.length ? 2 : out ? 4 : 3) : chosen.length && !asked.length ? 2 : 1
  const explore = () =>
    job.start(
      'discuss',
      [i.ref],
      t(
        'In the OpenTodo Factory project “{project}”, think along about {ref} before it becomes work: read it and what is near it, then put two to four ways to answer it with ask, naming {ref} in refs.',
        { project: project.slug, ref: i.ref },
      ),
    )
  const write = () => job.start('inbox', [i.ref], prompt(project.slug, i.ref))
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-9">
      {i.state !== 'dismissed' && (
        <ol className="flex gap-1.5" aria-label={t('Where it is')}>
          {STEPS.map((name, n) => (
            <li key={name} className="min-w-0 flex-1" aria-current={n === at ? 'step' : undefined}>
              <span className={`block h-1 rounded-full ${n <= at ? 'bg-accent' : 'bg-stat-track'}`} />
              <span
                className={`mt-1.5 block truncate text-meta ${n === at ? 'font-medium text-strong' : 'text-muted max-sm:sr-only'}`}
              >
                {t(name)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div>
        <p
          className={`max-w-4xl whitespace-pre-line text-strong wrap-anywhere ${i.text.length > 160 ? 'text-h2 font-medium' : 'text-display'}`}
        >
          {i.text.length > 600 ? i.text.slice(0, 600) + '…' : i.text}
        </p>
        {i.text.length > 600 && (
          <Fold title={t('Read all of it')}>
            <Markdown small>{i.text}</Markdown>
          </Fold>
        )}
        <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
          <Who name={i.by} kind={i.byKind} />
          <Ago at={i.created} />
          <Ref>{i.ref}</Ref>
          <Marks i={{ ...i, notes: [] }} />
          {i.source && (
            <a href={i.source} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
              GitHub
            </a>
          )}
          {edit && (
            <span className="ms-auto">
              <Menu
                label={t('More')}
                items={[
                  i.state === 'new'
                    ? { name: t('Dismiss'), icon: 'x', do: () => setDismissing(true) }
                    : { name: t('Open it again'), icon: 'rotate-cw', do: () => void settle('new') },
                ]}
              >
                <Icon name="ellipsis" />
              </Menu>
            </span>
          )}
        </p>
      </div>
      <JobPanel job={job} />
      {i.held && <TurnCard turn={{ ...make.held(i), context: '', more: undefined }} />}
      {asked.map((d) => (
        <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
      ))}
      {proposed.map((c) => (
        <TurnCard key={c.ref} turn={make.proposed(c)} />
      ))}
      {i.state === 'dismissed' && (
        <Notice>{i.outcome ? t('Dismissed: {why}', { why: i.outcome }) : t('Dismissed')}</Notice>
      )}
      {i.state === 'done' && !made.length && i.outcome && <Notice>{i.outcome}</Notice>}
      {edit && !job.running && i.state === 'new' && !i.held && !asked.length && !made.length && (
        <Card className="deck-in panel--up p-6 sm:p-9">
          <h2 className="text-h1 text-strong">
            {chosen.length ? t('The direction is clear. Shall it be written up?') : t('Which way could it go?')}
          </h2>
          <p className="mt-1.5 text-prose text-muted">
            {chosen.length
              ? t('An agent turns it into requirements, tests and tasks. You read them before anything is built.')
              : t('An agent looks at what is near it in the product and brings you two to four ways, to choose one.')}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {chosen.length ? (
              <Button variant="primary" onClick={write}>
                <Icon name="sparkles" />
                {t('Write it up')}
              </Button>
            ) : (
              <>
                <Button variant="primary" onClick={explore}>
                  <Icon name="lightbulb" />
                  {t('Find ways')}
                </Button>
                <Button variant="ghost" onClick={write}>
                  {t('It is clear already: write it up')}
                </Button>
              </>
            )}
          </div>
        </Card>
      )}
      {made
        .filter((c) => c.stage !== 'proposed')
        .map((c) => (
          <Card key={c.ref} className="overflow-hidden">
            <ChangeRow change={c} />
          </Card>
        ))}
      <div className="panel overflow-hidden">
        {chosen.length > 0 && (
          <Fold title={t('What you chose')} open>
            <Decided all={chosen} />
          </Fold>
        )}
        <Fold
          title={t('Thinking it through')}
          open={!!i.notes.length && i.state === 'new' && !asked.length && !chosen.length}
          aside={i.notes.length ? <span className="text-meta text-muted">{i.notes.length}</span> : undefined}
        >
          <div className="grid grid-cols-1 gap-4">
            {i.notes.map((n, k) => (
              <article key={k} className="border-s-2 border-default ps-3">
                <header className="mb-1 flex items-center gap-2 text-meta text-muted">
                  <Who name={n.by} kind={n.byKind} />
                  <Ago at={n.at} />
                </header>
                <Markdown small>{n.text}</Markdown>
              </article>
            ))}
            {edit && i.state === 'new' && (
              <form
                className="grid grid-cols-1 gap-2"
                onSubmit={async (e) => {
                  e.preventDefault()
                  await run(() => ask('POST', base + '/notes', { text: answer }))
                  setAnswer('')
                }}
              >
                <TextArea
                  label={i.notes.length ? t('Your answer') : t('Add to it')}
                  rows={2}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  hint={
                    project.auto === 'discuss' && status.ai
                      ? t('The AI goes on from your answer by itself within a few minutes.')
                      : t('What you write here counts when it is turned into work.')
                  }
                />
                <Button type="submit" size="sm" className="justify-self-end" disabled={!answer.trim()}>
                  {t('Write')}
                </Button>
              </form>
            )}
          </div>
        </Fold>
        <Fold title={t('Pictures')} open={!!images?.length}>
          <Pictures of={i.ref} images={images ?? []} />
        </Fold>
        {made.length > 0 && (
          <Fold title={t('Its whole way')}>
            <TraceView of={i.ref} />
          </Fold>
        )}
      </div>
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
      {dismissing && (
        <Dialog
          title={t('Dismiss {ref}', { ref: i.ref })}
          onClose={() => setDismissing(false)}
          footer={
            <Button
              variant="primary"
              onClick={async () => {
                await settle('dismissed', why)
                go(`/${project.slug}/${i.kind === 'feedback' ? 'feedback' : 'inbox'}`)
              }}
            >
              {t('Dismiss')}
            </Button>
          }
        >
          <TextArea
            label={t('Why, for whoever said it')}
            data-focus
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
        </Dialog>
      )}
    </div>
  )
}
