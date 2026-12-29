import { useState } from 'react'
import { ask, useData, type Decision, type Image, type Input, type Job, type Trace } from '../api'
import { AddInput } from '../AddInput'
import { Decided, Pictures, TurnCard, useMake } from '../Decide'
import { DropPictures } from '../Drop'
import { Conversation, HandOver, InLine, InputList } from '../Hand'
import { HandOff } from '../HandOff'
import { t } from '../i18n'
import { Box, Comment, Head, isPull, Label, Row, Sheet, State, useAreas, Verdict } from '../List'
import { Markdown } from '../md'
import { Ago, Card, copy, Dialog, Empty, IdeasTabs, Menu, Page, run, TextArea, useHere, Waiting } from '../parts'
import { plain, tidy } from '../plain'
import { isAlert, useQueue } from '../queue'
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
  const [handing, setHanding] = useState<string[]>()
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
  const asks = new Set(decisions?.flatMap((d) => d.refs))
  return (
    <Page
      title={t('Ideas')}
      actions={
        edit && (
          <>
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
        <InputList
          title={state === 'new' ? t('To shape') : state === 'done' ? t('Became work') : t('Dismissed')}
          inputs={ideas}
          hand={edit && state === 'new' ? setHanding : undefined}
          label={(i) => asks.has(i.ref) && <Label hue="orange">{t('Waits for you')}</Label>}
        />
      )}
      {adding && <AddInput open kind="idea" onClose={() => setAdding(false)} />}
      {handing && <HandOff refs={handing} inputs onClose={() => setHanding(undefined)} />}
    </Page>
  )
}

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
  const { project } = useHere()
  return (
    <Dialog title={t('Give this to Claude')} onClose={onClose}>
      <div className="grid grid-cols-1 gap-3 text-body">
        <p className="text-muted">
          {t(
            'Paste it where Claude is connected to Factory: a Claude project, Claude Code, or Codex. What it writes shows up here by itself.',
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
        </div>
      </div>
    </Dialog>
  )
}

const STEPS = ['The idea', 'The direction', 'The shape', 'In development', 'Out']

/** One idea on its way to being built: where it is, and the one thing to do next. */
function One({ input: i, job }: { input: Input; job: Doing }) {
  const { project, edit } = useHere()
  const { find } = useQueue()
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
  const { title, rest } = plain(i.text)
  const alert = isAlert(i)
  const line = find(i.ref)
  const answer = i.notes.findLast((n) => n.byKind === 'agent')
  const state =
    i.state === 'dismissed'
      ? ({ name: t('Dismissed'), icon: 'circle-slash', hue: 'slate' } as const)
      : i.state === 'done'
        ? ({ name: t('Became work'), icon: 'circle-check', hue: 'green' } as const)
        : alert
          ? ({ name: t('Automatic alert'), icon: 'bell', hue: 'slate' } as const)
          : ({ name: t(i.kind === 'idea' ? 'Idea' : 'Feedback'), icon: 'circle-dot', hue: 'violet' } as const)
  const number = /\/(?:pull|issues)\/(\d+)/.exec(i.source)?.[1]
  return (
    <>
      <DropPictures of={i.ref} />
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
        <JobPanel job={job} />
        {i.state === 'dismissed' && (
          <Notice>{i.outcome ? t('Dismissed: {why}', { why: i.outcome }) : t('Dismissed')}</Notice>
        )}
        {i.state === 'done' && !made.length && i.outcome && <Notice>{i.outcome}</Notice>}
        {proposed.map((c) => (
          <TurnCard key={c.ref} turn={make.proposed(c)} />
        ))}
        {made.length > proposed.length && (
          <Box title={t('What came of it')} count={made.length - proposed.length}>
            {made
              .filter((c) => c.stage !== 'proposed')
              .map((c) => (
                <li key={c.ref} className="border-t border-soft first:border-0">
                  <Row change={c} />
                </li>
              ))}
          </Box>
        )}
        {i.held && <TurnCard turn={{ ...make.held(i), context: '', more: undefined, by: undefined }} />}
        {asked.map((d) => (
          <TurnCard key={d.ref} turn={{ ...make.decision(d), more: undefined }} />
        ))}
        {line && !i.held ? (
          <InLine item={line} talk={i.notes} />
        ) : (
          i.state === 'new' &&
          !i.held &&
          !asked.length &&
          edit && (
            <Verdict
              hue="violet"
              title={
                answer ? t('{name} answered. What shall happen?', { name: answer.by }) : t('What shall happen with it?')
              }
              said={
                alert
                  ? t('A program of the repository reports it. An agent can find out what is wrong, and repair it.')
                  : t(
                      'Have it built, or have an agent look into it and come back with ways to go. You can also just write below.',
                    )
              }
              foot={
                <HandOver
                  brief
                  refs={[i.ref]}
                  more={
                    <Button variant="ghost" onClick={() => setDismissing(true)}>
                      {t('Dismiss')}
                    </Button>
                  }
                />
              }
            />
          )
        )}
        <Comment by={i.by} kind={i.byKind} at={i.created}>
          <Markdown small>{rest || tidy(i.text)}</Markdown>
          {images && images.length > 0 && <Pictures of={i.ref} images={images} />}
        </Comment>
        {chosen.length > 0 && (
          <Box title={t('What you chose')}>
            <li>
              <Decided all={chosen} />
            </li>
          </Box>
        )}
        <Conversation of={i.ref} talk={i.notes} closed={i.state !== 'new'} />
        {edit && !images?.length && <Pictures of={i.ref} images={[]} />}
      </Sheet>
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
