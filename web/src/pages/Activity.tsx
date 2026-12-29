import { useState } from 'react'
import { ask, useData, type Event } from '../api'
import { lang, t } from '../i18n'
import { Page, run, useHere, Waiting } from '../parts'
import { Link } from '../router'
import { EventLine, eventHref } from '../Trace'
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
  return (
    <Page title={t('Activity')}>
      <div className="grid grid-cols-1 gap-6">
        {days.map((d) => (
          <section key={d}>
            <h2 className="mb-2 text-h3 text-strong first-letter:uppercase">{d}</h2>
            <div className="panel overflow-hidden py-1.5">
              {all
                .filter((e) => day(e) === d)
                .map((e) => (
                  <Link key={e.id} href={eventHref(project, e)} className="block px-4 hover:bg-hover">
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
