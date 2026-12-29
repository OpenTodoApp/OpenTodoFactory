// The entries of a project to link to: ideas, feedback and changes, to find by their number or their words.
import { useState } from 'react'
import { useData, type Change, type Input } from './api'
import { t } from './i18n'
import { Dialog, STAGE, useHere } from './parts'
import { plain } from './plain'
import { Icon, type IconName } from './ui/Icon'

export interface Entry {
  ref: string
  title: string
  icon: IconName
  href: string
  over: boolean
}

/** All of them, what is still open first and the newest first. */
export function useEntries(): Entry[] {
  const { project } = useHere()
  const { data: inputs } = useData<Input[]>(`/projects/${project.slug}/inputs`)
  const { data: changes } = useData<Change[]>(`/projects/${project.slug}/changes`)
  const number = (e: Entry) => Number(e.ref.split('-').at(-1))
  return [
    ...(inputs ?? []).map((i) => ({
      ref: i.ref,
      title: plain(i.text).title,
      icon: i.kind === 'idea' ? ('lightbulb' as const) : ('message-square' as const),
      href: `/${project.slug}/inbox/${i.ref}`,
      over: i.state !== 'new',
    })),
    ...(changes ?? []).map((c) => ({
      ref: c.ref,
      title: c.title,
      icon: STAGE[c.stage].icon,
      href: `/${project.slug}/changes/${c.ref}`,
      over: c.stage === 'shipped' || c.stage === 'dropped',
    })),
  ].toSorted((a, b) => Number(a.over) - Number(b.over) || number(b) - number(a))
}

/** Those that have every word looked for in their number or title. */
export function find(all: Entry[], query: string, most: number): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return all.filter((e) => words.every((w) => `${e.ref} ${e.title}`.toLowerCase().includes(w))).slice(0, most)
}

export function EntryLine({ entry: e }: { entry: Entry }) {
  return (
    <>
      <Icon name={e.icon} className="text-muted" />
      <span className="min-w-0 flex-1 truncate">{e.title}</span>
      <span className="shrink-0 text-meta text-muted">{e.ref}</span>
    </>
  )
}

/** Finds one entry in a window of its own. */
export function EntryPicker({
  not,
  onChoose,
  onClose,
}: {
  /** Those that are linked already. */
  not: string[]
  onChoose: (e: Entry) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const all = useEntries().filter((e) => !not.includes(e.ref))
  const hits = find(all, query, 8)
  return (
    <Dialog title={t('Link an entry')} onClose={onClose}>
      <input
        data-focus
        type="search"
        className="ui-input"
        aria-label={t('Search by number or words')}
        placeholder={t('Search by number or words')}
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setAt((at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length))
          } else if (e.key === 'Enter' && hits[at]) {
            e.preventDefault()
            onChoose(hits[at])
          }
        }}
      />
      <ul className="mt-2 min-h-72">
        {hits.map((e, n) => (
          <li key={e.ref}>
            <button
              type="button"
              onClick={() => onChoose(e)}
              className={`flex min-h-10 w-full items-center gap-2.5 rounded-control px-2.5 text-start text-body hover:bg-hover ${n === at ? 'bg-hover' : ''}`}
            >
              <EntryLine entry={e} />
            </button>
          </li>
        ))}
        {!hits.length && <li className="px-2.5 py-3 text-body text-muted">{t('No entry has these words.')}</li>}
      </ul>
    </Dialog>
  )
}
