// What happened: each idea, feedback and change once, with how far it is; and, on demand, the record of every step.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Change, type Event, type Thing } from '../api'
import { lang, t, when } from '../i18n'
import { PLACES, placeOf, Road } from '../Line'
import { signOf } from '../List'
import { held } from '../need'
import { Empty, Page, run, useHere, Waiting } from '../parts'
import { plain } from '../plain'
import { go, Link, usePlace } from '../router'
import { EventLine, eventHref } from '../Trace'
import { Button } from '../ui/Button'
import { SegmentedControl } from '../ui/SegmentedControl'

const FULL = 100 // of a page, as the server sends them

/** What the server sends a page at a time, with the older ones as they are asked for. */
function useOlder<T>(path: string, id: (x: T) => number) {
  const { data, error } = useData<T[]>(path)
  const [older, setOlder] = useState<T[]>([])
  const [end, setEnd] = useState(false)
  const all = data && [...data, ...older.filter((o) => id(o) < id(data.at(-1)!))]
  const more =
    all && !end && all.length >= FULL
      ? () =>
          run(async () => {
            const next = await ask<T[]>('GET', `${path}?before=${id(all.at(-1)!)}`)
            setOlder([...older, ...next])
            setEnd(next.length < FULL)
          })
      : undefined
  return { all, error, more }
}

function Days<T extends { at: number }>({ all, children }: { all: T[]; children: (day: T[]) => ReactNode }) {
  const day = (x: T) =>
    new Date(x.at * 1000).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
  return [...new Set(all.map(day))].map((d) => (
    <section key={d}>
      <h2 className="mb-2 text-h3 text-strong first-letter:uppercase">{d}</h2>
      {children(all.filter((x) => day(x) === d))}
    </section>
  ))
}

const Older = ({ more }: { more?: () => void }) =>
  more ? (
    <Button className="justify-self-center" onClick={more}>
      {t('Older')}
    </Button>
  ) : null

function Things() {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const { all, error, more } = useOlder<Thing>(base + '/latest', (x) => x.event)
  const { data: open } = useData<Change[]>(base + '/changes')
  if (!all) return <Waiting error={error} />
  if (!all.length) return <Empty icon="history" title={t('Nothing here yet')} />
  const clock = (at: number) => new Date(at * 1000).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <Days all={all}>
        {(day) => (
          <ul className="panel overflow-hidden">
            {day.map((x) => {
              const c = open?.find((o) => o.ref === x.ref)
              const place = PLACES[placeOf(x.stage)]
              return (
                <li key={x.ref} className="border-t border-soft first:border-0">
                  <Link
                    href={`/${project.slug}/${x.kind === 'change' ? 'changes' : 'inbox'}/${x.ref}`}
                    className="group grid grid-cols-[minmax(0,1fr)_7.5rem_13rem_4.5rem] items-center gap-x-5 px-4 py-3 hover:bg-hover max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-2"
                  >
                    <span className="truncate text-body font-medium text-strong group-hover:text-accent max-md:line-clamp-2 max-md:whitespace-normal">
                      {x.kind === 'change' ? x.title : plain(x.title).title}
                    </span>
                    <span data-hue={place.hue} className="text-meta font-medium text-hue max-md:text-end">
                      {t(c && (c.left || held(c)) ? signOf(c).name : place.name)}
                    </span>
                    <Road stage={x.stage} of={c} />
                    <span
                      className="text-end text-meta whitespace-nowrap text-muted tabular-nums"
                      data-tip={when(x.at)}
                    >
                      {clock(x.at)}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Days>
      <Older more={more} />
    </>
  )
}

function Steps() {
  const { project } = useHere()
  const { all, error, more } = useOlder<Event>(`/projects/${project.slug}/events`, (x) => x.id)
  if (!all) return <Waiting error={error} />
  return (
    <>
      <Days all={all}>
        {(day) => (
          <div className="panel overflow-hidden py-1.5">
            {day.map((e) => (
              <Link key={e.id} href={eventHref(project, e)} className="block px-4 hover:bg-hover">
                <EventLine e={e.note === 'doc' ? { ...e, note: '' } : e} whole />
              </Link>
            ))}
          </div>
        )}
      </Days>
      <Older more={more} />
    </>
  )
}

export default function ActivityPage() {
  const { project } = useHere()
  const every = usePlace().query.has('every')
  return (
    <Page
      title={t('Activity')}
      actions={
        <SegmentedControl
          label={t('What to show')}
          value={every ? 'every' : 'once'}
          onChange={(v) => go(`/${project.slug}/activity${v === 'every' ? '?every' : ''}`)}
          options={[
            { id: 'once', label: t('How far it is') },
            { id: 'every', label: t('Every step') },
          ]}
        />
      }
    >
      <div className="grid grid-cols-1 gap-6">{every ? <Steps /> : <Things />}</div>
    </Page>
  )
}
