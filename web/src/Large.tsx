// A picture as large as the window, over the page it is on.
import { useRef, useState, type ReactNode } from 'react'
import { t } from './i18n'
import { useHere } from './parts'
import { Icon } from './ui/Icon'
import { useModal } from './ui/useModal'

export interface Picture {
  id: number
  /** What it shows: the answer it belongs to, or its label. */
  name: string
}

/** Shows a picture large when it is pressed, and from there the others it stands with. */
export function Enlarge({
  all,
  at,
  className = '',
  children,
}: {
  all: Picture[]
  at: number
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
      {open && <Large all={all} from={at} onClose={() => setOpen(false)} />}
    </>
  )
}

function Large({ all, from, onClose }: { all: Picture[]; from: number; onClose: () => void }) {
  const { project } = useHere()
  const ref = useModal()
  const [at, setAt] = useState(Math.max(0, from))
  const [real, setReal] = useState(false)
  const began = useRef<number>(undefined)
  const p = all[at]
  const go = (by: number) => {
    if (!all[at + by]) return
    setAt(at + by)
    setReal(false)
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
        if (e.key === 'ArrowLeft') go(-1)
        if (e.key === 'ArrowRight') go(1)
      }}
    >
      <header className="flex min-h-14 items-center gap-2 border-b border-default ps-4 pe-2.5">
        <p aria-live="polite" className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-strong">{p.name}</span>
          {all.length > 1 && (
            <span className="block text-meta text-muted">{t('{n} of {all}', { n: at + 1, all: all.length })}</span>
          )}
        </p>
        {all.length > 1 && (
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
      <div
        key={p.id}
        className={`min-h-0 flex-1 bg-sunken ${real ? 'overflow-auto' : 'overflow-hidden p-3'}`}
        onTouchStart={(e) => (began.current = e.touches.length === 1 && !real ? e.touches[0].clientX : undefined)}
        onTouchEnd={(e) => {
          const moved = e.changedTouches[0].clientX - (began.current ?? e.changedTouches[0].clientX)
          if (Math.abs(moved) > 50) go(moved < 0 ? 1 : -1)
        }}
      >
        <button
          type="button"
          aria-label={real ? t('Fit it to the window') : t('See it at its real size')}
          className={real ? 'block min-w-max cursor-zoom-out' : 'block size-full cursor-zoom-in'}
          onClick={() => setReal(!real)}
        >
          <img
            src={`/api/v1/projects/${project.slug}/images/${p.id}`}
            alt={p.name}
            className={real ? 'max-w-none' : 'size-full object-contain'}
          />
        </button>
      </div>
    </dialog>
  )
}
