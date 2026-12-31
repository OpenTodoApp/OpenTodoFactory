// Pictures dropped anywhere on a page, or pasted into it.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Refused } from './api'
import { many, t } from './i18n'
import { run, say, useHere } from './parts'
import { Icon } from './ui/Icon'

export const PICTURES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** Those of the files that can be added; it throws when there is none. */
export function pictures(files: Iterable<File>): File[] {
  const all = [...files].filter((f) => PICTURES.includes(f.type))
  if (!all.length) throw new Refused('', 'Only PNG, JPEG, WebP and GIF pictures can be added.', 400)
  return all
}

/** Sends one picture, and answers with its number. */
export async function sendPicture(project: string, file: File, of = '', kind = ''): Promise<number> {
  const q = new URLSearchParams({ ref: of, kind, label: '' })
  const res = await fetch(`/api/v1/projects/${project}/images?${q}`, { method: 'POST', body: file })
  const got = (await res.json().catch(() => ({}))) as { image?: number; error?: { message: string } }
  if (!res.ok || !got.image) throw new Refused('', got.error?.message ?? 'The picture could not be sent.', res.status)
  return got.image
}

/** Adds pictures to something, one after the other, so that they keep their order. */
export function useAddPictures(of: string) {
  const { project } = useHere()
  return async (files: Iterable<File>, kind = '') => {
    const n = await run(async () => {
      const all = pictures(files)
      for (const f of all) await sendPicture(project.slug, f, of, kind)
      return all.length
    })
    if (n) say(many('The picture is added.|{n} pictures are added.', n))
  }
}

const holds = (d: DataTransfer | null) => !!d && [...d.types].includes('Files')
const inDialog = () => !!document.querySelector('dialog[open]')

/** Hears files dropped anywhere in the window, or pasted. It gives how many pictures are held over it now, if any files are. */
export function useDrop(take: (files: File[]) => void, on = true): number | undefined {
  const [over, setOver] = useState<number>()
  const last = useRef(take)
  useEffect(() => {
    last.current = take
  })
  useEffect(() => {
    if (!on) return
    const hold = (e: DragEvent) => {
      if (!holds(e.dataTransfer)) return
      e.preventDefault() // or the browser opens the file in place of the page
      if (inDialog()) return
      setOver([...e.dataTransfer!.items].filter((i) => PICTURES.includes(i.type)).length)
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(undefined)
    }
    const drop = (e: DragEvent) => {
      if (!holds(e.dataTransfer)) return
      e.preventDefault()
      setOver(undefined)
      if (!inDialog()) last.current([...e.dataTransfer!.files])
    }
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => PICTURES.includes(f.type))
      // Words copied from a document bring a picture of themselves along: the words are meant.
      if (!files.length || e.defaultPrevented || e.clipboardData?.getData('text/plain') || inDialog()) return
      e.preventDefault()
      last.current(files)
    }
    const all = { dragenter: hold, dragover: hold, dragleave: leave, drop, paste }
    for (const [name, ear] of Object.entries(all)) window.addEventListener(name, ear as EventListener)
    return () => {
      for (const [name, ear] of Object.entries(all)) window.removeEventListener(name, ear as EventListener)
      setOver(undefined)
    }
  }, [on])
  return over
}

/** Says over the whole page what letting go does. */
export function Over({ n, where }: { n?: number; where: string }) {
  const page = document.getElementById('page')
  if (n === undefined || !page) return null
  return createPortal(
    <div className="pointer-events-none absolute inset-0 z-panel grid place-items-center bg-[color-mix(in_oklab,var(--ot-sheet)_82%,transparent)] p-4">
      <div
        className={`absolute inset-3 rounded-surface border-2 border-dashed ${n ? 'border-(--ot-accent)' : 'border-strong'}`}
      />
      <div
        role="status"
        className="flex items-center gap-3 rounded-surface border border-default bg-surface px-5 py-4 shadow-2"
      >
        <Icon name={n ? 'upload' : 'circle-slash'} className={n ? 'text-accent' : 'text-muted'} />
        <div>
          <p className="text-title text-strong">
            {n ? many('Drop to add the picture|Drop to add {n} pictures', n) : t('This is no picture')}
          </p>
          <p className="text-body text-muted">{n ? where : t('Only PNG, JPEG, WebP and GIF pictures can be added.')}</p>
        </div>
      </div>
    </div>,
    page,
  )
}

/** Makes the whole page of something take pictures. */
export function DropPictures({ of }: { of: string }) {
  const { edit, project } = useHere()
  const add = useAddPictures(of)
  const over = useDrop((files) => void add(files), edit)
  const where = of.startsWith(project.key + '-') ? t('Goes to {ref}.', { ref: of }) : t('Goes to this feature.')
  return <Over n={over} where={where} />
}
