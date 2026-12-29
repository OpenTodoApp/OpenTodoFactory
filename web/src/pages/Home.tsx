// Where a person begins: what waits for them, what is being built, what comes next.
import { useState } from 'react'
import { ask, useData, type Change, type Counts, type Input } from '../api'
import { useTurns } from '../Decide'
import { LastCheck } from '../Hand'
import { ago, t } from '../i18n'
import { HomeLine } from '../Line'
import { Box, InputRow, Row } from '../List'
import { Empty, Page, run, useHere, Waiting } from '../parts'
import { inline } from '../md'
import { held, need } from '../need'
import { useQueue } from '../queue'
import { Link } from '../router'
import { Icon } from '../ui/Icon'
import { LetMerge } from '../Yours'

const FEW = 6

export function Open({ href }: { href: string }) {
  return (
    <Link href={href} className="text-meta text-accent hover:underline">
      {t('See all')}
    </Link>
  )
}

/** What waits for the agents, in the order they take it. What is accepted can be moved up and down. */
function InLineBox({ changes, inputs }: { changes: Change[]; inputs: Input[] }) {
  const { project, edit } = useHere()
  const { queue } = useQueue()
  const [all, setAll] = useState(false)
  if (!queue) return null
  const built = queue.items.filter((i) => i.why === 'build')
  const move = (ref: string, before: string) =>
    run(() => ask('POST', `/projects/${project.slug}/move`, { refs: [ref], stage: 'next', before }))
  const button = 'ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm'
  return (
    <Box
      icon="hourglass"
      hue="violet"
      title={t('Queued for the agents')}
      count={queue.items.length}
      action={
        <span className="text-meta text-muted">
          <LastCheck wait={queue.items.length > 0} />
        </span>
      }
      none={
        queue.items.length ? undefined : t('Nothing waits for an agent. “Hand to an agent” on anything puts it here.')
      }
    >
      {!project.starts && built.length > 0 && (
        <li className="border-b border-soft px-4 py-2 text-meta text-muted">
          {t('In this project agents begin what is accepted only when you hand it over.')}
        </li>
      )}
      {queue.items.slice(0, all ? undefined : FEW).map((q, n) => {
        const at = built.indexOf(q)
        const c = changes.find((x) => x.ref === q.ref)
        const i = inputs.find((x) => x.ref === q.ref)
        const lead = <span className="mt-px w-4 shrink-0 text-end text-body text-muted tabular-nums">{n + 1}</span>
        return (
          <li key={q.ref} className="border-t border-soft first:border-0">
            {c ? (
              <Row change={c} lead={lead}>
                {edit && (
                  <span className="z-raised -my-1 flex max-md:hidden">
                    <button
                      type="button"
                      className={button}
                      disabled={at < 1}
                      aria-label={t('Earlier')}
                      onClick={() => move(q.ref, built[at - 1].ref)}
                    >
                      <Icon name="arrow-up" />
                    </button>
                    <button
                      type="button"
                      className={button}
                      disabled={at < 0 || at === built.length - 1}
                      aria-label={t('Later')}
                      onClick={() => move(q.ref, built[at + 2]?.ref ?? 'end')}
                    >
                      <Icon name="arrow-down" />
                    </button>
                  </span>
                )}
              </Row>
            ) : (
              i && <InputRow input={i} lead={lead} queued />
            )}
          </li>
        )
      })}
      {queue.items.length > FEW && !all && (
        <li className="border-t border-soft">
          <button
            type="button"
            className="min-h-9 w-full px-4 text-start text-meta text-accent hover:underline"
            onClick={() => setAll(true)}
          >
            {t('Show all {n}', { n: queue.items.length })}
          </button>
        </li>
      )}
    </Box>
  )
}

