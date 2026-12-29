// Pages come from the server when one first opens them. When Factory was updated meanwhile, the old ones are gone: the app
// then takes its new version, which opens the same address. A page that cannot be shown never takes the menu with it.
import { Component, lazy, type ComponentType, type ReactNode } from 'react'
import { t } from './i18n'
import { Empty, Waiting } from './parts'
import { Button } from './ui/Button'

const MARK = 'otf.reloaded'

/** What touches the window, for a test to stand in for. */
export const browser = { reload: () => location.reload() }

/** Fetches a page; when it is gone and the server answers, loads the app again, once. */
export async function late<T>(fetchPage: () => Promise<T>): Promise<T> {
  try {
    const page = await fetchPage()
    sessionStorage.removeItem(MARK)
    return page
  } catch (e) {
    if (sessionStorage.getItem(MARK)) throw e
    // Without a connection, or while the server starts, loading again would lose the app.
    const there = await fetch('/', { cache: 'no-store' }).then(
      (r) => r.ok,
      () => false,
    )
    if (!there) throw e
    sessionStorage.setItem(MARK, '1')
    browser.reload()
    return new Promise(() => {})
  }
}

// oxlint-disable-next-line typescript/no-explicit-any
export const page = <T extends ComponentType<any>>(fetchPage: () => Promise<{ default: T }>) =>
  lazy(() => late(fetchPage))

/** The outline of a page while it is on its way. */
export const Outline = () => (
  <div className="mx-auto w-full max-w-[80rem] px-4 pt-6 pb-16 sm:px-6">
    <div className="mb-5 h-8 w-40 animate-pulse rounded-chip bg-sunken motion-reduce:animate-none" />
    <Waiting />
  </div>
)

/** Stands around a page: when it cannot be shown, it says so in its place. A new key starts anew. */
export class Fence extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <Empty icon="triangle-alert" title={t('This page could not be loaded')}>
        <Button
          variant="primary"
          onClick={() => {
            sessionStorage.removeItem(MARK)
            browser.reload()
          }}
        >
          {t('Try again')}
        </Button>
      </Empty>
    )
  }
}
