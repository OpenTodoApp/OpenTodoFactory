// How it was and how it is, at one place, with a line between them that a pointer, a finger or the arrow keys move.
import { useState, type PointerEvent } from 'react'
import type { Image } from './api'
import { t } from './i18n'
import { Enlarge } from './Large'
import { useHere } from './parts'
import { Icon } from './ui/Icon'

const TAG =
  'pointer-events-none absolute bottom-3 rounded-full bg-black/70 px-2.5 py-1 text-meta font-medium text-white'

export function Compare({ before, after }: { before: Image; after: Image }) {
  const { project } = useHere()
  const [at, setAt] = useState(50)
  const src = (i: Image) => `/api/v1/projects/${project.slug}/images/${i.id}`
  const follow = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.round(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100))))
  }
  return (
    <figure className="card relative grid w-full place-items-center overflow-hidden">
      <div
        className="relative w-fit max-w-full cursor-ew-resize touch-pan-y select-none"
        onPointerDown={(e) => {
          if (e.button) return
          e.currentTarget.setPointerCapture?.(e.pointerId)
          follow(e)
        }}
        onPointerMove={(e) => e.buttons && follow(e)}
      >
        <img
          src={src(after)}
          alt={after.label || t('After')}
          draggable={false}
          className="block max-h-144 max-w-full"
        />
        <img
          src={src(before)}
          alt={before.label || t('Before')}
          draggable={false}
          className="absolute inset-0 size-full bg-sunken object-contain object-top"
          style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}
        />
        <input
          type="range"
          min={0}
          max={100}
          value={at}
          onChange={(e) => setAt(+e.target.value)}
          aria-label={t('How much of before is seen')}
          aria-valuetext={`${at}%`}
          className="peer pointer-events-none absolute inset-0 size-full opacity-0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-(--ot-accent)"
          style={{ left: `${at}%` }}
        >
          <span className="absolute top-1/2 left-1/2 grid size-10 -translate-1/2 place-items-center rounded-full bg-accent text-on-accent shadow-3">
            <span className="flex">
              <Icon name="chevron-right" size="xs" className="rotate-180" />
              <Icon name="chevron-right" size="xs" />
            </span>
          </span>
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 peer-focus-visible:inset-ring-2 peer-focus-visible:inset-ring-(--ot-accent)"
        />
        {at > 15 && <span className={`${TAG} left-3`}>{t('Before')}</span>}
        {at < 85 && <span className={`${TAG} right-3`}>{t('After')}</span>}
      </div>
      <Enlarge
        all={[after, before].map((i, n) => ({ id: i.id, name: n ? t('Before') : t('After') }))}
        at={0}
        className="ui-btn ui-btn--secondary ui-btn--icon ui-btn--md absolute! top-3 right-3"
      >
        <Icon name="maximize" />
        <span className="sr-only">{t('See it large')}</span>
      </Enlarge>
    </figure>
  )
}
