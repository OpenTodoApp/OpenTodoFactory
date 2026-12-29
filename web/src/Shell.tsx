// The frame of every page: which project, a search, a new idea, and the parts of the project as tabs.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AddInput } from './AddInput'
import { ask, forget, useData, type Change, type Counts } from './api'
import { useTurns } from './Decide'
import { t } from './i18n'
import { Palette } from './Palette'
import { Menu, Num, run, TAB, useHere } from './parts'
import { go, Link, usePlace } from './router'
import { AppMark } from './ui/AppMark'
import { Button } from './ui/Button'
import { Face } from './ui/Face'
import { Icon, type IconName } from './ui/Icon'
import { Kbd } from './ui/Kbd'

const UNDER: Record<string, string> = {
  changes: 'pipeline',
  findings: 'inbox',
  tests: 'features',
  decisions: 'features',
}

export function Shell({ children }: { children: ReactNode }) {
  const { status, project, edit } = useHere()
  const { parts } = usePlace()
  const { data } = useData<{ counts: Counts }>(`/projects/${project.slug}`)
  const [searching, setSearching] = useState(false)
  const [adding, setAdding] = useState(false)
  const tabs = useRef<HTMLElement>(null)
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
  const at = UNDER[page] ?? page
  const c = data?.counts
  const { data: changes } = useData<Change[]>(`/projects/${project.slug}/changes`)
  useEffect(() => {
    tabs.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [at, c, changes])
  const turns = useTurns()?.length
  const tab = (id: string, icon: IconName, label: string, count?: number) => (
    <Link
      href={`/${project.slug}${id && '/' + id}`}
      aria-current={at === id ? 'page' : undefined}
      className={`${TAB} ${at === id ? 'border-(--ot-accent-text) font-semibold text-strong' : 'border-transparent text-default'}`}
    >
      <Icon name={icon} className="text-muted" />
      {label}
      <Num n={count} />
    </Link>
  )
  return (
    <div data-scroll className="relative h-dvh overflow-x-hidden overflow-y-auto bg-canvas">
      <a
        href="#page"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-tooltip focus:rounded-control focus:bg-pop focus:px-3 focus:py-2"
      >
        {t('Skip to the page')}
      </a>
      <header className="border-b border-default bg-raised">
        <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
          <Link href={`/${project.slug}`} aria-label={t('Home')} className="shrink-0 rounded-control">
            <AppMark className="size-7 text-strong" />
          </Link>
          <Menu
            label={t('Projects')}
            className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-control px-2 text-body hover:bg-hover"
            items={[
              ...status.projects!.map((p) => ({
                name: p.name,
                on: p.slug === project.slug,
                do: () => go('/' + p.slug),
              })),
              status.me!.role === 'owner' && { name: t('New project'), icon: 'plus' as const, do: () => go('/new') },
            ]}
          >
            <span className="truncate font-semibold text-strong">{project.name}</span>
            <Icon name="chevron-down" size="xs" className="text-muted" />
          </Menu>
          <button
            type="button"
            aria-label={t('Search')}
            onClick={() => setSearching(true)}
            className="ms-auto flex h-8 items-center gap-2 rounded-control border border-default bg-surface px-2.5 text-body text-muted hover:text-default md:w-72"
          >
            <Icon name="search" />
            <span className="flex-1 text-start max-md:hidden">{t('Search')}</span>
            <span className="max-md:hidden">
              <Kbd>/</Kbd>
            </span>
          </button>
          {edit && (
            <Button onClick={() => setAdding(true)}>
              <Icon name="plus" />
              <span className="max-sm:sr-only">{t('New idea')}</span>
            </Button>
          )}
          <Menu
            label={status.me!.name}
            className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-hover"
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
          </Menu>
        </div>
        <nav
          ref={tabs}
          aria-label={t('Project')}
          className="-mb-px flex gap-1 overflow-x-auto px-2 [scrollbar-width:none] sm:px-4"
        >
          {tab('', 'house', t('Home'), turns)}
          {tab('pipeline', 'git-pull-request', t('Changes'), changes?.filter((x) => !x.left).length)}
          {tab('inbox', 'lightbulb', t('Ideas'), c && c.inputs - c.feedback)}
          {tab('feedback', 'message-square', t('Feedback'), c?.feedback)}
          {tab('team', 'bot', t('Agents'), c?.working)}
          {tab('features', 'layers', t('Features'), c?.features)}
          {tab('docs', 'book-open', t('Docs'))}
          {tab('settings', 'settings', t('Settings'))}
        </nav>
      </header>
      <main id="page">{children}</main>
      {searching && <Palette onClose={() => setSearching(false)} />}
      {adding && <AddInput open onClose={() => setAdding(false)} />}
    </div>
  )
}
