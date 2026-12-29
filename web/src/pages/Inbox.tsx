import { useState } from 'react'
import { AddInput } from '../AddInput'
import { ask, useData, type Input, type Job } from '../api'
import { t } from '../i18n'
import { Markdown } from '../md'
import {
  Ago,
  Card,
  copy,
  Dialog,
  Empty,
  Menu,
  Page,
  Ref,
  run,
  Section,
  Tabs,
  TextArea,
  useHere,
  Waiting,
  Who,
} from '../parts'
import { go, Link, usePlace } from '../router'
import { Said, TraceView } from '../Trace'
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
  const [adding, setAdding] = useState(false)
  const job = useJob()
  const at = (s: string) => `/${project.slug}/inbox${s === 'new' ? '' : '?state=' + s}`
  if (open) {
    const i = data?.find((x) => x.ref === open)
    return (
      <Page title={open} crumbs={[{ name: t('Inbox'), href: at('new') }]}>
        {i ? (
          <One input={i} job={job} />
        ) : (
          <Waiting error={error ?? (data && Object.assign(new Error(), { code: '', status: 404 }))} />
        )}
      </Page>
    )
  }
  const waiting = data?.filter((i) => !i.held) ?? []
  return (
    <Page
      title={t('Inbox')}
      actions={
        edit && (
          <>
            {state === 'new' && waiting.length > 0 && (
              <Button size="sm" disabled={!!job.running} onClick={() => job.start('inbox', [], prompt(project.slug))}>
                <Icon name="sparkles" />
                {t('Turn into work')}
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              {t('Add an idea')}
            </Button>
          </>
        )
      }
    >
      <Tabs
        at={state}
        tabs={[
          { id: 'new', name: t('To do'), href: at('new') },
          { id: 'done', name: t('Became work'), href: at('done') },
          { id: 'dismissed', name: t('Dismissed'), href: at('dismissed') },
        ]}
      />
      <JobPanel job={job} />
      {!data && <Waiting error={error} />}
      {data && !data.length && (
        <Empty icon="inbox" title={state === 'new' ? t('The inbox is empty') : t('Nothing here now')}>
          {state === 'new' && (
            <>
              <p>
                {t(
                  'Everything raw goes here: ideas, what people say about a feature, GitHub issues. An agent turns it into requirements and tells you of duplicates and contradictions.',
                )}
              </p>
              {project.issues === 'off' && project.repo && (
                <Link href={`/${project.slug}/settings/automation`} className="ui-btn ui-btn--secondary ui-btn--md">
                  {t('Bring in GitHub issues')}
                </Link>
              )}
            </>
          )}
        </Empty>
      )}
      <ul className="grid grid-cols-1 gap-2">
        {data?.map((i) => (
          <li key={i.ref}>
            <Link
              href={`/${project.slug}/inbox/${i.ref}`}
              className="block rounded-card border border-default bg-surface p-3 hover:border-strong"
            >
              <span className="line-clamp-3 text-body whitespace-pre-line text-default wrap-anywhere">{i.text}</span>
              <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
                <Who name={i.by} kind={i.byKind} />
                <Ref>{i.ref}</Ref>
                <Marks i={i} />
                {i.changes.length > 0 && (
                  <span>
                    {t('Became')} {i.changes.join(', ')}
                  </span>
                )}
                {i.outcome && <span className="min-w-0 truncate">{i.outcome}</span>}
                <span className="ms-auto">
                  <Ago at={i.created} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {adding && <AddInput onClose={() => setAdding(false)} />}
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
  )
}

function Marks({ i }: { i: Input }) {
  return (
    <>
      <Chip hue={i.kind === 'feedback' ? 'pink' : 'yellow'}>{i.kind === 'feedback' ? t('Feedback') : t('Idea')}</Chip>
      {i.source && <Chip hue="slate">{t('GitHub issue')}</Chip>}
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

function One({ input: i, job }: { input: Input; job: Doing }) {
  const { project, edit, status } = useHere()
  const base = `/projects/${project.slug}/inputs/${i.ref}`
  const [answer, setAnswer] = useState('')
  const [dismissing, setDismissing] = useState(false)
  const [why, setWhy] = useState('')
  const settle = (state: string, outcome = '') => run(() => ask('PUT', base, { state, outcome }))
  return (
    <div className="grid grid-cols-1 gap-6">
      <JobPanel job={job} />
      {i.held && (
        <Notice
          tone="warning"
          action={
            edit && (
              <Button size="sm" onClick={() => run(() => ask('POST', base + '/in'))}>
                {t('Let it in')}
              </Button>
            )
          }
        >
          {t(
            'Someone from outside wrote this. Agents work here without your yes, so they do not see it until you let it in.',
          )}
        </Notice>
      )}
      <Card className="p-4">
        <Said input={i} />
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-soft pt-3">
          <span className="me-auto flex flex-wrap items-center gap-2 text-meta text-muted">
            <Marks i={{ ...i, feature: '', notes: [] }} />
          </span>
          {edit && i.state === 'new' && !i.held && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDismissing(true)}>
                {t('Dismiss')}
              </Button>
              <Button
                size="sm"
                disabled={job.running}
                onClick={() =>
                  job.start(
                    'discuss',
                    [i.ref],
                    t(
                      'In the OpenTodo Factory project “{project}”, think along about {ref} before it becomes work: write two or three ways to answer it, with what each costs and which you would take, using discuss.',
                      { project: project.slug, ref: i.ref },
                    ),
                  )
                }
              >
                <Icon name="lightbulb" />
                {t('Brainstorm')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={job.running}
                onClick={() => job.start('inbox', [i.ref], prompt(project.slug, i.ref))}
              >
                <Icon name="sparkles" />
                {t('Turn into work')}
              </Button>
            </>
          )}
          {edit && i.state !== 'new' && (
            <Menu
              label={t('More')}
              items={[{ name: t('Open it again'), icon: 'rotate-cw', do: () => void settle('new') }]}
            >
              <Icon name="ellipsis" />
            </Menu>
          )}
        </div>
      </Card>
      <Section title={t('Thinking it through')} count={i.notes.length || undefined}>
        <div className="grid grid-cols-1 gap-4">
          {i.notes.map((n, k) => (
            <article
              key={k}
              className={`rounded-card border border-default p-4 ${n.byKind === 'human' ? 'bg-sunken' : 'bg-surface'}`}
            >
              <header className="mb-2 flex items-center gap-2 text-meta text-muted">
                <Who name={n.by} kind={n.byKind} />
                <span className="ms-auto">
                  <Ago at={n.at} />
                </span>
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
      </Section>
      {i.changes.length > 0 && (
        <Section title={t('What became of it')}>
          <TraceView of={i.ref} />
        </Section>
      )}
      {i.outcome && <p className="text-body text-muted">{i.outcome}</p>}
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
                go(`/${project.slug}/inbox`)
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
