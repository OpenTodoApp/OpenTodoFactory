// Where a person begins: what waits for them, what is being built, what comes next.
import { useState } from 'react'
import { useData, type Change, type Counts, type Input, type Ready } from '../api'
import { useTurns } from '../Decide'
import { HandOff } from '../HandOff'
import { ago, t } from '../i18n'
import { Box, Row } from '../List'
import { Empty, Page, useHere, Waiting } from '../parts'
import { plain } from '../plain'
import { Link } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const DAY = 86400
const FEW = 6

export function Open({ href }: { href: string }) {
  return (
    <Link href={href} className="text-meta text-accent hover:underline">
      {t('See all')}
    </Link>
  )
}

export default function HomePage() {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const at = (to: string) => `/${project.slug}${to}`
  const turns = useTurns()
  const open = useData<Change[]>(base + '/changes')
  const ready = useData<Ready>(base + '/ready')
  const { data: out } = useData<Change[]>(base + '/changes?stage=shipped')
  const { data: inputs } = useData<Input[]>(base + '/inputs?state=new')
  const { data: whole } = useData<{ counts: Counts }>(base)
  const [handing, setHanding] = useState<string[]>()
  const [all, setAll] = useState(false)
  if (!turns || !open.data || !ready.data || !inputs || !whole)
    return (
      <Page title={t('Home')} head={<></>}>
        <Waiting error={open.error ?? ready.error} />
      </Page>
    )
  const live = open.data.filter((c) => c.work)
  const next = ready.data.ready
  const now = Date.now() / 1000
  const week = (out ?? []).filter((c) => now - c.shipped < 7 * DAY).toSorted((a, b) => b.shipped - a.shipped)
  const day = week.filter((c) => now - c.shipped < DAY)
  const said = inputs.filter((i) => i.kind === 'feedback' && !i.held).toSorted((a, b) => b.created - a.created)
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
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18.5rem]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Box
            title={t('Needs your answer')}
            count={turns.length}
            none={turns.length ? undefined : t('Nothing waits for you.')}
          >
            {turns.slice(0, all ? undefined : FEW).map((d) => (
              <li
                key={d.key}
                className="flex items-start gap-2.5 border-t border-soft px-4 py-2 first:border-0 hover:bg-hover"
              >
                <span data-hue={d.hue} className="mt-[3px] text-hue-solid">
                  <Icon name={d.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={d.href} className="text-body font-semibold text-strong wrap-anywhere hover:text-accent">
                    {d.question}
                  </Link>
                  <p className="mt-px text-meta text-muted">
                    {d.kind}
                    {d.by && `, ${t('by {who}, {time}', { who: d.by.name, time: ago(d.by.at) })}`}
                  </p>
                </div>
                <Link href={d.href} className="ui-btn ui-btn--secondary ui-btn--sm max-sm:hidden" tabIndex={-1}>
                  {d.verb}
                </Link>
              </li>
            ))}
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
          <Box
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
          <Box
            title={t('Next in line')}
            count={next.length}
            action={
              edit && next.length > 0 ? (
                <Button size="sm" onClick={() => setHanding([next[0].ref])}>
                  <Icon name="play" size="xs" />
                  {t('Start the first')}
                </Button>
              ) : undefined
            }
            none={next.length ? undefined : t('Nothing is ready to build.')}
          >
            {next.slice(0, 5).map((c) => (
              <li key={c.ref} className="border-t border-soft first:border-0">
                <Row change={c} />
              </li>
            ))}
          </Box>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Box
            title={t('Feedback')}
            count={said.length}
            action={<Open href={at('/feedback')} />}
            none={said.length ? undefined : t('Nobody waits to be heard')}
          >
            {said.slice(0, 5).map((i) => (
              <li key={i.ref} className="border-t border-soft first:border-0">
                <Link href={at('/inbox/' + i.ref)} className="block px-4 py-2 hover:bg-hover">
                  <span className="line-clamp-2 text-body text-strong wrap-anywhere">{plain(i.text).title}</span>
                  <span className="text-meta text-muted">
                    {t('by {who}, {time}', { who: i.by, time: ago(i.created) })}
                  </span>
                </Link>
              </li>
            ))}
          </Box>
          {week.length > 0 && (
            <Box
              title={day.length ? t('Released today') : t('Released this week')}
              count={(day.length ? day : week).length}
              action={<Open href={at('/pipeline?stage=shipped')} />}
            >
              {(day.length ? day : week).slice(0, 5).map((c) => (
                <li key={c.ref} className="border-t border-soft first:border-0">
                  <Link href={at('/changes/' + c.ref)} className="flex gap-2 px-4 py-2 text-body hover:bg-hover">
                    <span className="line-clamp-2 min-w-0 flex-1 text-strong wrap-anywhere">{c.title}</span>
                    <span className="mt-0.5 shrink-0 text-meta text-muted">{c.ref}</span>
                  </Link>
                </li>
              ))}
            </Box>
          )}
        </div>
      </div>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
    </Page>
  )
}
