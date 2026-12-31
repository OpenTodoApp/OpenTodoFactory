import { useState, type ReactNode } from 'react'
import { ask, useData, type Decision, type Image, type Input, type Job, type Trace } from '../api'
import { Bar, Stands } from '../Bar'
import { Pictures, useMake } from '../Decide'
import { Chat, useChat } from '../Chat'
import { DropPictures } from '../Drop'
import { Markable } from '../Marks'
import { useFacts, type About } from '../Facts'
import { InputList, useInLine, useTell } from '../Hand'
import { HandOff } from '../HandOff'
import { many, t } from '../i18n'
import { Box, isPull, Label, OnlyTag, Row, Sheet, Title } from '../List'
import { InputLine } from '../Line'
import { Elsewhere, Markdown } from '../md'
import { Ago, Card, copy, Dialog, Empty, IdeasTabs, Page, run, TextArea, useHere, Waiting } from '../parts'
import { open as toBuild, Pieces, useSteps } from '../Pieces'
import { plain, tidy } from '../plain'
import { useQueue } from '../queue'
import { go, Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { toClear, Understood, understood } from '../Understood'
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
  const tag = query.get('tag')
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
  const ideas = data
    ?.filter((i) => i.kind === 'idea' && (!tag || i.tags.includes(tag)))
    .toSorted((a, b) => b.created - a.created)
  const asks = new Set(decisions?.flatMap((d) => d.refs))
  return (
    <Page title={t('Ideas')}>
      <IdeasTabs at={state} />
      {tag && <OnlyTag tag={tag} href={`/${project.slug}/inbox`} />}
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
      {edit && (
        <Bar
          state={
            state === 'new' &&
            !!ideas?.length && (
              <Stands icon="lightbulb" hue="yellow">
                {many('One idea to shape|{n} ideas to shape', ideas.length)}
              </Stands>
            )
          }
        >
          <Button size="lg" variant="primary" onClick={() => go(`/${project.slug}/new`)}>
            <Icon name="plus" />
            {t('New idea')}
          </Button>
        </Bar>
      )}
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
  split: 'Divides',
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

/** One idea or feedback: what was said, how far it is, and in the bar the one thing to do next. */
function One({ input: i, job }: { input: Input; job: Doing }) {
  const { project, edit } = useHere()
  const root = `/projects/${project.slug}`
  const base = `${root}/inputs/${i.ref}`
  const { data: waiting } = useData<Decision[]>(`${root}/decisions?ref=${i.ref}`)
  const { data: trace } = useData<Trace>(i.changes.length ? `${root}/trace/${i.ref}` : null)
  const { data: images } = useData<Image[]>(`${root}/images?ref=${i.ref}`)
  const make = useMake()
  const [dismissing, setDismissing] = useState(false)
  const [why, setWhy] = useState('')
  const [missing, setMissing] = useState(false)
  const settle = (state: string, outcome = '') => run(() => ask('PUT', base, { state, outcome }))
  const asked = waiting?.find((d) => d.state === 'open' || d.state === 'heard')
  const made = trace?.changes ?? []
  const proposed = made.find((c) => c.stage === 'proposed')
  const { title, rest } = plain(i.text)
  const { facts, dialog } = useFacts(
    i,
    edit
      ? (more: Partial<About>) => {
          const { feature, tags, refs, links } = i
          void run(() => ask('PUT', base + '/about', { feature, tags, refs, links, ...more }))
        }
      : undefined,
    i.kind,
    i.ref,
  )
  // Those the text shows are not shown again under it.
  const loose = images?.filter((x) => i.split || !i.text.includes(`](image:${x.id})`))
  const inLine = useInLine(useQueue().find(i.ref), i.notes)
  const { tell } = useTell()
  const [busy, setBusy] = useState(false)
  const back = understood(i.notes)
  const chat = useChat({ of: i.ref, talk: i.notes, decisions: waiting ?? [], closed: i.state !== 'new' })
  const answer = i.notes.findLast((n) => n.byKind === 'agent')
  const press = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
  }
  /** What they said yes to was answered, or nothing is needed from them: it is closed, or goes on; it is not built again. */
  const calm = i.state === 'new' && !!i.notes.at(-1)?.calm
  const settled = calm || (!!answer && i.notes.some((n) => n.wish === 'go' && n.id < answer.id))
  const notYet = (
    <Button size="lg" className="shrink-0 whitespace-nowrap" disabled={busy} onClick={() => setMissing(true)}>
      {t('Not done yet')}
    </Button>
  )
  const closing = (
    <>
      {notYet}
      <Button
        size="lg"
        variant={calm ? undefined : 'primary'}
        disabled={busy}
        data-tip={t('It is kept with its answer, and no longer waits for you.')}
        onClick={() => press(() => settle('done'))}
      >
        <Icon name="check" />
        {t('Close it')}
      </Button>
    </>
  )
  const number = /\/(?:pull|issues)\/(\d+)/.exec(i.source)?.[1]
  const hand = (wish: 'go' | 'look') => press(() => tell([i.ref], '', wish))
  const steps = useSteps(i)
  const pieces = i.state === 'new' ? toBuild(i.split).length : 0
  const [letIn] = make.held(i).choices
  const lead = (href: string, name: string) => (
    <Link href={`/${project.slug}/${href}`} className="ui-btn ui-btn--primary ui-btn--lg">
      {name}
    </Link>
  )
  const { state, acts, undo }: { state: ReactNode; acts?: ReactNode; undo?: ReactNode } = i.held
    ? {
        state: (
          <Stands icon="inbox" hue="yellow">
            {t('From outside. Shall agents take it up?')}
          </Stands>
        ),
        acts: (
          <>
            <Button size="lg" onClick={() => setDismissing(true)}>
              {t('Dismiss')}
            </Button>
            <Button size="lg" variant="primary" disabled={busy} onClick={() => press(letIn.do)}>
              {letIn.label}
            </Button>
          </>
        ),
      }
    : asked
      ? {
          state: (
            <Stands icon="circle-help" hue="orange">
              {asked.step ? t('A step waits for you') : t('A choice waits for you')}
            </Stands>
          ),
          acts: lead('decisions/' + asked.ref, asked.step ? t('See the step') : t('Answer it')),
        }
      : pieces
        ? {
            state: (
              <Stands icon="list-checks" hue="orange">
                {t('Divided well?')}
              </Stands>
            ),
            acts: (
              <Button
                size="lg"
                variant="primary"
                disabled={steps.busy}
                data-tip={t('This is your yes: each piece becomes an entry of its own, and an agent makes it.')}
                onClick={() => void steps.step('yes')}
              >
                <Icon name="play" />
                {many('Build this one|Build these {n}', pieces)}
              </Button>
            ),
          }
        : proposed
          ? {
              state: (
                <Stands icon="bell" hue="orange">
                  {t('Waits for your yes')}
                </Stands>
              ),
              acts: lead('changes/' + proposed.ref, t('Look at the proposal')),
            }
          : i.state === 'dismissed'
            ? {
                state: (
                  <Stands icon="circle-slash" hue="slate">
                    {i.outcome ? t('Dismissed: {why}', { why: i.outcome }) : t('Dismissed')}
                  </Stands>
                ),
                undo: edit && (
                  <Button size="lg" disabled={busy} onClick={() => press(() => settle('new'))}>
                    {t('Open it again')}
                  </Button>
                ),
              }
            : i.state === 'done'
              ? {
                  state: (
                    <Stands icon="circle-check" hue="green">
                      {made.length || i.split ? t('Became work') : t('Done')}
                    </Stands>
                  ),
                  undo: edit && !made.length && !i.split && notYet,
                }
              : (inLine ??
                (i.split && {
                  state: (
                    <Stands icon="message-square" hue="cyan">
                      {t('There is something to talk about')}
                    </Stands>
                  ),
                }) ?? {
                  undo: edit && calm && closing,
                  state: back ? (
                    back.unclear ? (
                      <Stands icon="bell" hue="orange">
                        {toClear(back.unclear)}
                      </Stands>
                    ) : (
                      <Stands icon="bell" hue="orange">
                        {t('Is it understood?')}
                      </Stands>
                    )
                  ) : calm ? (
                    <Stands icon="circle-check" hue="green">
                      {t('Nothing is needed from you')}
                    </Stands>
                  ) : settled ? (
                    <Stands icon="message-square" hue="cyan">
                      {t('{name} answered. Is it done?', { name: answer!.by.replace(/( \(|, ).*$/, '') })}
                    </Stands>
                  ) : answer ? (
                    <Stands icon="message-square" hue="cyan">
                      {t('{name} answered. What shall happen?', { name: answer.by.replace(/( \(|, ).*$/, '') })}
                    </Stands>
                  ) : (
                    <Stands icon="circle-dot" hue="violet">
                      {t('What shall happen with it?')}
                    </Stands>
                  ),
                  acts: back ? (
                    <Button
                      size="lg"
                      variant="primary"
                      disabled={busy || back.unclear > 0}
                      data-tip={t('This is your yes: an agent makes it, and you are asked to check it.')}
                      onClick={() => hand('go')}
                    >
                      <Icon name="check" />
                      {t('Understood, build it')}
                    </Button>
                  ) : settled ? (
                    closing
                  ) : (
                    <>
                      {answer && (
                        <Button size="lg" variant="ghost" onClick={() => setDismissing(true)}>
                          {t('Dismiss')}
                        </Button>
                      )}
                      <Button
                        size="lg"
                        disabled={busy}
                        data-tip={t(
                          'An agent finds out what is behind it and comes back with ways to go. Nothing is built.',
                        )}
                        onClick={() => hand('look')}
                      >
                        {t('Look into it first')}
                      </Button>
                      <Button
                        size="lg"
                        variant="primary"
                        disabled={busy}
                        data-tip={t('This is your yes: an agent makes it, and you are asked to check it.')}
                        onClick={() => hand('go')}
                      >
                        <Icon name="play" />
                        {t('Build it')}
                      </Button>
                    </>
                  ),
                })
  return (
    <Markable value={chat.write}>
      <DropPictures of={i.ref} />
      <div className="grid grid-cols-1 gap-7">
        <Title name={title} number={i.ref}>
          <p className="text-body">
            {t('by {who}', { who: i.by })}, <Ago at={i.created} />
          </p>
        </Title>
        {i.state !== 'dismissed' && <InputLine i={i} made={made} />}
        {i.state !== 'dismissed' && <Understood talk={i.notes} open={i.state === 'new' && !i.held} />}
        <Sheet
          facts={[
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
          ]}
          wide={facts}
        >
          <JobPanel job={job} />
          {i.state === 'done' && !made.length && !i.split && i.outcome && <Notice>{i.outcome}</Notice>}
          {i.split ? <Pieces i={i} steps={steps} /> : <Markdown>{rest || tidy(i.text)}</Markdown>}
          {(edit || !!loose?.length) && <Pictures of={i.ref} images={loose ?? []} />}
          {made.length > 0 && (
            <Box title={t('What came of it')} count={made.length}>
              {made.map((c) => (
                <li key={c.ref} className="border-t border-soft first:border-0">
                  <Row change={c} />
                </li>
              ))}
            </Box>
          )}
        </Sheet>
      </div>
      <Chat chat={chat} />
      <Bar
        here={i.ref}
        over={i.state !== 'new' || calm}
        field={
          missing
            ? {
                label: t('What is not done yet?'),
                send: (text) => tell([i.ref], text, '', t('It is in line for an agent.')),
                close: () => setMissing(false),
              }
            : undefined
        }
        undo={undo}
        state={state}
        chat={chat}
        menu={[
          edit &&
            i.state === 'new' &&
            !!i.split &&
            i.split.pieces.every((p) => !p.became) && {
              name: t('Keep it whole'),
              icon: 'layers',
              do: () => void steps.step('whole'),
            },
          edit &&
            (i.state === 'new'
              ? { name: t('Dismiss'), icon: 'x', do: () => setDismissing(true) }
              : { name: t('Open it again'), icon: 'rotate-cw', do: () => void settle('new') }),
        ]}
      >
        {i.state === 'new' && !asked && !proposed && <Elsewhere text={i.notes.at(-1) === answer ? answer?.text : ''} />}
        {edit && acts}
      </Bar>
      {dialog}
      {dismissing && (
        <Dialog
          title={t('Dismiss {ref}', { ref: i.ref })}
          onClose={() => setDismissing(false)}
          footer={
            <Button
              variant="primary"
              onClick={async () => {
                if ((await settle('dismissed', why)) !== undefined) setDismissing(false)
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
    </Markable>
  )
}
