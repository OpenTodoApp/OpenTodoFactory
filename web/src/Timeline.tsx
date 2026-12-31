// Who is at work, on a line of time that ends at now: a track for each agent, with every change as a bar from when it was
// begun to when it ended. Nothing here moves without a report behind it.
import { useEffect, useState } from 'react'
import type { Change, Run } from './api'
import { ago, many, t } from './i18n'
import { Ago } from './parts'
import { Link } from './router'
import type { Hue } from './ui/Chip'

const MINUTE = 60
const HOUR = 60 * MINUTE
/** How long someone may say nothing: QuietAfter of the server. */
export const QUIET = 45 * MINUTE
/** How far back the line may go, and where it has a mark. */
const SPANS = [
  { span: HOUR, marks: [45, 30, 15].map((n) => n * MINUTE) },
  { span: 2 * HOUR, marks: [90, 60, 30].map((n) => n * MINUTE) },
  { span: 4 * HOUR, marks: [3 * HOUR, 2 * HOUR, HOUR] },
  { span: 8 * HOUR, marks: [6 * HOUR, 4 * HOUR, 2 * HOUR] },
  { span: 24 * HOUR, marks: [18 * HOUR, 12 * HOUR, 6 * HOUR] },
]
const HUES: Hue[] = ['violet', 'cyan', 'blue', 'green', 'pink', 'indigo', 'teal', 'lime']
const REST = 5
const LANE = 52

interface Track {
  who: string
  hue: Hue
  /** Bars that would lie on each other are in lanes of their own. */
  lanes: Run[][]
  /** What it is on now, the last begun first. */
  on: Run[]
  last: number
}

/** A track for each agent: first those at work, then those who were lately. */
export function tracks(runs: Run[]): Track[] {
  const all: Track[] = []
  for (const r of runs.toSorted((a, b) => a.started - b.started)) {
    let track = all.find((x) => x.who === r.who)
    if (!track) all.push((track = { who: r.who, hue: HUES[all.length % HUES.length], lanes: [], on: [], last: 0 }))
    const lane = track.lanes.find((l) => l.at(-1)!.ended && l.at(-1)!.ended <= r.started)
    if (lane) lane.push(r)
    else track.lanes.push([r])
    if (!r.ended) track.on.unshift(r)
    track.last = Math.max(track.last, r.ended || r.beat)
  }
  const rest = all.filter((x) => !x.on.length).toSorted((a, b) => b.last - a.last)
  return [...all.filter((x) => x.on.length), ...rest.slice(0, REST)]
}

/** The shortest line that has all that is under way, or the last that was. Who is quiet for long does not stretch it. */
export function spanOf(runs: Run[], now: number) {
  const all = runs.filter((r) => !r.ended)
  const live = all.filter((r) => now - r.beat <= QUIET)
  const on = live.length ? live : all
  const from = on.length ? Math.min(...on.map((r) => r.started)) : Math.max(...runs.map((r) => r.started))
  return SPANS.find((s) => now - from < s.span * 0.95) ?? SPANS.at(-1)!
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const two = (n: number) => String(n).padStart(2, '0')
  const [h, m] = [Math.floor(s / HOUR), Math.floor((s % HOUR) / MINUTE)]
  return h ? `${h}:${two(m)}:${two(s % MINUTE)}` : `${two(m)}:${two(s % MINUTE)}`
}

const brief = (who: string) => who.replace(/^.*?, thread /, '').replace(/ \([^)]*\)$/, '')

export function useNow() {
  const [now, set] = useState(() => Date.now() / 1000)
  useEffect(() => {
    const tick = setInterval(() => document.hidden || set(Date.now() / 1000), 1000)
    return () => clearInterval(tick)
  }, [])
  return now
}

export const Pulse = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={`size-2 shrink-0 rounded-full ${on ? 'pulse-dot bg-success' : 'bg-stat-track'}`}
  />
)

/** One piece for each task, as many full as are done; the next one breathes. */
export function Steps({ done, all, live }: { done: number; all: number; live: boolean }) {
  if (!all) return null
  if (all > 12)
    return (
      <span className="block h-1 overflow-hidden rounded-full bg-hue-solid/25">
        <span className="block h-full bg-hue-solid" style={{ width: `${(100 * done) / all}%` }} />
      </span>
    )
  return (
    <span className="flex gap-1">
      {Array.from({ length: all }, (_, n) => (
        <span
          key={n}
          data-full={n < done}
          className={`h-1 min-w-0 flex-1 rounded-full transition-colors duration-700 ${n < done ? 'bg-hue-solid' : 'bg-hue-solid/25'} ${live && n === done ? 'pulse-dot' : ''}`}
        />
      ))}
    </span>
  )
}

