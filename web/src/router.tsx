import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

const ears = new Set<() => void>()
const tell = () => ears.forEach((ear) => ear())
window.addEventListener('popstate', tell)

export function go(to: string, replace = false) {
  if (to === location.pathname + location.search) return
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  if (!replace) document.querySelector('[data-scroll]')?.scrollTo(0, 0)
  tell()
}

/** The address now: its parts, and what is after the "?". */
export function usePlace(): { parts: string[]; query: URLSearchParams } {
  const at = useSyncExternalStore(
    (ear) => {
      ears.add(ear)
      return () => ears.delete(ear)
    },
    () => location.pathname + location.search,
  )
  const [path, search] = at.split('?')
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(search ?? '') }
}

/** A link inside the app: the browser follows it itself in a new tab. With "stay" the page keeps its place. */
export function Link({
  href,
  onClick,
  stay,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; stay?: boolean }) {
  return (
    <a
      href={href}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e)
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        go(href, stay)
      }}
      {...rest}
    />
  )
}
