// What an idea or feedback belongs to: its feature, tags, linked entries and links to other pages. The same while one
// writes it and on its own page.
import { useState, type ReactNode } from 'react'
import { useData, type Feature, type Input } from './api'
import { EntryPicker, useEntries, type Entry } from './entries'
import { t } from './i18n'
import { Label } from './List'
import { say, useHere } from './parts'
import { Link } from './router'
import { Icon } from './ui/Icon'

export interface About {
  feature: string
  tags: string[]
  refs: string[]
  links: string[]
}
export interface Fact {
  name: string
  /** Adds to it. */
  action?: ReactNode
  value: ReactNode
}

/** A link as one reads it. */
const short = (link: string) => link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

const Plus = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button
    type="button"
    className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm -my-1"
    aria-label={name}
    data-tip={name}
    onClick={onClick}
  >
    <Icon name="plus" />
  </button>
)
const Less = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button
    type="button"
    className="ui-btn ui-btn--ghost -my-0.5 size-6 shrink-0 p-0"
    aria-label={name}
    data-tip={name}
    onClick={onClick}
  >
    <Icon name="x" size="xs" />
  </button>
)

/** A field that takes one thing with Enter, or when it is left. */
function One({
  label,
  hint,
  list,
  take,
  onClose,
}: {
  label: string
  hint: string
  list?: string[]
  take: (value: string) => boolean
  onClose: () => void
}) {
  const [value, setValue] = useState('')
  const add = () => {
    if (!value.trim()) return true
    if (!take(value.trim())) return false
    setValue('')
    return true
  }
  return (
    <>
      <input
        autoFocus
        className="ui-input"
        aria-label={label}
        placeholder={hint}
        list={list && 'otf-known'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => add() && onClose()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if (e.key === 'Enter' || (list && e.key === ',')) {
            e.preventDefault()
            add()
          }
        }}
      />
      {list && (
        <datalist id="otf-known">
          {list.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </>
  )
}

/** The facts, one after the other. Without `set` only those that are filled in. */
export function useFacts(
  of: About,
  set: ((more: Partial<About>) => void) | undefined,
  kind: string,
  self = '',
): { facts: Fact[]; dialog: ReactNode } {
  const { project } = useHere()
  const { data: features } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const { data: inputs } = useData<Input[]>(`/projects/${project.slug}/inputs`)
  const entries = useEntries()
  const [adding, setAdding] = useState<'tag' | 'link' | 'entry'>()
  const close = () => setAdding(undefined)
  const known = [...new Set(inputs?.flatMap((i) => i.tags))].sort()
  const from = self ? (inputs ?? []).filter((i) => i.refs.includes(self) && !of.refs.includes(i.ref)) : []
  const feature = features?.find((f) => f.slug === of.feature)
  const line = (ref: string, less?: () => void) => {
    const e: Entry | undefined = entries.find((x) => x.ref === ref)
    return (
      <p key={ref} className="flex w-full items-start gap-2">
        <Icon name={e?.icon ?? 'link'} className="mt-[3px] text-muted" />
        <Link href={e?.href ?? `/${project.slug}/${ref}`} className="min-w-0 flex-1 text-default hover:text-accent">
          {e?.title} <span className="text-muted">{ref}</span>
        </Link>
        {less && <Less name={t('Unlink {name}', { name: ref })} onClick={less} />}
      </p>
    )
  }
  const without = (all: string[], one: string) => all.filter((x) => x !== one)
  const facts: (Fact | false)[] = [
    (!!set || !!of.feature) && {
      name: t('Feature'),
      value: (
        <span className="flex w-full min-w-0 items-center gap-2">
          <Icon name="layers" className="text-muted" />
          {set ? (
            <select
              aria-label={t('Feature')}
              className="ui-input ui-input--quiet -ms-1.5 min-w-0 max-w-full flex-1 text-default!"
              value={of.feature}
              onChange={(e) => set({ feature: e.target.value })}
            >
              <option value="">{t('About the whole product')}</option>
              {features?.map((f) => (
                <option key={f.slug} value={f.slug}>
                  {f.title}
                </option>
              ))}
            </select>
          ) : (
            <Link href={`/${project.slug}/features/${of.feature}`} className="text-accent hover:underline">
              {feature?.title ?? of.feature}
            </Link>
          )}
          {set && self && of.feature && (
            <Link
              href={`/${project.slug}/features/${of.feature}`}
              className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
              aria-label={t('Open the feature')}
              data-tip={t('Open the feature')}
            >
              <Icon name="arrow-right" />
            </Link>
          )}
        </span>
      ),
    },
    (!!set || of.tags.length > 0) && {
      name: t('Tags'),
      action: set && <Plus name={t('Add a tag')} onClick={() => setAdding('tag')} />,
      value: (
        <>
          {of.tags.map((x) => (
            <span key={x} className="inline-flex max-w-full items-center">
              <Link
                href={`/${project.slug}/${kind === 'feedback' ? 'feedback' : 'inbox'}?tag=${encodeURIComponent(x)}`}
              >
                <Label>{x}</Label>
              </Link>
              {set && (
                <Less name={t('Remove {name}', { name: x })} onClick={() => set({ tags: without(of.tags, x) })} />
              )}
            </span>
          ))}
          {adding === 'tag' && (
            <One
              label={t('Add a tag')}
              hint={t('A word, then Enter')}
              list={known.filter((x) => !of.tags.includes(x))}
              onClose={close}
              take={(x) => {
                const tag = known.find((k) => k.toLowerCase() === x.toLowerCase()) ?? x
                if (!of.tags.some((k) => k.toLowerCase() === tag.toLowerCase())) set!({ tags: [...of.tags, tag] })
                return true
              }}
            />
          )}
        </>
      ),
    },
    (!!set || of.refs.length > 0) && {
      name: t('Linked entries'),
      action: set && <Plus name={t('Link an entry')} onClick={() => setAdding('entry')} />,
      value: of.refs.map((r) => line(r, set && (() => set({ refs: without(of.refs, r) })))),
    },
    from.length > 0 && { name: t('Linked from'), value: from.map((i) => line(i.ref)) },
    (!!set || of.links.length > 0) && {
      name: t('References'),
      action: set && <Plus name={t('Add a link')} onClick={() => setAdding('link')} />,
      value: (
        <>
          {of.links.map((x) => (
            <span key={x} className="flex w-full items-start gap-2">
              <Icon name="external-link" className="mt-[3px] text-muted" />
              <a
                href={x}
                target="_blank"
                rel="noreferrer noopener"
                className="line-clamp-2 min-w-0 flex-1 text-accent wrap-anywhere hover:underline"
              >
                {short(x)}
              </a>
              {set && (
                <Less
                  name={t('Remove {name}', { name: short(x) })}
                  onClick={() => set({ links: without(of.links, x) })}
                />
              )}
            </span>
          ))}
          {adding === 'link' && (
            <One
              label={t('Add a link')}
              hint="https://"
              onClose={close}
              take={(x) => {
                const link = /^https?:\/\//i.test(x) ? x : 'https://' + x
                if (!URL.canParse(link) || !/^https?:\/\/[^/]*[^/.]\.[^/.]|^https?:\/\/localhost/i.test(link)) {
                  say(t('This is no address of a page.'))
                  return false
                }
                if (!of.links.includes(link)) set!({ links: [...of.links, link] })
                return true
              }}
            />
          )}
        </>
      ),
    },
  ]
  return {
    facts: facts.filter((f) => !!f),
    dialog: adding === 'entry' && (
      <EntryPicker
        not={[self, ...of.refs]}
        onClose={close}
        onChoose={(e) => {
          close()
          set!({ refs: [...of.refs, e.ref] })
        }}
      />
    ),
  }
}
