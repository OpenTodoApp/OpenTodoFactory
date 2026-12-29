// The first thing on a change: what the person has to do about it, step by step, with the buttons to answer; and, apart
// from that, what the agents still have to do.
import { useState, type ReactNode } from 'react'
import { ask, type Ask, type Change, type FullChange } from './api'
import { Answers, useMake } from './Decide'
import { many, t } from './i18n'
import { TONE, type Check } from './List'
import { inline } from './md'
import { need, openPull, theirs } from './need'
import { run, TextArea, useHere } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

/** Something to try: the steps, what they should see, and what they saw. */
function Try({ of: a, ref_, n }: { of: Ask; ref_: string; n: number }) {
  const { project, edit } = useHere()
  const [wrong, setWrong] = useState<string>()
  const [busy, setBusy] = useState(false)
  const answer = async (body: object, said: string) => {
    setBusy(true)
    await run(() => ask('POST', `/projects/${project.slug}/changes/${ref_}/answer`, { line: a.line, ...body }), said)
    setBusy(false)
  }
  return (
    <li className="flex gap-3 border-t border-soft px-4 py-4">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-hue-soft text-meta font-semibold text-hue">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="max-w-3xl text-body font-medium text-strong wrap-anywhere">{inline(a.text, true)}</p>
        {a.steps.length > 0 && (
          <ol className="mt-2 grid max-w-3xl list-decimal gap-1 ps-5 text-body wrap-anywhere marker:text-muted">
            {a.steps.map((s, i) => (
              <li key={i}>{inline(s, true)}</li>
            ))}
          </ol>
        )}
        {a.expect && (
          <p className="mt-2 flex max-w-3xl gap-2 text-body wrap-anywhere">
            <Icon name="circle-check" className="mt-[3px] text-success" />
            <span>
              <span className="font-medium text-strong">{t('What you should see:')}</span> {inline(a.expect, true)}
            </span>
          </p>
        )}
        {a.guess && (
          <p className="mt-2 text-meta text-muted">
            {t('The agents did not say whose this is. It reads as if only a person could do it.')}
          </p>
        )}
        {edit &&
          (wrong === undefined ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => answer({ works: true }, t('Good. It is done.'))}>
                <Icon name="check" />
                {t('It works')}
              </Button>
              <Button disabled={busy} onClick={() => setWrong('')}>
                <Icon name="triangle-alert" />
                {t('Something is wrong')}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                data-tip={t('It moves to what the agents still have to do.')}
                onClick={() => answer({ agent: true }, t('It is the agents’ now.'))}
              >
                <Icon name="bot" />
                {t('This is for an agent')}
              </Button>
            </div>
          ) : (
            <form
              className="mt-3 grid max-w-3xl gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (wrong.trim()) void answer({ text: wrong }, t('The agents know, and give it back once it is fixed.'))
              }}
            >
              <TextArea
                label={t('What did you see?')}
                autoFocus
                rows={3}
                value={wrong}
                onChange={(e) => setWrong(e.target.value)}
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={!wrong.trim() || busy}>
                  {t('Send')}
                </Button>
                <Button variant="ghost" onClick={() => setWrong(undefined)}>
                  {t('Cancel')}
                </Button>
              </div>
            </form>
          ))}
      </div>
    </li>
  )
}

/** The open tasks that are not the person's, each up to how it is checked. */
const agentTasks = (c: FullChange) =>
  c.taskList
    .split('\n')
    .filter((l) => /^\s*[-*]\s+\[ \]\s/.test(l) && !c.asks?.some((a) => a.line === l))
    .map((l) =>
      l
        .replace(/^\s*[-*]\s+\[ \]\s+(\d+(\.\d+)*\.?\s+)?(@agent\b:?\s*)?/i, '')
        .replace(/\s*\b(Verif(y|ied)|Expect)\b[\s\S]*$/, ''),
    )

