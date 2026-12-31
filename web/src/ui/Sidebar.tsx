// OpenTodo's sidebar building blocks (its web/src/ui/patterns/Sidebar.tsx): one item for destinations, sources and
// labels, and a group with its heading. The tones say what matters: the current place in the theme's accent, then the
// places, then the person's own things with something unread, then the rest. Icons are quieter than names.
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { Link } from '../router'
import type { Hue } from './Chip'
import { Icon, type IconName } from './Icon'

const ACTIVE = 'bg-surface font-semibold text-strong shadow-lift ring-1 ring-(--ot-border-soft)'
const IDLE = 'hover:bg-selected/60'
const TONES = { place: 'font-medium text-default', own: 'text-own', quiet: 'text-quiet' }

export function SidebarItem({
  label,
  icon,
  leading,
  hue,
  count,
  loud = false,
  active = false,
  tone = 'place',
  iconOnly = false,
  className = '',
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> & {
  href: string
  label: ReactNode
  /** An icon from the set, or `leading` for a colour dot. */
  icon?: IconName
  leading?: ReactNode
  /** The colour of the place, which stays whether one is there or not. */
  hue?: Hue
  /** A live count, shown quietly on the right. */
  count?: number
  /** The count is something to do, not only a number. */
  loud?: boolean
  active?: boolean
  /** How far the name steps back: `own` for the person's own things, `quiet` for those with nothing unread. */
  tone?: 'place' | 'own' | 'quiet'
  /** In the strip of icons: the label is read out and shown as a tooltip. */
  iconOnly?: boolean
}) {
  return (
    <Link
      aria-current={active ? 'page' : undefined}
      data-tip={iconOnly && typeof label === 'string' ? label : undefined}
      data-tip-side={iconOnly ? 'right' : undefined}
      className={`flex min-h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-control py-1 max-lg:min-h-11 text-start text-body ${iconOnly ? 'justify-center px-0' : 'px-2'} ${active ? ACTIVE : `${IDLE} ${TONES[tone]}`} ${className}`}
      {...rest}
    >
      {icon ? (
        <span
          data-hue={hue}
          className={`flex w-5 shrink-0 justify-center ${hue ? 'text-hue-solid' : active ? 'text-accent' : 'text-quiet'}`}
          aria-hidden="true"
        >
          <Icon name={icon} />
        </span>
      ) : leading ? (
        <span className="flex w-5 shrink-0 items-center justify-center">{leading}</span>
      ) : null}
      <span className={iconOnly ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{label}</span>
      {count && !iconOnly ? (
        <span
          className={`text-meta tabular-nums ${loud ? 'rounded-full bg-accent px-2 font-semibold text-on-accent' : 'text-quiet'}`}
        >
          {count}
        </span>
      ) : null}
    </Link>
  )
}
