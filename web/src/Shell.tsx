import { useEffect, useState, type ReactNode } from 'react'
import { ask, forget, useData, type Counts } from './api'
import { useTurns } from './Decide'
import { t } from './i18n'
import { Palette } from './Palette'
import { Menu, run, useHere } from './parts'
import { go, usePlace } from './router'
import { AppMark } from './ui/AppMark'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'
import { Kbd } from './ui/Kbd'
import { SidebarItem } from './ui/Sidebar'

const mac = /Mac|iP/.test(navigator.platform)

export function Shell({ children }: { children: ReactNode }) {
  const { status, project } = useHere()
  const { parts } = usePlace()
  const { data } = useData<{ counts: Counts }>(`/projects/${project.slug}`)
  const [searching, setSearching] = useState(false)
  const [open, setOpen] = useState(false) // the sidebar on a narrow window
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const page = parts[1] ?? ''
  const at =
    {
      changes: 'team',
      pipeline: 'team',
      findings: 'inbox',
      docs: 'features',
      tests: 'features',
      decisions: 'features',
    }[page] ?? page
  useEffect(() => setOpen(false), [parts[1], parts[2]]) // eslint-disable-line
  const c = data?.counts
  const turns = useTurns()?.length
  const item = (id: string, icon: IconName, label: string, count?: number, loud?: boolean) => (
    <SidebarItem
      href={`/${project.slug}${id && '/' + id}`}
      icon={icon}
      label={label}
      count={count}
      loud={loud}
      active={at === id}
    />
  )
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
        className={`${open ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-panel w-64 flex-col bg-sidebar px-3 pt-4 pb-3 shadow-3 lg:static lg:flex lg:w-60 lg:shadow-none`}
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
        <button
          type="button"
          onClick={() => setSearching(true)}
          className="my-3 flex min-h-9 items-center gap-2.5 rounded-control border border-default bg-(--ot-sheet) px-2.5 text-body text-muted hover:text-default"
        >
          <Icon name="search" />
          <span className="flex-1 text-start">{t('Search')}</span>
          <Kbd>{mac ? '⌘K' : 'Ctrl K'}</Kbd>
        </button>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <nav aria-label={t('Factory')} className="space-y-0.5">
            {item('', 'sun', t('Today'), turns, true)}
            {item('inbox', 'lightbulb', t('Ideas'), c && c.inputs - c.feedback)}
            {item('team', 'bot', t('Team'), c?.working)}
            {item('feedback', 'message-square', t('Feedback'), c?.feedback)}
            {item('features', 'layers', t('Product'))}
          </nav>
        </div>
        <nav aria-label={t('Project')} className="space-y-0.5 pt-2">
          {item('settings', 'settings', t('Settings'))}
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
        className="flex min-w-0 flex-1 flex-col bg-(--ot-sheet) lg:my-2.5 lg:me-2.5 lg:overflow-hidden lg:rounded-surface lg:border lg:border-default lg:[--ot-canvas:var(--ot-sheet)]"
      >
        <div className="flex min-h-12 items-center gap-2 border-b border-soft px-2 lg:hidden">
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--md"
            aria-label={t('Menu')}
            onClick={() => setOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <span className="flex-1 truncate text-title text-strong">{project.name}</span>
          <button
            type="button"
            className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--md"
            aria-label={t('Search')}
            onClick={() => setSearching(true)}
          >
            <Icon name="search" />
          </button>
        </div>
        {children}
      </main>
      {searching && <Palette onClose={() => setSearching(false)} />}
    </div>
  )
}
