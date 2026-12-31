// What a change needs of the person: the bar with the buttons to answer, and on the page the steps of what to try.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Ask, type Change, type FullChange, type Work } from './api'
import { Bar, Next, Stands, type Field } from './Bar'
import { useMake, useTurns } from './Decide'
import { useInLine, useTell } from './Hand'
import { ago, many, t, when } from './i18n'
import { TONE, whyHeld, type Check } from './List'
import { Elsewhere, inline } from './md'
import { held, need, openPull, theirs, type Need } from './need'
import { place, useQueue } from './queue'
import { Ago, copy, run, useHere, useSet, useMinute, type MenuItem } from './parts'
import { Link, usePlace } from './router'
import { toClear, understood } from './Understood'
import { clock, Pulse, QUIET, useNow } from './Timeline'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

const Clock = ({ since }: { since: number }) => (
  <span role="timer" aria-live="off" className="tabular-nums">
    {clock(useNow() - since)}
  </span>
)

/** Whether nothing was heard of them for longer than agents are given. */
export const isQuiet = (w: Work) => w.quiet || Date.now() / 1000 - w.beat > QUIET

/** Who is at work, and for how long only while they give a sign. */
export function Working({ c }: { c: Change }) {
  useMinute()
  const w = c.work!
  const quiet = isQuiet(w)
  return (
    <>
      <span className="flex min-w-0 items-center gap-x-2.5">
        <Pulse on={!quiet} />
        <span className="min-w-0">
          <span className="font-medium text-strong wrap-anywhere">{w.who}</span>
          {c.done < c.tasks && <>, {t('step {n} of {all}', { n: c.done + 1, all: c.tasks })}</>}
        </span>
      </span>
      {quiet ? (
        <span className="whitespace-nowrap text-warning">{t('last sign {time}', { time: ago(w.beat) })}</span>
      ) : (
        <Clock since={w.started} />
      )}
    </>
  )
}

/** Work that went quiet, put back in line. Whoever takes it goes on after the last step that is done. */
export function GoOn({ c, size = 'lg' }: { c: Change; size?: 'sm' | 'lg' }) {
  const { edit } = useHere()
  const { tell } = useTell()
  const { find } = useQueue()
  const [busy, setBusy] = useState(false)
  useMinute()
  if (!edit || !isQuiet(c.work!)) return null
  const line = find(c.ref)
  if (line?.why === 'answer')
    return <span className="text-meta text-muted first-letter:uppercase">{place(line.place)}</span>
  return (
    <span className="relative z-raised">
      <Button
        size={size}
        disabled={busy}
        data-tip={t('What is done is kept. The next agent goes on from there.')}
        onClick={async () => {
          setBusy(true)
          await tell([c.ref], '', 'go', t('It is in line for an agent.'))
          setBusy(false)
        }}
      >
        <Icon name="rotate-cw" size={size === 'sm' ? 'xs' : 'sm'} />
        {t('Have it go on')}
      </Button>
    </span>
  )
}

/** What a person can try now: not before it is built. */
export const tries = (c: FullChange): Ask[] =>
  c.stage === 'review' || c.stage === 'release' || c.stage === 'shipped' || c.stage === 'building' ? (c.asks ?? []) : []

/** What came out, the newest first. */
export const newest = (all: Change[]) => all.toSorted((a, b) => b.shipped - a.shipped || b.updated - a.updated)

