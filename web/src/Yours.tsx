// The first thing on a change: what the person has to do about it, step by step, with the buttons to answer; and, apart
// from that, what the agents still have to do.
import { useState, type ReactNode } from 'react'
import { ask, type Ask, type Change, type FullChange } from './api'
import { Answers, useMake } from './Decide'
import { InLine } from './Hand'
import { ago, many, t, when } from './i18n'
import { TONE, type Check } from './List'
import { inline } from './md'
import { need, openPull, theirs, type Need } from './need'
import { useQueue } from './queue'
import { copy, run, TextArea, useHere } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

/** Something to try: the steps, what they should see, and what they saw. */
function Try({ of: a, ref_, n }: { of: Ask; ref_: string; n: number }) {
  const { project, edit } = useHere()
  const [wrong, setWrong] = useState<string>()
  const [cant, setCant] = useState(false)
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
        {edit &&
          (wrong === undefined ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => answer({ works: true }, t('Good. It is done.'))}>
                <Icon name="check" />
                {t('It works')}
              </Button>
              <Button disabled={busy} onClick={() => (setCant(false), setWrong(''))}>
                <Icon name="triangle-alert" />
                {t('Something is wrong')}
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                data-tip={t('Without the device for it, say. The agents look for another way.')}
                onClick={() => (setCant(true), setWrong(''))}
              >
                <Icon name="circle-slash" />
                {t('I can’t try this')}
              </Button>
            </div>
          ) : (
            <form
              className="mt-3 grid max-w-3xl gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (cant) void answer({ cant, text: wrong }, t('The agents look for another way to check it.'))
                else if (wrong.trim())
                  void answer({ text: wrong }, t('The agents know, and give it back once it is fixed.'))
              }}
            >
              <TextArea
                label={cant ? t('What do you lack for it? (optional)') : t('What did you see?')}
                autoFocus
                rows={3}
                value={wrong}
                onChange={(e) => setWrong(e.target.value)}
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={(!cant && !wrong.trim()) || busy}>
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

/** How a person takes in what was built: what it brings, how to see it, what to press on GitHub, and what comes then. */
function TakeIn({ c, left }: { c: FullChange; left: number }) {
  const { project } = useHere()
  return (
    <div className="grid gap-2">
      {left > 0 && (
        <p className="text-warning">
          {many(
            'Better wait: the agents still have one task open.|Better wait: the agents still have {n} tasks open.',
            left,
          )}
        </p>
      )}
      <ol className="grid list-decimal gap-1 ps-5 marker:text-muted">
        <li>
          {c.images.length
            ? t('Read below what changes for people, and look at the pictures. You do not have to read code.')
            : t(
                'Read below what changes for people. There is no picture yet: ask for one, or how to try it, in the chat.',
              )}
        </li>
        <li>
          {t(
            'You like it: open the pull request and scroll to the end. If it says “Ready for review”, press that first.',
          )}
        </li>
        <li>{t('When the checks are green, press “Merge pull request”, then confirm. If one is red, leave it.')}</li>
        <li>{t('You do not like it, or a check is red: write it in the chat, and an agent goes on.')}</li>
      </ol>
      <p className="text-muted">
        {
          {
            shipped: t('After the merge this change closes by itself, within a few minutes.'),
            release: t('After the merge it waits for the release, and you mark it as released when it is out.'),
            stay: t('After the merge it stays here until you mark it as released.'),
          }[project.afterMerge]
        }{' '}
        {project.role === 'admin' && (
          <>
            {t('You can let agents merge what you accepted:')}{' '}
            <Link href={`/${project.slug}/settings/automation`} className="text-accent hover:underline">
              {t('Settings')}
            </Link>
          </>
        )}
      </p>
    </div>
  )
}

/** The open tasks that are the agents', each up to how it is checked. */
const agentTasks = (c: FullChange) =>
  c.taskList
    .split('\n')
    .filter((l) => /^\s*[-*]\s+\[ \]\s/.test(l) && ![...(c.asks ?? []), ...(c.unclear ?? [])].some((a) => a.line === l))
    .map((l) =>
      l
        .replace(/^\s*[-*]\s+\[ \]\s+(\d+(\.\d+)*\.?\s+)?(@agent\b:?\s*)?/i, '')
        .replace(/\s*\b(Verif(y|ied)|Expect)\b[\s\S]*$/, ''),
    )

