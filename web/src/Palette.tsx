import { useEffect, useRef, useState } from 'react'
import { ask, type Hit } from './api'
import { t } from './i18n'
import { useHere } from './parts'
import { go } from './router'
import { Icon, type IconName } from './ui/Icon'
import { useModal } from './ui/useModal'

const ICON: Record<Hit['kind'], IconName> = { feature: 'layers', change: 'list-checks', doc: 'book-open' }

export function Palette({ onClose }: { onClose: () => void }) {
  const { project } = useHere()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [at, setAt] = useState(0)
  const ref = useModal()
  const list = useRef<HTMLUListElement>(null)
  const base = '/' + project.slug
  useEffect(() => {
    if (!query.trim()) return
    let last = true
    const timer = setTimeout(
      () =>
        ask<Hit[]>('GET', `/projects/${project.slug}/search?q=${encodeURIComponent(query)}`).then(
          (got) => last && (setHits(got), setAt(0)),
          () => {},
        ),
      120,
    )
    return () => {
      last = false
      clearTimeout(timer)
    }
  }, [query, project.slug])
  const pages = (
    [
      ['Home', ''],
      ['Changes', '/pipeline'],
      ['Ideas', '/inbox'],
      ['Findings', '/findings'],
      ['Feedback', '/feedback'],
      ['Agents', '/team'],
      ['Rules', '/rules'],
      ['Features', '/features'],
      ['Decisions', '/decisions'],
      ['Tests', '/tests'],
      ['Docs', '/docs'],
      ['Activity', '/activity'],
      ['Settings', '/settings'],
    ] as const
  ).filter(([name]) => t(name).toLowerCase().includes(query.toLowerCase()))
  const direct = new RegExp(`^${project.key}-\\d+$`, 'i').test(query.trim())
  const rows = [
    ...(direct
      ? [
          {
            icon: 'arrow-right' as IconName,
            title: query.trim().toUpperCase(),
            sub: '',
            to: `${base}/changes/${query.trim().toUpperCase()}`,
          },
        ]
      : []),
    ...pages.map(([name, to]) => ({ icon: 'arrow-right' as IconName, title: t(name), sub: '', to: base + to })),
    ...(query.trim() ? hits : []).map((h) => ({
      icon: ICON[h.kind],
      title: h.title,
      sub: h.part && h.part !== h.title ? h.part : h.piece,
      to:
        h.kind === 'feature'
          ? `${base}/features/${h.ref}${h.part ? '?r=' + encodeURIComponent(h.part) : ''}`
          : `${base}/${h.kind === 'doc' ? 'docs' : 'changes'}/${h.ref}`,
    })),
  ]
  const open = (to?: string) => {
    if (!to) return
    onClose()
    go(to)
  }
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])
  return (
    <dialog
      ref={ref}
      aria-label={t('Search')}
      className="ui-dialog mt-[12dvh] max-h-[70dvh]"
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex items-center gap-2 border-b border-soft px-3">
        <Icon name="search" className="text-muted" />
        <input
          data-focus
          role="combobox"
          aria-expanded="true"
          aria-controls="hits"
          aria-activedescendant={rows[at] ? 'hit-' + at : undefined}
          aria-label={t('Search')}
          value={query}
          onChange={(e) => (setQuery(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setAt(Math.min(at + 1, rows.length - 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setAt(Math.max(at - 1, 0))
            }
            if (e.key === 'Enter') open(rows[at]?.to)
          }}
          placeholder={t('Features, requirements, changes, pages, {ref}…', { ref: project.key + '-12' })}
          className="min-h-12 flex-1 bg-transparent text-prose text-default outline-none placeholder:text-faint"
        />
      </div>
      <ul id="hits" role="listbox" ref={list} className="min-h-0 overflow-y-auto p-1.5">
        {rows.map((r, i) => (
          <li
            key={r.to + i}
            id={'hit-' + i}
            role="option"
            aria-selected={i === at}
            onPointerMove={() => setAt(i)}
            onClick={() => open(r.to)}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-control px-2 ${i === at ? 'bg-selected' : ''}`}
          >
            <Icon name={r.icon} className="text-muted" />
            <span className="shrink-0 truncate text-body text-strong max-sm:max-w-full">{r.title}</span>
            <span className="min-w-0 truncate text-meta text-muted max-sm:hidden">{r.sub}</span>
          </li>
        ))}
        {!rows.length && <li className="px-2 py-6 text-center text-body text-muted">{t('Nothing found.')}</li>}
      </ul>
    </dialog>
  )
}
