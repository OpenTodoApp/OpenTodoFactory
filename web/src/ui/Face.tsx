import { hueOf } from './Chip'
import { Icon } from './Icon'

/** The first letters of the first two words of a name, as OpenTodo's avatars. */
export function initials(name: string): string {
  const [a, b] = name.split(/[\s@._-]+/).filter(Boolean)
  return `${[...(a ?? '·')][0]}${b ? [...b][0] : ''}`.toUpperCase()
}

/** Who did something: a person by their initials, an agent or the server by an icon. Decorative, beside the name. */
export function Face({ name, kind = 'human' }: { name: string; kind?: string }) {
  return (
    <span
      aria-hidden="true"
      data-hue={kind === 'human' ? hueOf(name) : kind === 'agent' ? 'violet' : 'slate'}
      className="grid size-5 shrink-0 place-items-center rounded-full bg-hue-soft text-[0.5625rem] font-semibold text-hue"
    >
      {kind === 'human' ? initials(name) : <Icon name={kind === 'agent' ? 'bot' : 'settings'} size="xs" />}
    </span>
  )
}