export function Yours({
  c,
  others = [],
  hand,
  release,
}: {
  c: FullChange
  others?: Change[]
  hand: () => void
  release: () => void
}) {
  const { project, edit } = useHere()
  const make = useMake()
  const now = need(c)
  if (c.stage === 'dropped') return null
  const link = (ref: string) => (
    <Link key={ref} href={`/${project.slug}/changes/${ref}`} className="text-accent hover:underline">
      {ref}
    </Link>
  )
  const pr = openPull(c)
  const merged = c.links.some((l) => l.kind === 'pr' && l.state === 'merged')
  const q = c.quality
  const early = c.stage === 'proposed' || c.stage === 'next' || c.stage === 'backlog'
  const over = c.stage === 'shipped'
  const asks = early ? [] : (c.asks ?? [])
  const rest = early || over ? [] : agentTasks(c)
  const checks: (Check | false)[] = [
    c.waits.length > 0 && {
      tone: 'warn',
      title: t('It waits for something else'),
      said: (
        <span className="flex flex-wrap gap-x-2">
          {t('These have to go out first:')} {c.waits.map(link)}
        </span>
      ),
    },
    !over &&
      others.length > 0 && {
        tone: 'warn',
        title: t('Other work touches the same features'),
        said: (
          <span className="flex flex-wrap gap-x-2">
            {others.slice(0, 5).map((x) => link(x.ref))}
            {others.length > 5 && t('and {n} more', { n: others.length - 5 })}
          </span>
        ),
      },
    !early &&
      (pr
        ? { tone: 'open', title: t('A pull request is open'), said: pr.title }
        : merged
          ? { tone: 'good', title: t('Its pull request is merged') }
          : c.stage === 'review' && { tone: 'warn', title: t('No pull request is known') }),
    q.failing > 0
      ? { tone: 'bad', title: t('{n} of {all} checks fail', { n: q.failing, all: q.scenarios }) }
      : q.passing > 0
        ? {
            tone: q.passing === q.scenarios ? 'good' : 'open',
            title: t('{passing} of {all} checks pass.', { passing: q.passing, all: q.scenarios }),
          }
        : q.planned > 0
          ? {
              tone: early ? 'good' : 'open',
              title: t('{n} of {all} behaviours have a test planned', { n: q.planned, all: q.scenarios }),
              said: early ? undefined : t('None has run yet.'),
            }
          : !over && q.scenarios > 0 && { tone: 'warn', title: t('No check is planned') },
  ]
  const start = (
    <Button variant="primary" onClick={hand}>
      <Icon name="play" />
      {t('Hand to an agent')}
    </Button>
  )
  const isOut = (first: boolean) => (
    <Button variant={first ? 'primary' : 'ghost'} onClick={release}>
      <Icon name="circle-check" />
      {t('Mark as released')}
    </Button>
  )
  type Say = { hue: Hue; icon: IconName; title: string; said?: ReactNode; foot?: ReactNode }
  const left = theirs(c)
  const nothing = { hue: 'green', icon: 'circle-check' } as const
  const says: Record<typeof now, Say> = {
    decide: {
      hue: 'violet',
      icon: 'circle-help',
      title: t('Decide whether it is built'),
      said: (
        <>
          {c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by })}{' '}
          {t('Nobody builds it until you say so.')}
        </>
      ),
      foot: <Answers turn={{ ...make.proposed(c), words: undefined }} />,
    },
    try: {
      hue: 'orange',
      icon: 'bell',
      title: over
        ? t('Try it: it is out')
        : many('One thing only you can try|{n} things only you can try', asks.length),
      said: over
        ? c.trial && inline(c.trial, true)
        : t('The agents cannot do this. Say how it went, and they go on from there.'),
      foot: over && c.trial ? <Answers turn={make.trial(c)} /> : undefined,
    },
    look: {
      hue: 'orange',
      icon: 'eye',
      title: t('Read the pull request, and merge it if it is good'),
      said: left
        ? many('The agents still have one task open.|The agents still have {n} tasks open.', left)
        : t('Everything else is done.'),
      foot: pr && (
        <a href={pr.url} target="_blank" rel="noreferrer noopener" className="ui-btn ui-btn--primary ui-btn--md">
          <Icon name="git-pull-request" />
          {t('Open the pull request')}
        </a>
      ),
    },
    release: {
      hue: 'orange',
      icon: 'rocket',
      title: t('Say when people have it'),
      said: t(
        'It is built, and nothing is left to do. Once it has gone out, mark it as released: that publishes nothing, it only keeps the record right.',
      ),
      foot: isOut(true),
    },
    start: {
      hue: c.left ? 'yellow' : 'blue',
      icon: 'play',
      title: c.left ? t('Have it finished: nobody is on it') : t('Hand it to an agent when you want it built'),
      said: c.left
        ? t(
            'It was begun and left. An agent goes on from where it stands. If people have it already, mark it as released.',
          )
        : t(
            'It does not start by itself. The agent gets the whole brief: what to do, how it has to behave, and what to check.',
          ),
      foot: (
        <div className="flex flex-wrap gap-2">
          {start}
          {c.left && isOut(false)}
        </div>
      ),
    },
    wait: {
      ...nothing,
      title: t('Nothing for now'),
      said: t('It can be built once what it waits for is out.'),
    },
    agents: {
      ...nothing,
      title: t('Nothing for now'),
      said: c.work
        ? t('{name} is on it. You are asked here when you are needed.', { name: c.work.who })
        : many(
            'It is up to the agents: one task is open, and nobody is on it.|It is up to the agents: {n} tasks are open, and nobody is on them.',
            left,
          ),
      foot: c.work ? undefined : start,
    },
    nothing: { ...nothing, title: t('Nothing. It is out'), said: t('What people make of it becomes the next idea.') },
  }
  const say = says[now]
  return (
    <section data-hue={say.hue} className="overflow-hidden rounded-card border border-hue-solid/50 bg-surface">
      <header className="flex gap-3 bg-[color-mix(in_oklab,var(--hue-solid)_7%,var(--ot-surface))] px-4 py-3.5">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-control bg-hue-soft text-hue-solid">
          <Icon name={say.icon} size="md" />
        </span>
        <div className="min-w-0">
          <p className="text-meta font-semibold text-hue">{t('What you have to do')}</p>
          <h2 className="text-title text-strong wrap-anywhere">{say.title}</h2>
          {say.said && <div className="mt-0.5 max-w-3xl text-body text-default wrap-anywhere">{say.said}</div>}
        </div>
      </header>
      {asks.length > 0 && (
        <ol>
          {asks.map((a, n) => (
            <Try key={a.line} of={a} ref_={c.ref} n={n + 1} />
          ))}
        </ol>
      )}
      {say.foot && (edit || now === 'look') && <div className="border-t border-soft px-4 py-3">{say.foot}</div>}
      {rest.length > 0 && (
        <details className="group border-t border-default bg-raised">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2.5 px-4 text-body text-muted hover:text-default">
            <Icon name="bot" />
            <span className="flex-1">
              {many('The agents still have one task to do|The agents still have {n} tasks to do', rest.length)}
            </span>
            <Icon name="chevron-right" size="xs" className="transition-transform group-open:rotate-90" />
          </summary>
          <ul className="grid gap-1.5 px-4 pb-3 ps-11 text-body wrap-anywhere">
            {rest.map((x, n) => (
              <li key={n} className="list-disc marker:text-faint">
                {inline(x)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {checks.some(Boolean) && (
        <ul className="grid gap-x-6 border-t border-default bg-raised px-4 py-1.5 sm:grid-cols-2">
          {checks.map(
            (x, n) =>
              x && (
                <li key={n} className="flex gap-2.5 py-1.5">
                  <Icon name={TONE[x.tone][0]} className={`mt-px ${TONE[x.tone][1]}`} />
                  <div className="min-w-0 text-meta">
                    <p className="text-default">{x.title}</p>
                    {x.said && <div className="text-muted wrap-anywhere">{x.said}</div>}
                  </div>
                </li>
              ),
          )}
        </ul>
      )}
    </section>
  )
}
