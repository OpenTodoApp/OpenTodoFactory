import { useState } from 'react'
import { ask, useData, type Event } from '../api'
import { lang, t } from '../i18n'
import { Page, run, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { EventLine } from '../Trace'
import { Button } from '../ui/Button'

export default function ActivityPage() {
  const { project } = useHere()
  const base = `/projects/${project.slug}/events`
  const { data, error } = useData<Event[]>(base)
  const [older, setOlder] = useState<Event[]>([])
  const [end, setEnd] = useState(false)
  if (!data)
    return (
      <Page title={t('Activity')}>
        <Waiting error={error} />
      </Page>
    )
  const all = [...data, ...older.filter((o) => o.id < (data.at(-1)?.id ?? 0))]
  const day = (e: Event) =>
    new Date(e.at * 1000).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
  const days = [...new Set(all.map(day))]
  const to = (e: Event) => {
    if (['said', 'answered', 'dismissed', 'reopened', 'discussed', 'let in', 'tended'].includes(e.verb) && e.ref)
      return `/${project.slug}/inbox/${e.ref}`
    if (['found', 'resolved', 'open'].includes(e.verb)) return `/${project.slug}/findings?at=${e.ref}`
    if (e.note === 'doc') return `/${project.slug}/docs/${e.ref}`
    if (e.ref.startsWith(project.key + '-')) return `/${project.slug}/changes/${e.ref}`
    return e.ref ? `/${project.slug}/features/${e.ref}` : `/${project.slug}/activity`
  }
  return (
    <Page title={t('Activity')}>
      <div className="grid grid-cols-1 gap-10">
        {days.map((d) => (
          <section key={d}>
            <h2 className="mb-3 text-title text-strong first-letter:uppercase">{d}</h2>
            <div className="panel overflow-hidden py-1.5">
              {all
                .filter((e) => day(e) === d)
                .map((e) => (
                  <Link key={e.id} href={to(e)} className="block px-5 hover:bg-hover">
                    <EventLine e={e.note === 'doc' ? { ...e, note: '' } : e} whole />
                  </Link>
                ))}
            </div>
          </section>
        ))}
        {!end && all.length >= 100 && (
          <Button
            className="justify-self-center"
            onClick={() =>
              run(async () => {
                const more = await ask<Event[]>('GET', `${base}?before=${all.at(-1)!.id}`)
                setOlder([...older, ...more])
                setEnd(more.length < 100)
              })
            }
          >
            {t('Older')}
          </Button>
        )}
      </div>
    </Page>
  )
}