export function Yours({ c, hand, release }: { c: FullChange; hand: () => void; release: () => void }) {
  const { edit, project } = useHere()
  const { find } = useQueue()
  const link = useRefLink()
  const make = useMake()
  const now = need(c, project)
  if (c.stage === 'dropped') return null
  const pr = openPull(c)
  const line = find(c.ref)
  const handed = c.talk.some((n) => n.waits && (n.wish === 'go' || n.wish === 'look'))
  const queued =
    line &&
    !c.work &&
    (handed ||
      now === 'merge' ||
      (!c.asks?.length &&
        ['start', 'agents', 'unclear', 'nothing', 'wait'].includes(now) &&
        (project.starts || c.waiting)))
  const early = c.stage === 'proposed' || c.stage === 'next' || c.stage === 'backlog'
  const over = c.stage === 'shipped'
  const asks = early ? [] : (c.asks ?? [])
  const rest = early || over ? [] : agentTasks(c)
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
      title: c.wordsOnly ? t('Say whether the new words are right') : t('Decide whether it is built'),
      said: c.wordsOnly ? (
        t(
          'The product stays as it is: only its description is corrected. Your yes puts the new words in place at once.',
        )
      ) : (
        <>
          {c.byKind === 'agent' ? t('{name} suggests it.', { name: c.by }) : t('{name} wishes it.', { name: c.by })}{' '}
          {t('Nobody builds it until you say so.')}
        </>
      ),
      foot: <Answers turn={{ ...make.proposed(c, true), words: undefined }} />,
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
      title: t('Look at what was built, and take it in if you like it'),
      said: <TakeIn c={c} left={left} />,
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
      title:
        c.left || c.done ? t('Have it finished: nobody is on it') : t('Hand it to an agent when you want it built'),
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
      said: (
        <span className="flex flex-wrap gap-x-2">
          {t('These have to go out first:')} {c.waits.map(link)}
        </span>
      ),
    },
    agents: {
      ...nothing,
      title: c.work
        ? t('Nothing for you to do: {name} is on it', { name: c.work.who })
        : many(
            'Nothing to try or decide: the agents have one task left|Nothing to try or decide: the agents have {n} tasks left',
            left,
          ),
      said: c.work
        ? c.waiting
          ? t('Your message is read with the next report.')
          : t('It began {time}. You are asked here when you are needed.', { time: ago(c.work.started) })
        : t('Nobody is on it now, and no agent starts by itself. Hand it over when you want it finished.'),
      foot: c.work ? undefined : start,
    },
    merge: {
      ...nothing,
      title: t('Nothing for you to do: the agents merge it'),
      said: t(
        'It is built. An agent merges the pull request once its checks pass, and repairs what fails. You are asked here when you are needed.',
      ),
    },
    unclear: {
      ...nothing,
      title: t('Nothing for now'),
      said: t('Everything is built. What is left may need a try by you, but the steps are not written yet.'),
    },
    nothing: {
      ...nothing,
      title: c.wordsOnly ? t('Done: the new words are in place') : t('Done: people have it'),
      said: c.shipped
        ? t('Since {date}. Nothing is left to do.', { date: when(c.shipped) })
        : t('Nothing is left to do.'),
    },
  }
  const say = says[now]
  const agents = rest.length > 0 && (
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
  )
  const tries = asks.length > 0 && (
    <ol>
      {asks.map((a, n) => (
        <Try key={a.line} of={a} ref_={c.ref} n={n + 1} />
      ))}
    </ol>
  )
  if (queued)
    return (
      <InLine item={line} talk={c.talk}>
        {tries}
        {!early && c.stage !== 'building' && <Path c={c} now={now} />}
        {agents}
      </InLine>
    )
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
      {tries}
      {say.foot && (edit || now === 'look') && <div className="border-t border-soft px-4 py-3">{say.foot}</div>}
      <Path c={c} now={now} />
      {!early && !over && c.unclear?.length ? <Unclear c={c} all={c.unclear} /> : null}
      {agents}
    </section>
  )
}

function useRefLink() {
  const { project } = useHere()
  return (ref: string) => (
    <Link key={ref} href={`/${project.slug}/changes/${ref}`} className="text-accent hover:underline">
      {ref}
    </Link>
  )
}

/** Tasks that may be a person's and do not say what to do: they are not asked, the agents have to write them first. */
function Unclear({ c, all }: { c: FullChange; all: Ask[] }) {
  const { project } = useHere()
  // Written for the agent it is pasted to, so not translated.
  const wish = `In OpenTodo Factory, project ${project.slug}, change ${c.ref}: these open tasks seem to need a person, but do not tell them what to do.

${all.map((a) => `${a.line.trim()}\n  (${a.lacks})`).join('\n')}

For each: if you can check it yourself, do so, or mark it @agent. Otherwise rewrite it with @person for someone who never saw the code: what to try in one sentence, “Expect:” with what they will see, and the steps on indented lines. No code and no file names. Send the whole checklist with report_work.`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-soft px-4 py-3">
      <Icon name="pencil" className="text-muted" />
      <p className="min-w-0 flex-1 basis-72 text-body text-default">
        {many(
          'One try may need you, but its steps are not written yet.|{n} tries may need you, but their steps are not written yet.',
          all.length,
        )}{' '}
        <span className="text-muted">{t('Claude can write them: paste it the request.')}</span>
      </p>
      <Button size="sm" onClick={() => void copy(wish, t('Copied. Paste it to Claude.'))}>
        <Icon name="copy" />
        {t('Copy the request')}
      </Button>
    </div>
  )
}