/** The bar of a change: how it stands, and the buttons for what is the person's now. */
export function ChangeBar({
  c,
  at,
  chat,
  menu,
  hand,
  release,
}: {
  c: FullChange
  /** What is asked for now, of what there is to try. */
  at?: Ask
  chat: { count: number; can: boolean; open: () => void }
  menu: (MenuItem | null | false)[]
  hand: () => void
  release: () => void
}) {
  const { status, project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const make = useMake()
  const turns = useTurns()
  // Somebody looks through what came out, one by one.
  const look = usePlace().query.has('look')
  const [saying, setSaying] = useState<'wrong' | 'cant' | 'missing'>()
  const [busy, setBusy] = useState(false)
  const line = useQueue().find(c.ref)
  const inLine = useInLine(line, c.talk)
  const now = need(c, project)
  const over = c.stage === 'shipped'
  // From one result to the one before it, of those that can be looked at.
  const { data: out } = useData<Change[]>(over ? base + '/changes?stage=shipped' : null)
  const results = newest(out ?? [])
  const older = results
    .slice(results.findIndex((x) => x.ref === c.ref) + 1 || results.length)
    .find((x) => x.before || x.after)
  const asked = !over && c.stage !== 'dropped' && c.decisions.find((d) => d.state === 'open' || d.state === 'heard')
  const handed = c.talk.some((n) => n.waits && (n.wish === 'go' || n.wish === 'look'))
  // Work that went quiet and was put back in line is in line.
  const on = !!c.work && !c.work.hold && !(handed && isQuiet(c.work))
  const queued =
    now !== 'try' &&
    !on &&
    (handed ||
      now === 'merge' ||
      (now === 'held' && !!c.waiting) ||
      (['start', 'agents', 'unclear', 'nothing', 'wait'].includes(now) && (project.starts || c.waiting)))
  const pr = openPull(c)
  const left = theirs(c)
  const back = c.stage === 'proposed' || c.stage === 'backlog' ? understood(c.talk) : undefined
  const approve = edit && c.checkCode && project.agentsMerge

  const answer = (body: { works?: boolean; cant?: boolean; text?: string }, said: string) =>
    run(
      () =>
        at
          ? ask('POST', `${base}/changes/${c.ref}/answer`, { line: at.line, ...body })
          : ask('POST', `${base}/changes/${c.ref}/tried`, { works: false, ...body }),
      said,
    )
  const press = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
  }
  const primary = (name: string, what: () => unknown, icon: 'check' | 'play' | 'rocket' = 'check', off = false) => (
    <Button size="lg" variant="primary" disabled={busy || off} onClick={what}>
      <Icon name={icon} />
      {name}
    </Button>
  )
  const second = (name: string, what: () => void) => (
    <Button size="lg" disabled={busy} onClick={what}>
      {name}
    </Button>
  )
  const change = second(t('Change something'), chat.open)

  // Of what is released: that it works, once. What is missing or wrong is said seldom.
  const said =
    edit &&
    over &&
    !c.wordsOnly &&
    !c.tried?.works &&
    second(t('It works'), () => press(() => answer({ works: true }, t('Good. It is finished.'))))

  type Say = { state: ReactNode; acts?: ReactNode; undo?: ReactNode }
  const says: Record<Need, () => Say> = {
    decide: () => {
      const [yes] = make.proposed(c, true).choices
      return {
        state: c.waiting ? (
          <Stands icon="clock" hue="blue">
            {t('An agent answers you first')}
          </Stands>
        ) : back?.unclear ? (
          <Stands icon="bell" hue="orange">
            {toClear(back.unclear)}
          </Stands>
        ) : (
          <Stands icon="bell" hue="orange">
            {t('Waits for your yes')}
          </Stands>
        ),
        acts: (
          <>
            {change}
            {primary(
              back ? t('Understood, build it') : yes.label,
              () => press(yes.do),
              'check',
              !!back?.unclear || back?.waits,
            )}
          </>
        ),
      }
    },
    try: () => ({
      state: (
        <Stands icon="bell" hue="orange">
          {many('One thing to try|{n} things to try', Math.max(1, c.asks?.length ?? 0))}
        </Stands>
      ),
      acts: (
        <>
          {second(t('Something is wrong'), () => setSaying('wrong'))}
          {primary(t('It works'), () => press(() => answer({ works: true }, t('Good. It is done.'))))}
        </>
      ),
    }),
    look: () => ({
      state: (
        <>
          <Stands icon="eye" hue="orange">
            {approve ? t('Built, check the code') : t('Built, look at it')}
          </Stands>
          {left > 0 && <span>{many('{n} task still open|{n} tasks still open', left)}</span>}
        </>
      ),
      acts: (
        <>
          {edit && change}
          <a
            href={pr?.url}
            target="_blank"
            rel="noreferrer noopener"
            className={`ui-btn ui-btn--${approve ? 'secondary' : 'primary'} ui-btn--lg`}
          >
            <Icon name="git-pull-request" />
            {t('Open the pull request')}
          </a>
          {approve &&
            primary(t('Good, merge it'), () =>
              press(() =>
                run(
                  () => ask('PUT', `${base}/changes/${c.ref}`, { checkCode: false }),
                  t('Good. An agent merges it once its checks pass.'),
                ),
              ),
            )}
        </>
      ),
    }),
    release: () => ({
      state: (
        <Stands icon="rocket" hue="teal">
          {t('Built. Do people have it?')}
        </Stands>
      ),
      acts: primary(t('Mark as released'), release, 'rocket'),
    }),
    start: () => ({
      state: (
        <Stands icon="circle-dashed" hue={c.left ? 'yellow' : 'slate'}>
          {c.work?.hold
            ? t('What it waited for is there')
            : c.left
              ? t('Begun, and nobody is on it')
              : t('Nobody is on it')}
        </Stands>
      ),
      acts: (
        <>
          {c.left && second(t('Mark as released'), release)}
          {primary(t('Hand to an agent'), hand, 'play', !!back?.unclear || back?.waits)}
        </>
      ),
    }),
    held: () => ({
      state: (
        <>
          <Stands icon="hourglass" hue="teal">
            {t('Built and waiting')}
          </Stands>
          <span className="min-w-0 wrap-anywhere">{whyHeld(held(c)!)}</span>
        </>
      ),
    }),
    wait: () => ({
      state: (
        <Stands icon="clock" hue="slate">
          {t('Waits for {refs}', { refs: c.waits.join(', ') })}
        </Stands>
      ),
    }),
    agents: () => ({
      state: (
        <>
          <Stands icon="circle-dashed" hue="slate">
            {t('Nobody is on it')}
          </Stands>
          {left > 0 && <span>{many('{n} task still open|{n} tasks still open', left)}</span>}
        </>
      ),
      acts: primary(t('Hand to an agent'), hand, 'play'),
    }),
    merge: () => ({
      state: (
        <Stands icon="circle-check" hue="green">
          {t('Built, the agents merge it')}
        </Stands>
      ),
    }),
    unclear: () => ({
      state: (
        <Stands icon="pencil" hue="slate">
          {t('The steps to try are not written yet')}
        </Stands>
      ),
      acts: (
        <Button
          size="lg"
          data-tip={t('Claude can write them: paste it the request.')}
          onClick={() => void copy(wish(project.slug, c.ref, c.unclear ?? []), t('Copied. Paste it to Claude.'))}
        >
          <Icon name="copy" />
          {t('Copy the request')}
        </Button>
      ),
    }),
    nothing: () =>
      c.stage === 'dropped'
        ? {
            state: (
              <Stands icon="circle-slash" hue="slate">
                {t('Given up')}
              </Stands>
            ),
          }
        : {
            state:
              c.tried && !c.wordsOnly ? (
                <>
                  {c.tried.works ? (
                    <Stands icon="circle-check" hue="green">
                      {c.tried.by === status.me?.name
                        ? t('You tried it, and it works')
                        : t('{name} tried it, and it works', { name: c.tried.by })}
                    </Stands>
                  ) : (
                    <Stands icon="bot" hue="cyan">
                      {t('Something was wrong, and the agents know')}
                    </Stands>
                  )}
                  {!!turns?.length && <span>{t('Nothing is left for you here.')}</span>}
                </>
              ) : (
                <Stands icon="circle-check" hue="green">
                  {c.wordsOnly
                    ? t('The new words are in place')
                    : c.shipped
                      ? t('Released on {date}', { date: when(c.shipped) })
                      : t('Released')}
                </Stands>
              ),
            undo: said,
            acts: (
              <>
                {said}
                {older && <Next brief name={older.title} href={`/${project.slug}/changes/${older.ref}?look`} />}
              </>
            ),
          },
  }
  const { state, acts, undo }: Say = asked
    ? {
        state: (
          <Stands icon="circle-help" hue="orange">
            {asked.step ? t('A step waits for you') : t('A choice waits for you')}
          </Stands>
        ),
        acts: (
          <Link href={`/${project.slug}/decisions/${asked.ref}`} className="ui-btn ui-btn--primary ui-btn--lg">
            {asked.step ? t('See the step') : t('Answer it')}
          </Link>
        ),
      }
    : on && !['try', 'look', 'release'].includes(now)
      ? { state: <Working c={c} />, acts: <GoOn c={c} /> }
      : (queued && inLine) || says[now]()

  // What they have to open somewhere else, for what is theirs now.
  const step =
    now === 'try'
      ? at
        ? [at.text, ...at.steps, at.expect].join('\n')
        : c.trial
      : c.stage === 'building' && c.work?.hold?.why === 'person'
        ? c.work.hold.note
        : ''

  const close = () => setSaying(undefined)
  const fields: Record<'wrong' | 'cant' | 'missing', Field> = {
    wrong: {
      label: t('What did you see?'),
      close,
      send: (text) =>
        answer(
          { text },
          at
            ? t('The agents know, and give it back once it is fixed.')
            : t('It is in the feedback, for an agent to take up.'),
        ),
    },
    cant: {
      label: t('What do you lack for it? (optional)'),
      optional: true,
      close,
      send: (text) => answer({ cant: true, text }, t('The agents look for another way to check it.')),
    },
    missing: {
      label: t('What is still missing?'),
      close,
      send: (text) =>
        run(
          () =>
            ask('POST', base + '/inputs', {
              kind: 'idea',
              feature: c.features[0] ?? '',
              refs: [c.ref],
              text,
              look: true,
            }),
          t('It is an idea now, in line for the agents.'),
        ),
    },
  }
  return (
    <Bar
      here={c.ref}
      over={now === 'nothing' && !(look && older)}
      undo={undo}
      state={state}
      chat={chat}
      field={saying && fields[saying]}
      menu={[
        edit &&
          !!at &&
          now === 'try' && {
            name: t('I can’t try this'),
            hint: t('Without the device for it, say. The agents look for another way.'),
            icon: 'circle-slash',
            do: () => setSaying('cant'),
          },
        ...(edit && now === 'decide'
          ? make
              .proposed(c, true)
              .choices.slice(1)
              .map((o, n, all) => ({
                name: o.label,
                hint: o.effect,
                icon: n === all.length - 1 ? ('x' as const) : ('clock' as const),
                do: () => void o.do(),
              }))
          : []),
        edit &&
          over &&
          !c.wordsOnly && {
            name: t('Something is missing'),
            hint: t('It becomes an idea, in line for the agents'),
            icon: 'plus',
            do: () => setSaying('missing'),
          },
        edit &&
          over &&
          now === 'nothing' &&
          !c.wordsOnly && {
            name: t('Something is wrong'),
            hint: t('It goes to the feedback'),
            icon: 'message-square',
            do: () => setSaying('wrong'),
          },
        edit &&
          !!c.tried?.works &&
          c.stage !== 'dropped' && {
            name: t('Take back “It works”'),
            hint: t('What there was to try waits for you again'),
            icon: 'rotate-cw',
            do: () => void run(() => ask('DELETE', `${base}/changes/${c.ref}/tried`), t('Taken back.')),
          },
        ...menu,
      ]}
    >
      {!asked && <Elsewhere text={step} />}
      {(edit || (over && now === 'nothing') || (now === 'look' && !asked && !queued)) && acts}
    </Bar>
  )
}

