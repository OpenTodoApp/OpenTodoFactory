// A picture as large as the window, over the page it is on; and there, pointing at what is wrong in it.
import { use, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { ask, type Marks } from './api'
import { t } from './i18n'
import { Dot, Drawn, Markable, Points } from './Marks'
import { run, useHere } from './parts'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'
import { SegmentedControl } from './ui/SegmentedControl'
import { useModal } from './ui/useModal'

export interface Picture {
  id: number
  /** What it shows: the answer it belongs to, or its label. */
  name: string
  /** What was put on it and sent. */
  marks?: Marks
}

/** What was pointed at, and the answers to it: they stay in sight for the old picture and the new one. */
interface Said {
  points: string[]
  answers?: string[]
}

/** Shows a picture large when it is pressed, and from there the others it stands with. */
export function Enlarge({
  all,
  at,
  said,
  className = '',
  children,
}: {
  all: Picture[]
  at: number
  said?: Said
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        data-tip={t('See it large')}
        className={`cursor-zoom-in ${className}`}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {open && <Large all={all} from={at} said={said} onClose={() => setOpen(false)} />}
    </>
  )
}

function Large({ all, from, said, onClose }: { all: Picture[]; from: number; said?: Said; onClose: () => void }) {
  const ref = useModal()
  const [at, setAt] = useState(Math.max(0, from))
  const p = all[at]
  const go = (by: number) => {
    if (all[at + by]) setAt(at + by)
  }
  const step = (by: number, name: string) => (
    <button
      type="button"
      className="ui-btn ui-btn--secondary ui-btn--icon ui-btn--md"
      aria-label={name}
      data-tip={name}
      disabled={!all[at + by]}
      onClick={() => go(by)}
    >
      <Icon name={by < 0 ? 'arrow-left' : 'arrow-right'} />
    </button>
  )
  return (
    <dialog
      ref={ref}
      aria-label={p.name}
      className="ui-dialog h-[calc(100dvh-1.5rem)] max-h-none! w-[calc(100vw-1.5rem)]!"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.target instanceof HTMLTextAreaElement) return
        if (e.key === 'ArrowLeft') go(-1)
        if (e.key === 'ArrowRight') go(1)
      }}
    >
      <header className="flex min-h-14 items-center gap-2 border-b border-default ps-4 pe-2.5">
        {said && all.length > 1 ? (
          <div className="min-w-0 flex-1">
            <SegmentedControl
              label={t('Which picture')}
              options={all.map((x, i) => ({ id: String(i), label: x.name }))}
              value={String(at)}
              onChange={(i) => setAt(Number(i))}
            />
          </div>
        ) : (
          <p aria-live="polite" className="min-w-0 flex-1">
            <span className="block truncate text-body font-semibold text-strong">{p.name}</span>
            {all.length > 1 && (
              <span className="block text-meta text-muted">{t('{n} of {all}', { n: at + 1, all: all.length })}</span>
            )}
          </p>
        )}
        {!said && all.length > 1 && (
          <>
            {step(-1, t('The one before'))}
            {step(1, t('The next one'))}
          </>
        )}
        <button
          type="button"
          data-focus
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--md"
          aria-label={t('Close')}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </header>
      <Sheet key={p.id} p={p} said={said} go={go} onClose={onClose} />
    </dialog>
  )
}

type Draft = Required<Pick<Marks, 'points' | 'strokes'>>
const NONE: Draft = { points: [], strokes: [] }
/** What was put on pictures and not sent, so that closing one loses nothing. */
const drafts = new Map<string, Draft>()

