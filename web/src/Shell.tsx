// The frame of every page: which project, a search, a new idea, and its parts, in a sidebar as in OpenTodo.
import { useEffect, useState, type ReactNode } from 'react'
import { ask, forget, useData, type Change, type Input, type Counts, type Rules } from './api'
import { Frame } from './Bar'
import { useTurns } from './Decide'
import { t } from './i18n'
import { Palette } from './Palette'
import { Menu, run, useHere } from './parts'
import { go, usePlace } from './router'
import { AppMark } from './ui/AppMark'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'
import { Kbd } from './ui/Kbd'
import { SidebarItem } from './ui/Sidebar'

const UNDER: Record<string, string> = {
  edit: 'pipeline',
  changes: 'pipeline',
  findings: 'inbox',
  tests: 'features',
  decisions: 'features',
}

export function Shell({ children }: { children: ReactNode }) {
  const { status, project, edit } = useHere()
  const { parts, query } = usePlace()
  const { data } = useData<{ counts: Counts }>(`/projects/${project.slug}`)
  const [searching, setSearching] = useState(false)
  const [open, setOpen] = useState(false) // the sidebar on a narrow window
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as Element).closest?.('input, textarea, select, dialog, [contenteditable]')
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && plain && !typing)) {
        e.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const page = parts[1] ?? ''
  const one = page === 'inbox' && parts[2]
  const { data: said } = useData<Input[]>(one ? `/projects/${project.slug}/inputs` : null)
  const at =
    page === 'new'
      ? query.get('kind') === 'feedback'
        ? 'feedback'
        : 'inbox'
      : said?.some((i) => i.ref === one && i.kind === 'feedback')
        ? 'feedback'
        : (UNDER[page] ?? page)
  const c = data?.counts
  const add = `/${project.slug}/new`
  const { data: rules } = useData<Rules>(`/projects/${project.slug}/rules`)
  const { data: changes } = useData<Change[]>(`/projects/${project.slug}/changes`)
  useEffect(() => setOpen(false), [parts[1], parts[2]]) // eslint-disable-line
  const turns = useTurns()?.length
  const item = (id: string, icon: IconName, hue: Hue, label: string, count?: number, loud?: boolean) => (
    <SidebarItem
      hue={hue}
      href={`/${project.slug}${id && '/' + id}`}
      icon={icon}
      label={label}
      count={count}
      loud={loud}
      active={at === id}
    />
  )
  const iconButton = 'ui-btn ui-btn--ghost ui-btn--icon ui-btn--md'
  return (
    <div className="flex h-dvh min-h-0 bg-sidebar">
      <a
        href="#page"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-tooltip focus:rounded-control focus:bg-pop focus:px-3 focus:py-2"
      >
        {t('Skip to the page')}
      </a>
      {open && <div className="fixed inset-0 z-panel bg-scrim lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={`${open ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-panel w-64 flex-col bg-sidebar px-3 pt-4 pb-3 shadow-3 lg:static lg:flex lg:w-60 lg:shrink-0 lg:shadow-none`}
      >
        <Menu
          label={t('Projects')}
          className="flex min-h-10 w-full items-center gap-2 rounded-control px-2 text-start hover:bg-hover"
          items={[
            ...status.projects!.map((p) => ({ name: p.name, on: p.slug === project.slug, do: () => go('/' + p.slug) })),
            status.me!.role === 'owner' && { name: t('New project'), icon: 'plus' as const, do: () => go('/new') },
          ]}
        >
          <AppMark className="size-6 text-strong" />
          <span className="min-w-0 flex-1 truncate text-title text-strong">{project.name}</span>
          <Icon name="chevron-down" className="text-muted" />
        </Menu>
        <div className="my-3 flex gap-1.5">
          <button
            type="button"
            onClick={() => setSearching(true)}
            className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-control border border-default bg-(--ot-sheet) px-2.5 text-body text-muted hover:text-default"
          >
            <Icon name="search" />
            <span className="flex-1 text-start">{t('Search')}</span>
            <Kbd>/</Kbd>
          </button>
          {edit && (
            <Button
              variant="primary"
              className="size-9 p-0"
              aria-label={t('New idea')}
              onClick={() => (setOpen(false), go(add))}
            >
              <Icon name="plus" />
            </Button>
          )}
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <nav aria-label={t('Project')} className="space-y-0.5">
            {item('', 'house', 'green', t('Home'), turns, true)}
            {item('pipeline', 'git-pull-request', 'blue', t('Changes'), changes?.length)}
            {item('team', 'bot', 'violet', t('Agents'), c?.working)}
            {item('rules', 'zap', 'orange', t('Rules'), rules?.proposals.length)}
          </nav>
          <nav aria-label={t('What comes in')} className="mt-4 space-y-0.5">
            {item('inbox', 'lightbulb', 'yellow', t('Ideas'), c && c.inputs - c.feedback)}
            {item('feedback', 'message-square', 'pink', t('Feedback'), c?.feedback)}
          </nav>
          <nav aria-label={t('The product')} className="mt-4 space-y-0.5">
            {item('features', 'layers', 'teal', t('Features'))}
            {item('docs', 'book-open', 'indigo', t('Docs'))}
          </nav>
        </div>
        <nav aria-label={t('Settings')} className="space-y-0.5 pt-2">
          {item('settings', 'settings', 'slate', t('Settings'))}
          <Menu
            label={status.me!.name}
            className="flex min-h-9 w-full items-center gap-2 rounded-control px-2 text-start text-body hover:bg-hover"
            items={[
              { name: t('Activity'), icon: 'history', do: () => go(`/${project.slug}/activity`) },
              { name: t('Your account'), icon: 'settings', do: () => go(`/${project.slug}/settings/account`) },
              {
                name: t('Sign out'),
                icon: 'log-out',
                do: () =>
                  void run(async () => {
                    await ask('POST', '/signout')
                    forget()
                    go('/', true)
                  }),
              },
            ]}
          >
            <Face name={status.me!.name} />
            <span className="truncate">{status.me!.name}</span>
          </Menu>
        </nav>
      </aside>
      <main
        id="page"
        className="relative flex min-w-0 flex-1 flex-col bg-(--ot-sheet) lg:my-2.5 lg:me-2.5 lg:bg-transparent"
      >
        <div className="flex min-h-12 items-center gap-1 border-b border-soft px-2 lg:hidden">
          <button type="button" className={iconButton} aria-label={t('Menu')} onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          <span className="flex-1 truncate text-title text-strong">{project.name}</span>
          <button type="button" className={iconButton} aria-label={t('Search')} onClick={() => setSearching(true)}>
            <Icon name="search" />
          </button>
          {edit && (
            <button type="button" className={iconButton} aria-label={t('New idea')} onClick={() => go(add)}>
              <Icon name="plus" />
            </button>
          )}
        </div>
        <Frame>{children}</Frame>
      </main>
      {searching && <Palette onClose={() => setSearching(false)} />}
    </div>
  )
}