export default function HomePage() {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const turns = useTurns()
  const open = useData<Change[]>(base + '/changes')
  const { data: inputs } = useData<Input[]>(base + '/inputs?state=new')
  const { data: whole } = useData<{ counts: Counts }>(base)
  const [all, setAll] = useState(false)
  if (!turns || !open.data || !inputs || !whole)
    return (
      <Page title={t('Home')} head={<></>}>
        <Waiting error={open.error} />
      </Page>
    )
  const live = open.data.filter((c) => c.work && !c.work.hold)
  const waiting = open.data.filter(held)
  if (!open.data.length && !turns.length && !whole.counts.features && !inputs.length)
    return (
      <Page title={t('Home')} head={<></>}>
        <Empty icon="lightbulb" title={t('Nothing here yet')}>
          <p>{t('Write an idea, or read in what a repository already has.')}</p>
          <Link href={at('/settings/project')} className="ui-btn ui-btn--secondary ui-btn--md">
            {t('Connect a repository')}
          </Link>
        </Empty>
      </Page>
    )
  return (
    <Page title={t('Home')} head={<h1 className="sr-only">{t('Home')}</h1>}>
      <div className="grid min-w-0 grid-cols-1 gap-6">
        <Box
          icon="bell"
          hue="orange"
          title={t('Needs your answer')}
          count={turns.length}
          none={turns.length ? undefined : t('Nothing waits for you.')}
        >
          {turns.slice(0, all ? undefined : FEW).map((d) => (
            <li
              key={d.key}
              className="relative flex items-start gap-3 border-t border-soft px-4 py-2.5 first:border-0 hover:bg-hover"
            >
              <span data-hue={d.hue} data-tip={d.kind} className="z-raised mt-[3px] text-hue-solid">
                <Icon name={d.icon} label={d.kind} />
              </span>
              <div className="min-w-0 flex-1">
                <Link
                  href={d.href}
                  className="text-body font-semibold text-strong wrap-anywhere after:absolute after:inset-0 hover:text-accent"
                >
                  {d.question}
                </Link>
                <p className="mt-px text-meta text-muted">
                  <span data-hue={d.hue} className="font-medium text-hue">
                    {d.kind}
                  </span>
                  {d.by && !d.asks?.length && `, ${t('by {who}, {time}', { who: d.by.name, time: ago(d.by.at) })}`}
                  {d.asks?.length ? (
                    <span className="line-clamp-2">{inline(d.asks.map((a) => a.replace(/\.$/, '')).join(' · '))}</span>
                  ) : null}
                </p>
              </div>
              <Icon name="chevron-right" className="mt-[3px] text-faint" />
            </li>
          ))}
          {!project.agentsMerge && open.data.some((c) => c.stage === 'review' && need(c, project) === 'look') && (
            <li className="border-t border-soft empty:hidden">
              <LetMerge plain />
            </li>
          )}
          {turns.length > FEW && !all && (
            <li className="border-t border-soft">
              <button
                type="button"
                className="min-h-9 w-full px-4 text-start text-meta text-accent hover:underline"
                onClick={() => setAll(true)}
              >
                {t('Show all {n}', { n: turns.length })}
              </button>
            </li>
          )}
        </Box>
        <HomeLine open={open.data} />
        <Box
          icon="circle-half"
          hue="blue"
          title={t('Being built')}
          count={live.length}
          action={<Open href={at('/team')} />}
          none={live.length ? undefined : t('Nobody is at work.')}
        >
          {live.slice(0, FEW).map((c) => (
            <li key={c.ref} className="border-t border-soft first:border-0">
              <Row change={c} />
            </li>
          ))}
        </Box>
        {waiting.length > 0 && (
          <Box icon="hourglass" hue="teal" title={t('Built, waiting')} count={waiting.length}>
            {waiting.slice(0, FEW).map((c) => (
              <li key={c.ref} className="border-t border-soft first:border-0">
                <Row change={c} />
              </li>
            ))}
          </Box>
        )}
        <InLineBox changes={open.data} inputs={inputs} />
      </div>
    </Page>
  )
}
