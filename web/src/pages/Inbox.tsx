import { useState } from 'react'
import { ask, useData, type Decision, type Image, type Input, type Job, type Trace } from '../api'
import { AddInput } from '../AddInput'
import { Decided, Pictures, TurnCard, useMake } from '../Decide'
import { t } from '../i18n'
import { Box, Comment, Head, InputRow, isPull, Label, Row, Sheet, State, Talk, useAreas, Verdict } from '../List'
import { Markdown } from '../md'
import { Ago, Card, copy, Dialog, Empty, IdeasTabs, Menu, Page, run, TextArea, useHere, Waiting } from '../parts'
import { plain } from '../plain'
import { go, Link, usePlace } from '../router'
import { Button } from '../ui/Button'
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
  const [adding, setAdding] = useState(false)
  if (open) {
    const i = data?.find((x) => x.ref === open)
    return (
      <Page title={open} head={<></>}>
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
      actions={
        edit && (
          <>
            {state === 'new' && waiting.length > 0 && (
              <Button disabled={!!job.running} onClick={() => job.start('inbox', [], prompt(project.slug))}>
                <Icon name="sparkles" />
                {t('Turn into work')}
              </Button>
            )}
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              {t('New idea')}
            </Button>
          </>
        )
      }
    >
      <IdeasTabs at={state} />
      <JobPanel job={job} />
      {!data && <Waiting error={error} />}
      {ideas && !ideas.length && (
        <Empty icon="inbox" title={state === 'new' ? t('No idea is waiting') : t('Nothing here now')}>
          {state === 'new' && (
            <>
              <p>{t('Write down what comes to mind. An agent brings you ways to do it, and you choose.')}</p>
              {project.issues === 'off' && project.repo && (
                <Link href={`/${project.slug}/settings/automation`} className="ui-btn ui-btn--secondary ui-btn--md">
                  {t('Bring in GitHub issues')}
                </Link>
              )}
            </>
          )}
        </Empty>
      )}
      {!!ideas?.length && (
        <Box
          title={state === 'new' ? t('To shape') : state === 'done' ? t('Became work') : t('Dismissed')}
          count={ideas.length}
        >
          {ideas.map((i) => (
            <li key={i.ref} className="border-t border-soft first:border-0">
              <InputRow input={i}>{asks.has(i.ref) && <Label hue="orange">{t('Waits for you')}</Label>}</InputRow>
            </li>
          ))}
        </Box>
      )}
      {adding && <AddInput open kind="idea" onClose={() => setAdding(false)} />}
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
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
  const areas = useAreas()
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
  const { title, rest } = plain(i.text)
  const state =
    i.state === 'dismissed'
      ? ({ name: t('Dismissed'), icon: 'circle-slash', hue: 'slate' } as const)
      : i.state === 'done'
        ? ({ name: t('Became work'), icon: 'circle-check', hue: 'green' } as const)
        : ({ name: t(i.kind === 'idea' ? 'Idea' : 'Feedback'), icon: 'circle-dot', hue: 'violet' } as const)
  const number = /\/(?:pull|issues)\/(\d+)/.exec(i.source)?.[1]
  return (
    <>
      <Head
        title={title}
        number={i.ref}
        state={<State {...state} />}
        actions={
          edit && (
            <Menu
              label={t('More')}
              className="ui-btn ui-btn--secondary ui-btn--icon ui-btn--md"
              items={[
                i.state === 'new'
                  ? { name: t('Dismiss'), icon: 'x', do: () => setDismissing(true) }
                  : { name: t('Open it again'), icon: 'rotate-cw', do: () => void settle('new') },
              ]}
            >
              <Icon name="ellipsis" />
            </Menu>
          )
        }
      >
        <span>
          {t('by {who}', { who: i.by })}, <Ago at={i.created} />
        </span>
      </Head>
      <div className="mb-5 border-b border-default" />
      <Sheet
        facts={[
          i.state !== 'dismissed' && [
            t('Where it is'),
            <ol key="steps" className="grid w-full gap-1">
              {STEPS.map((name, n) => (
                <li
                  key={name}
                  aria-current={n === at ? 'step' : undefined}
                  className={`flex items-center gap-2 ${n === at ? 'font-medium text-strong' : 'text-muted'}`}
                >
                  <Icon
                    name={n < at || out ? 'circle-check' : n === at ? 'circle-dot' : 'circle-dashed'}
                    className={n < at || out ? 'text-success' : n === at ? 'text-accent' : ''}
                  />
                  {t(name)}
                </li>
              ))}
            </ol>,
          ],
          !!i.feature && [
            t('About'),
            <span key="about" className="flex flex-wrap items-center gap-2">
              {areas([i.feature]).map((a) => (
                <Label key={a}>{a}</Label>
              ))}
              <Link href={`/${project.slug}/features/${i.feature}`} className="text-accent hover:underline">
                {i.feature}
              </Link>
            </span>,
          ],
          !!i.source && [
            t('Came from'),
            <a
              key="source"
              href={i.source}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent hover:underline"
            >
              {t(isPull(i.source) ? 'Pull request' : 'GitHub issue')} {number && '#' + number}
            </a>,
          ],
          made.length > 0 && [
            t('Became'),
            made.map((c) => (
              <Link key={c.ref} href={`/${project.slug}/changes/${c.ref}`} className="text-accent hover:underline">
                {c.ref}
              </Link>
            )),
          ],
        ]}
      >
        <Comment by={i.by} kind={i.byKind} at={i.created}>
          <Markdown small>{rest || i.text}</Markdown>
          {images && images.length > 0 && <Pictures of={i.ref} images={images} />}
        </Comment>
        {i.notes.map((n, k) => (
          <Comment key={k} by={n.by} kind={n.byKind} at={n.at}>
            <Markdown small>{n.text}</Markdown>
          </Comment>
        ))}
        {chosen.length > 0 && (
          <Box title={t('What you chose')}>
            <li>
              <Decided all={chosen} />
            </li>
          </Box>
        )}
        {i.state === 'dismissed' && (
          <Notice>{i.outcome ? t('Dismissed: {why}', { why: i.outcome }) : t('Dismissed')}</Notice>
        )}
        {i.state === 'done' && !made.length && i.outcome && <Notice>{i.outcome}</Notice>}
        {made.length > 0 && (
          <Box title={t('What came of it')} count={made.length}>
            {made.map((c) => (
              <li key={c.ref} className="border-t border-soft first:border-0">
                <Row change={c} />
              </li>
            ))}
          </Box>
        )}
        <JobPanel job={job} />
        {i.held && <TurnCard turn={{ ...make.held(i), context: '', more: undefined, by: undefined }} />}
        {asked.map((d) => (
          <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
        ))}
        {proposed.map((c) => (
          <TurnCard key={c.ref} turn={make.proposed(c)} />
        ))}
        {edit && !job.running && i.state === 'new' && !i.held && !asked.length && !made.length && (
          <Verdict
            hue="violet"
            title={chosen.length ? t('The direction is clear. Shall it be written up?') : t('Which way could it go?')}
            said={
              chosen.length
                ? t('An agent turns it into requirements, tests and tasks. You read them before anything is built.')
                : t('An agent looks at what is near it in the product and brings you two to four ways, to choose one.')
            }
            foot={
              <div className="flex flex-wrap gap-2">
                {!chosen.length && (
                  <Button variant="primary" onClick={explore}>
                    {t('Find ways')}
                  </Button>
                )}
                <Button variant={chosen.length ? 'primary' : 'secondary'} onClick={write}>
                  {chosen.length ? t('Write it up') : t('It is clear already: write it up')}
                </Button>
              </div>
            }
          />
        )}
        {edit && i.state === 'new' && (
          <Talk
            label={t('Add to it')}
            hint={
              project.auto === 'discuss' && status.ai
                ? t('The AI goes on from your answer by itself within a few minutes.')
                : t('What you write here counts when it is turned into work.')
            }
            send={(text) => run(() => ask('POST', base + '/notes', { text }))}
          />
        )}
        {edit && !images?.length && <Pictures of={i.ref} images={[]} />}
      </Sheet>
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
    </>
  )
}