export function Timeline({ runs, open, base }: { runs: Run[]; open: Change[]; base: string }) {
  const now = useNow()
  const { span, marks } = spanOf(runs, now)
  const from = now - span
  const x = (at: number) => (Math.max(0, Math.min(at, now) - from) / span) * 100
  const seen = runs.filter((r) => !r.ended || r.ended > from)
  const rows = tracks(seen)
  const mark = (s: number) => (s < HOUR || s % HOUR ? t('{n} min', { n: s / MINUTE }) : t('{n} h', { n: s / HOUR }))
  const cols = 'sm:grid sm:grid-cols-[17rem_minmax(0,1fr)]'
  const quiet = (r: Run) => now - r.beat > QUIET
  const bar = (r: Run) => {
    const c = open.find((o) => o.ref === r.ref)
    const title = c?.title ?? r.title
    const [left, right] = [x(r.started), r.ended ? x(r.ended) : 100]
    const tasks = c && c.tasks > 0 && t('{done} of {all} tasks', { done: c.done, all: c.tasks })
    const place = { left: `${left}%`, width: `max(${right - left}%, 0.5rem)` }
    if (r.ended)
      return (
        <Link
          key={r.ref + r.started}
          href={`${base}/changes/${r.ref}`}
          data-tip={`${r.ref} ${title}, ${clock(r.ended - r.started)}`}
          aria-label={`${r.ref} ${title}`}
          className="@container absolute inset-y-2 flex items-center overflow-hidden rounded-control border border-default bg-sunken text-meta text-muted hover:border-strong hover:text-default"
          style={place}
        >
          <span className="hidden truncate px-2 @min-[4.25rem]:block">
            {r.ref} <span className="hidden @min-[12rem]:inline">{title}</span>
          </span>
        </Link>
      )
    const said = quiet(r) ? ((x(r.beat) - left) / (100 - left || 1)) * 100 : 100
    return (
      <Link
        key={r.ref + r.started}
        href={`${base}/changes/${r.ref}`}
        data-tip={[`${r.ref} ${title}`, tasks].filter(Boolean).join(', ')}
        aria-label={[`${r.ref} ${title}`, tasks].filter(Boolean).join(', ')}
        className="group @container absolute inset-y-1 flex min-w-6 flex-col justify-center overflow-hidden rounded-s-control"
        style={{ right: 0, width: place.width }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 rounded-s-control border border-e-0 border-hue-solid/50 bg-hue-soft group-hover:border-hue-solid"
          style={{ width: `${said}%` }}
        />
        {said < 100 && (
          <span
            aria-hidden="true"
            data-quiet
            className="absolute inset-y-0 right-0 border border-x-0 border-dashed border-hue-solid/50"
            style={{ width: `${100 - said}%` }}
          />
        )}
        <span className="relative grid gap-1.5 px-2.5 @max-[4rem]:px-1.5">
          <span className="truncate text-meta text-hue">
            <span className="font-semibold @max-[4rem]:hidden">{r.ref}</span>{' '}
            <span className="@max-[9rem]:hidden">{title}</span>
          </span>
          {c && <Steps done={c.done} all={c.tasks} live={!quiet(r)} />}
        </span>
      </Link>
    )
  }
  return (
    <section aria-label={t('At work, up to now')} className="panel overflow-hidden">
      <div className={`${cols} border-b border-default`}>
        <p className="flex h-10 items-center gap-2 border-e border-default px-4 text-body text-muted max-sm:hidden">
          {many('{n} at work|{n} at work', rows.filter((r) => r.on.length).length)}
        </p>
        <div className="relative me-5 h-10 text-hint text-muted max-sm:ms-4" aria-hidden="true">
          {marks.map((m) => (
            <span
              key={m}
              className="absolute top-3 -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${x(now - m)}%` }}
            >
              −{mark(m)}
            </span>
          ))}
          <span className="absolute top-3 right-0 translate-x-1/3 font-semibold text-accent">{t('now')}</span>
        </div>
      </div>
      <ul>
        {rows.map((r) => {
          const on = r.on[0]
          return (
            <li key={r.who} data-hue={r.hue} className={`${cols} border-t border-soft first:border-0`}>
              <div className="grid min-w-0 content-center gap-0.5 px-4 max-sm:pt-3 sm:border-e sm:border-default">
                <p className="flex min-w-0 items-center gap-2">
                  <Pulse on={!!on && !quiet(on)} />
                  <span data-tip={r.who} className="min-w-0 flex-1 truncate text-body font-semibold text-strong">
                    {brief(r.who)}
                  </span>
                  {!on ? (
                    <span className="text-meta text-muted">
                      <Ago at={r.last} />
                    </span>
                  ) : quiet(on) ? (
                    <span className="text-meta whitespace-nowrap text-warning">
                      {t('last sign {time}', { time: ago(on.beat) })}
                    </span>
                  ) : (
                    <span role="timer" className="text-title font-semibold text-hue tabular-nums">
                      {clock(now - on.started)}
                    </span>
                  )}
                </p>
                {on && (
                  <p className="truncate ps-4 text-meta text-muted">
                    {open.find((c) => c.ref === on.ref)?.title ?? on.title}
                  </p>
                )}
              </div>
              <div className="relative me-5 overflow-hidden border-e-2 border-accent py-2 max-sm:ms-4">
                {marks.map((m) => (
                  <span
                    key={m}
                    aria-hidden="true"
                    className="absolute inset-y-0 border-s border-soft"
                    style={{ left: `${x(now - m)}%` }}
                  />
                ))}
                {r.lanes.map((lane, n) => (
                  <div key={n} className="relative" style={{ height: LANE }}>
                    {lane.map(bar)}
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
