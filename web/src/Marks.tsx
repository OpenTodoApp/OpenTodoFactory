// Points with words and lines drawn by hand on a picture: how they look, the same everywhere.
import { createContext } from 'react'
import type { Marks, Note } from './api'

/** Whether the pictures shown in it can be marked: they belong to an entry one may write under. */
export const Markable = createContext(false)

/** A point's number, on a picture and before its words. It is as red as in the picture that agents get. */
export function Dot({ n, className = '' }: { n: number; className?: string }) {
  return (
    <span
      className={`grid size-6 shrink-0 place-items-center rounded-full border-2 border-white bg-[#d92d35] text-meta leading-none font-semibold text-white tabular-nums shadow-1 ${className}`}
    >
      {n}
    </span>
  )
}

/** What was put on a picture, over it. */
export function Drawn({ points = [], strokes = [] }: Pick<Marks, 'points' | 'strokes'>) {
  return (
    <span className="pointer-events-none absolute inset-0">
      <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full">
        {[
          { color: '#fff', width: 5 },
          { color: '#d92d35', width: 3 },
        ].map(({ color, width }) =>
          strokes.map((s, i) => (
            <polyline
              key={color + i}
              points={s.join(' ')}
              fill="none"
              stroke={color}
              strokeWidth={width}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )),
        )}
      </svg>
      {points.map((p, i) => (
        <span key={i} className="absolute -translate-1/2" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
          <Dot n={i + 1} />
        </span>
      ))}
    </span>
  )
}

/** The words of each point, and what was answered. */
export function Points({ said, answers }: { said?: string[]; answers?: string[] }) {
  return (
    <ol className="grid gap-2">
      {(said ?? answers ?? []).map((text, i) => (
        <li key={i} className="flex items-start gap-2.5 text-body">
          <Dot n={i + 1} className="-mt-0.5" />
          <span className="min-w-0 wrap-anywhere">
            <span className={`block ${said && answers ? 'text-muted' : ''}`}>{text}</span>
            {said && answers && <span className="block font-medium text-strong">{answers[i]}</span>}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** A message about points without their list, which is shown by itself. */
export function unlisted(n: Note): string {
  const list = (n.marks?.answers ?? n.marks?.points?.map((p) => p.text) ?? [])
    .map((s, i) => `${i + 1}. ${s}`)
    .join('\n')
  return n.text.endsWith(list) ? n.text.slice(0, n.text.length - list.length).trim() : n.text
}

/** The points a message is about, with their newest answer. */
export function round(n: Note, talk: Note[]): { asked: Note; answer?: Note } | undefined {
  const asked = n.marks?.to ? talk.find((x) => x.id === n.marks!.to) : n
  if (!asked?.marks?.points) return
  return { asked, answer: n.marks?.to ? n : talk.findLast((x) => x.marks?.to === asked.id) }
}