/** What else is known of it: nothing here waits for the person. */
export function Known({ c, others = [] }: { c: FullChange; others?: Change[] }) {
  const link = useRefLink()
  if (c.stage === 'dropped' || c.wordsOnly) return null
  const pr = openPull(c)
  const merged = c.links.some((l) => l.kind === 'pr' && l.state === 'merged')
  const q = c.quality
  const early = c.stage === 'proposed' || c.stage === 'next' || c.stage === 'backlog'
  const over = c.stage === 'shipped'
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
        tone: 'open',
        title: t('Other changes touch the same features'),
        said: (
          <span className="flex flex-wrap gap-x-2">
            {t('Whoever builds them has to mind this one:')} {others.slice(0, 5).map((x) => link(x.ref))}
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
          : !over &&
            q.scenarios > 0 && {
              tone: 'open',
              title: t('No automatic test is linked yet'),
              said: t('The agents name the tests of its {n} behaviours as they build it.', { n: q.scenarios }),
            },
  ]
  if (!checks.some(Boolean)) return null
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <span className="font-semibold text-strong">{t('Good to know')}</span>
        <span className="text-muted">{t('Nothing here waits for you')}</span>
      </header>
      <ul>
        {checks.map(
          (x, n) =>
            x && (
              <li key={n} className="flex gap-2.5 border-t border-soft px-4 py-2.5 first:border-0">
                <Icon name={TONE[x.tone][0]} className={`mt-[3px] ${TONE[x.tone][1]}`} />
                <div className="min-w-0 text-body">
                  <p className="text-default">{x.title}</p>
                  {x.said && <div className="text-meta text-muted wrap-anywhere">{x.said}</div>}
                </div>
              </li>
            ),
        )}
      </ul>
    </section>
  )
}

/** The way to the end, from where it stands: whose each step is, and what comes after. */
function Path({ c, now }: { c: FullChange; now: Need }) {
  const { project } = useHere()
  if (c.stage === 'shipped' || c.wordsOnly) return null
  const built = c.stage === 'review' || c.stage === 'release'
  const left = theirs(c)
  const merged = c.links.some((l) => l.kind === 'pr' && l.state === 'merged')
  const pr = openPull(c)
  const steps: { you?: boolean; what: string; now?: boolean }[] = [
    { you: true, what: t('say yes'), now: now === 'decide' },
  ]
  steps.push({ what: t('build it'), now: !built && now !== 'decide' })
  if (built) {
    if (c.asks?.length)
      steps.push({ you: true, what: many('try one thing|try {n} things', c.asks.length), now: now === 'try' })
    if (pr && !project.agentsMerge) steps.push({ you: true, what: t('merge the pull request'), now: now === 'look' })
    const unclear = c.unclear?.length ?? 0
    if (left) steps.push({ what: many('finish one task|finish {n} tasks', left + unclear), now: now === 'agents' })
    else if (unclear) steps.push({ what: t('write the steps to try'), now: now === 'unclear' })
    if (unclear) steps.push({ you: true, what: t('try it') })
    if (pr && project.agentsMerge) steps.push({ what: t('merge it'), now: now === 'merge' })
  } else steps.push({ you: true, what: t('try it, if there is something to try') })
  // With the last task it goes where the project sends what is merged.
  const itself = project.afterMerge === 'shipped' && (merged || pr || !built) && now !== 'release'
  steps.push(
    itself ? { what: t('it closes by itself') } : { you: true, what: t('mark it as released'), now: now === 'release' },
  )
  const at = steps.findIndex((s) => s.now)
  return (
    <ol
      aria-label={t('The way to the end')}
      className="flex flex-wrap items-center gap-x-1 gap-y-1.5 border-t border-soft px-4 py-2.5 text-meta"
    >
      {steps.map((s, n) => (
        <li key={n} aria-current={n === at ? 'step' : undefined} className="flex items-center gap-1">
          {n > 0 && <Icon name="chevron-right" size="xs" className="text-faint" />}
          <span
            className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 ${n === at ? 'bg-hue-soft font-medium text-strong' : 'text-muted'}`}
          >
            {n < at && <Icon name="check" size="xs" label={t('Done')} className="text-success" />}
            {(s.you || !(itself && n === steps.length - 1)) && (
              <span className={s.you ? 'font-semibold text-strong' : ''}>{s.you ? t('You:') : t('Agents:')}</span>
            )}
            {s.what}
          </span>
        </li>
      ))}
    </ol>
  )
}