/** One picture, and what one puts on it. */
function Sheet({ p, said, go, onClose }: { p: Picture; said?: Said; go: (by: number) => void; onClose: () => void }) {
  const { project } = useHere()
  const may = use(Markable)
  const src = `/projects/${project.slug}/images/${p.id}`
  const [real, setReal] = useState(false)
  const [ratio, setRatio] = useState<number>()
  const [tool, setTool] = useState<'point' | 'draw'>()
  const [draft, setDraft] = useState(drafts.get(src) ?? NONE)
  const [line, setLine] = useState<number[]>()
  const [busy, setBusy] = useState(false)
  const began = useRef<number>(undefined)
  const { points, strokes } = draft
  const own = points.length > 0 || strokes.length > 0
  const put = (d: Draft) => {
    drafts.set(src, d)
    setDraft(d)
  }
  const spot = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const b = e.currentTarget.getBoundingClientRect()
    const part = (v: number) => Math.round(Math.min(1, Math.max(0, v || 0)) * 1e4) / 1e4
    return [part((e.clientX - b.left) / b.width), part((e.clientY - b.top) / b.height)]
  }
  const point = ([x, y]: number[]) => ({ x, y, text: '' })
  const draw = (e: PointerEvent) => {
    if (!line) return
    const [x, y] = spot(e)
    if (Math.hypot(x - line.at(-2)!, y - line.at(-1)!) > 0.003) setLine([...line, x, y])
  }
  const drawn = () => {
    setLine(undefined)
    if (!line || line.length < 4) return
    // A line belongs to the point one is about; when that has its words, the line is about something new.
    const next = !points.length || points.at(-1)!.text.trim() ? [...points, point(line)] : points
    put({ points: next, strokes: [...strokes, line] })
  }
  const undo = () => {
    const [x, y] = strokes.at(-1)!
    const last = points.at(-1)
    const made = last && !last.text && last.x === x && last.y === y
    put({ points: made ? points.slice(0, -1) : points, strokes: strokes.slice(0, -1) })
  }
  const send = async () => {
    setBusy(true)
    const done = await run(async () => {
      await ask('POST', src + '/marks', draft)
      return true
    }, t('It is in line for an agent.'))
    setBusy(false)
    if (!done) return
    drafts.delete(src)
    onClose()
  }
  const picture = (
    <>
      <img
        src={'/api/v1' + src}
        alt={p.name}
        draggable={false}
        onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || undefined)}
        className={real ? 'max-w-none select-none' : 'size-full object-contain select-none'}
      />
      {own || tool ? (
        <Drawn points={points} strokes={line ? [...strokes, line] : strokes} />
      ) : (
        p.marks && <Drawn points={p.marks.points} strokes={p.marks.strokes} />
      )}
    </>
  )
  const shape = { className: `relative block ${real ? 'w-max' : 'max-h-full max-w-full'}` }
  const style = real ? undefined : ratio ? { width: `min(100cqw, ${100 * ratio}cqh)`, aspectRatio: ratio } : undefined
  const sizes = real ? t('Fit it to the window') : t('See it at its real size')
  const tools = (way: 'point' | 'draw', icon: 'circle-dot' | 'pencil', label: string) => (
    <button
      type="button"
      aria-pressed={tool === way}
      onClick={() => setTool(tool === way ? undefined : way)}
      className={`ui-btn ui-btn--ghost ui-btn--md ${tool === way ? 'bg-selected text-strong' : ''}`}
    >
      <Icon name={icon} />
      {label}
    </button>
  )
  return (
    <>
      <div
        className={`[container-type:size] min-h-0 flex-1 bg-sunken ${real ? 'overflow-auto' : 'overflow-hidden p-3'}`}
        onTouchStart={(e) =>
          (began.current = e.touches.length === 1 && !real && !tool ? e.touches[0].clientX : undefined)
        }
        onTouchEnd={(e) => {
          const moved = e.changedTouches[0].clientX - (began.current ?? e.changedTouches[0].clientX)
          if (Math.abs(moved) > 50) go(moved < 0 ? 1 : -1)
        }}
      >
        <div className={real ? 'w-max' : 'grid size-full place-items-center'}>
          {tool ? (
            <div
              {...shape}
              style={{ ...style, touchAction: tool === 'draw' ? 'none' : undefined, cursor: 'crosshair' }}
              data-canvas
              onClick={(e) => {
                if (tool !== 'point') return
                put({ points: [...points, point(spot(e))], strokes })
              }}
              onPointerDown={(e) => {
                if (tool !== 'draw' || !e.isPrimary) return
                e.currentTarget.setPointerCapture(e.pointerId)
                setLine(spot(e))
              }}
              onPointerMove={draw}
              onPointerUp={drawn}
              onPointerCancel={() => setLine(undefined)}
            >
              {picture}
            </div>
          ) : (
            <button
              type="button"
              aria-label={sizes}
              {...shape}
              style={{ ...style, cursor: real ? 'zoom-out' : 'zoom-in' }}
              onClick={() => setReal(!real)}
            >
              {picture}
            </button>
          )}
        </div>
      </div>
      {own ? (
        <ol className="grid max-h-[32dvh] shrink-0 gap-2 overflow-y-auto border-t border-default p-3">
          {points.map((x, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <Dot n={i + 1} className="mt-1.5" />
              <textarea
                rows={1}
                // A new point asks at once what is wrong there; a line is often drawn in more than one go.
                autoFocus={tool === 'point' && i === points.length - 1 && !x.text}
                value={x.text}
                maxLength={1000}
                aria-label={t('What is wrong at point {n}?', { n: i + 1 })}
                placeholder={t('What is wrong here?')}
                onChange={(e) =>
                  put({ strokes, points: points.map((y, n) => (n === i ? { ...y, text: e.target.value } : y)) })
                }
                className="ui-input field-sizing-content max-h-28 min-w-0 flex-1 resize-none"
              />
              <Button
                variant="ghost"
                className="ui-btn--icon"
                aria-label={t('Take away point {n}', { n: i + 1 })}
                onClick={() => put({ strokes, points: points.filter((_, n) => n !== i) })}
              >
                <Icon name="x" />
              </Button>
            </li>
          ))}
          {!points.length && <li className="text-body text-muted">{t('Point at it too, and say what is wrong.')}</li>}
        </ol>
      ) : (
        said && (
          <div className="max-h-[32dvh] shrink-0 overflow-y-auto border-t border-default px-4 py-3">
            <Points said={said.points} answers={said.answers} />
          </div>
        )
      )}
      {may && (
        <footer className="flex shrink-0 flex-wrap items-center gap-1 border-t border-default p-2 pb-[max(--spacing(2),env(safe-area-inset-bottom))]">
          {tools('point', 'circle-dot', t('Point'))}
          {tools('draw', 'pencil', t('Draw'))}
          {strokes.length > 0 && (
            <Button
              variant="ghost"
              className="ui-btn--icon"
              aria-label={t('Take back the last line')}
              data-tip={t('Take back the last line')}
              onClick={undo}
            >
              <Icon name="rotate-cw" className="-scale-x-100" />
            </Button>
          )}
          {tool && (
            <Button
              variant="ghost"
              className="ui-btn--icon"
              aria-label={sizes}
              data-tip={sizes}
              onClick={() => setReal(!real)}
            >
              <Icon name="search" />
            </Button>
          )}
          {own && (
            <Button
              variant="primary"
              className="ms-auto"
              disabled={busy || !points.length || points.some((x) => !x.text.trim())}
              onClick={() => void send()}
            >
              {t('Send to the agents')}
            </Button>
          )}
        </footer>
      )}
    </>
  )
}