/** On the page, what goes with the bar: the steps of the one thing it asks for, or how to look at what was built. */
export function Todo({ c, at, choose }: { c: FullChange; at?: Ask; choose: (line: string) => void }) {
  const { project } = useHere()
  const now = need(c, project)
  const all = tries(c)
  if (now === 'try' && !at && c.trial)
    return (
      <section className="panel px-4 py-3.5">
        <h2 className="mb-1 text-meta font-semibold text-muted">{t('It is out. Try this:')}</h2>
        <p className="text-body text-strong wrap-anywhere">{inline(c.trial, true)}</p>
      </section>
    )
  if (now === 'try' && at)
    return (
      <section aria-label={t('To try')} className="panel overflow-hidden">
        {all.map((a) =>
          a !== at ? (
            <button
              key={a.line}
              type="button"
              onClick={() => choose(a.line)}
              className="flex min-h-11 w-full items-center gap-3 border-t border-soft px-4 py-2 text-start text-body text-muted first:border-0 hover:bg-hover"
            >
              <Icon name="circle-dashed" />
              <span className="line-clamp-1 min-w-0 wrap-anywhere">{inline(a.text)}</span>
            </button>
          ) : (
            <div key={a.line} aria-current="step" className="border-t border-soft px-4 py-4 first:border-0">
              <p className="flex gap-3 text-body font-medium text-strong">
                <Icon name="circle-dot" className="mt-[3px] text-warning" />
                <span className="min-w-0 wrap-anywhere">{inline(a.text, true)}</span>
              </p>
              <div className="ps-7">
                {a.steps.length > 0 && (
                  <ol className="mt-2 grid list-decimal gap-1 ps-5 text-body wrap-anywhere marker:text-muted">
                    {a.steps.map((s, i) => (
                      <li key={i}>{inline(s, true)}</li>
                    ))}
                  </ol>
                )}
                {a.expect && (
                  <p className="mt-3 text-body wrap-anywhere">
                    <span className="font-medium text-strong">{t('What you should see:')}</span>{' '}
                    {inline(a.expect, true)}
                  </p>
                )}
              </div>
            </div>
          ),
        )}
      </section>
    )
  const hold = c.stage === 'building' && c.work?.hold
  if (hold)
    return (
      <section aria-label={t('Built and waiting')} className="panel grid gap-3 px-4 py-3.5 text-body">
        <p className="text-strong wrap-anywhere">{inline(hold.note, true)}</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          <dt className="text-muted">{t('The work is at')}</dt>
          <dd className="wrap-anywhere">{inline(hold.at, true)}</dd>
          {hold.pull && (
            <>
              <dt className="text-muted">{t('Waits for')}</dt>
              <dd className="wrap-anywhere">{inline(hold.pull, true)}</dd>
            </>
          )}
          <dt className="text-muted">{t('Built by')}</dt>
          <dd className="wrap-anywhere">
            {c.work!.who}, <Ago at={hold.since} />
          </dd>
        </dl>
        <p className="text-muted">
          {hold.over
            ? t('An agent goes on from there.')
            : t('Nobody has to do anything: no other agent begins it, and it goes on once what it waits for is there.')}
        </p>
      </section>
    )
  if (now === 'look')
    return (
      <div className="grid grid-cols-1 gap-3">
        {!project.agentsMerge && <LetMerge />}
        {project.agentsMerge ? (
          <p className="panel px-4 py-3.5 text-body text-default">
            {t(
              'You wanted to check the code of this one. If something is wrong, write it in the chat, and an agent goes on.',
            )}
          </p>
        ) : (
          <details className="group panel overflow-hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 text-body text-default hover:bg-hover">
              <Icon name="circle-help" className="text-muted" />
              <span className="flex-1">{t('How to look at it and take it in')}</span>
              <Icon name="chevron-right" size="xs" className="text-muted transition-transform group-open:rotate-90" />
            </summary>
            <TakeIn c={c} />
          </details>
        )}
      </div>
    )
  return null
}

/** Where a pull request waits for a person only because agents may not merge: the button that lets them. */
export function LetMerge() {
  const { project } = useHere()
  const set = useSet()
  if (project.agentsMerge || project.role !== 'admin') return null
  return (
    <div className="panel flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 text-body">
      <Icon name="bot" className="text-muted" />
      <p className="min-w-0 flex-1 basis-60 text-default">
        {t('You do not have to merge pull requests yourself. Agents can, for what you accepted, once the checks pass.')}
      </p>
      <Button
        onClick={() =>
          set({ agentsMerge: true }, t('From now on agents merge what you accepted. You find it in Rules.'))
        }
      >
        {t('Let agents merge')}
      </Button>
    </div>
  )
}

/** How a person takes in what was built: what it brings, how to see it, what to press on GitHub, and what comes then. */
function TakeIn({ c }: { c: FullChange }) {
  const { project } = useHere()
  return (
    <div className="grid gap-2 px-4 pb-4 text-body">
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
        }
      </p>
    </div>
  )
}

// Written for the agent it is pasted to, so not translated.
const wish = (
  project: string,
  ref: string,
  all: Ask[],
) => `In OpenTodo Factory, project ${project}, change ${ref}: these open tasks seem to need a person, but do not tell them what to do.

${all.map((a) => `${a.line.trim()}\n  (${a.lacks})`).join('\n')}

For each: if you can check it yourself, do so, or mark it @agent. Otherwise rewrite it with @person for someone who never saw the code: what to try in one sentence, “Expect:” with what they will see, and the steps on indented lines. No code and no file names. Send the whole checklist with report_work.`

function useRefLink() {
  const { project } = useHere()
  return (ref: string) => (
    <Link key={ref} href={`/${project.slug}/changes/${ref}`} className="text-accent hover:underline">
      {ref}
    </Link>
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
