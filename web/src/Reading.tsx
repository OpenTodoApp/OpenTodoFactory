// Long texts, made to be read: short paragraphs, sections that open and close with their names beside them, and a
// checklist by what is to do.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FullChange } from './api'
import { t } from './i18n'
import { Label, Ring } from './List'
import { inline, Markdown } from './md'
import { checklist, outline, type Part, type Task, type TaskGroup } from './outline'
import { Fold } from './parts'
import { Icon } from './ui/Icon'

/** A text that shows its beginning, and the rest when asked. */
export function Clamp({ children, tall = 320 }: { children: ReactNode; tall?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [all, setAll] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const look = new ResizeObserver(() => setLong(el.scrollHeight > tall * 1.3))
    look.observe(el.firstElementChild!)
    return () => look.disconnect()
  }, [tall])
  const cut = long && !all
  return (
    <div>
      <div
        ref={box}
        style={cut ? { maxHeight: tall, maskImage: 'linear-gradient(#000 70%, transparent)' } : undefined}
        className={cut ? 'overflow-hidden' : ''}
      >
        <div>{children}</div>
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={all}
          className="mt-2 inline-flex items-center gap-1.5 text-body font-medium text-accent hover:underline"
          onClick={() => setAll(!all)}
        >
          {all ? t('Show less') : t('Read on')}
          <Icon name="chevron-down" size="xs" className={all ? 'rotate-180' : ''} />
        </button>
      )}
    </div>
  )
}

const id = (n: number, m?: number) => `part-${n}${m === undefined ? '' : '-' + m}`

/** The first words of a section, for while it is closed. */
const first = (p: Part) =>
  (p.body.split('\n').find((l) => /^[\p{L}*`“"]/u.test(l.trim())) ?? '').replace(/^[-*]\s+/, '').slice(0, 220)

/** A long text with its sections beside it; each opens and closes. */
export function Reader({ children: md }: { children: string }) {
  const { lead, parts } = outline(md)
  const long = md.length > 7000
  const every = parts.flatMap((p, n) => p.parts.map((_, m) => id(n, m)))
  const [shut, setShut] = useState<Set<string>>(() => new Set(long ? every : []))
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState('')
  const names = parts.length + every.length
  useEffect(() => {
    const scroller = box.current?.closest('[data-scroll]')
    if (!scroller) return
    const look = () => {
      const top = scroller.getBoundingClientRect().top + 90
      const all = [...box.current!.querySelectorAll('[data-part]')]
      setAt(all.findLast((e) => e.getBoundingClientRect().top <= top)?.id ?? all[0]?.id ?? '')
    }
    look()
    scroller.addEventListener('scroll', look, { passive: true })
    return () => scroller.removeEventListener('scroll', look)
  }, [md])
  const flip = (x: string, open?: boolean) =>
    setShut((old) => {
      const now = new Set(old)
      if (open ?? now.has(x)) now.delete(x)
      else now.add(x)
      return now
    })
  const to = (x: string) => {
    flip(x, true)
    if (/-\d+-/.test(x)) flip(x.replace(/-\d+$/, ''), true)
    requestAnimationFrame(() => document.getElementById(x)?.scrollIntoView({ block: 'start' }))
  }
  if (names < 3)
    return (
      <div className="panel max-w-4xl px-6 py-5">
        <Markdown airy>{md}</Markdown>
      </div>
    )
  const entry = (x: string, title: string, under = false) => (
    <li key={x}>
      <button
        type="button"
        onClick={() => to(x)}
        aria-current={at === x ? 'true' : undefined}
        className={`block w-full border-s-2 py-1 text-start text-meta wrap-anywhere ${under ? 'ps-6' : 'ps-3 font-medium'} ${at === x ? 'border-(--ot-accent) text-accent' : 'border-soft text-muted hover:text-default'}`}
      >
        {title}
      </button>
    </li>
  )
  return (
    <div className="grid grid-cols-1 items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div ref={box} className="grid min-w-0 grid-cols-1 gap-4">
        {lead && (
          <div className="panel px-6 py-5">
            <Markdown airy>{lead}</Markdown>
          </div>
        )}
        {parts.map((p, n) => (
          <section key={n} id={id(n)} data-part className="panel scroll-mt-4 overflow-hidden">
            <h2>
              <button
                type="button"
                aria-expanded={!shut.has(id(n))}
                onClick={() => flip(id(n))}
                className="flex min-h-12 w-full items-center gap-2.5 bg-raised px-5 py-2 text-start text-title text-strong hover:bg-hover"
              >
                <Turn open={!shut.has(id(n))} />
                <span className="min-w-0 flex-1 wrap-anywhere">{p.title}</span>
                {p.parts.length > 0 && <span className="text-meta font-normal text-muted">{p.parts.length}</span>}
              </button>
            </h2>
            {!shut.has(id(n)) && (
              <div className="border-t border-default">
                {p.body && (
                  <div className="px-6 py-5">
                    <Markdown airy>{p.body}</Markdown>
                  </div>
                )}
                {p.parts.map((x, m) => {
                  const open = !shut.has(id(n, m))
                  const [, sign, name] = /^([A-Z]{1,2}\d+)[.:]?\s+(.*)$/.exec(x.title) ?? [undefined, '', x.title]
                  return (
                    <article
                      key={m}
                      id={id(n, m)}
                      data-part
                      className="scroll-mt-4 border-t border-soft first:border-0"
                    >
                      <h3>
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => flip(id(n, m))}
                          className="flex w-full items-start gap-2.5 px-5 py-3 text-start hover:bg-hover"
                        >
                          <Turn open={open} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2 text-prose font-semibold text-strong wrap-anywhere">
                              {sign && <Label hue="violet">{sign}</Label>}
                              <span className="min-w-0">{name}</span>
                            </span>
                            {!open && first(x) && (
                              <span className="mt-0.5 line-clamp-1 text-body text-muted">{inline(first(x))}</span>
                            )}
                          </span>
                        </button>
                      </h3>
                      {open && x.body && (
                        <div className="px-6 pb-5 sm:ps-12">
                          <Markdown airy>{x.body}</Markdown>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        ))}
      </div>
      <nav aria-label={t('What is in it')} className="sticky top-6 max-lg:hidden">
        <div className="mb-2 flex items-center gap-2 text-meta">
          <span className="flex-1 font-semibold text-muted">{t('What is in it')}</span>
          {every.length > 0 && (
            <button
              type="button"
              className="text-accent hover:underline"
              onClick={() => setShut(shut.size ? new Set() : new Set(every))}
            >
              {shut.size ? t('Open all') : t('Close all')}
            </button>
          )}
        </div>
        <ul className="max-h-[calc(100dvh-9rem)] overflow-y-auto">
          {parts.flatMap((p, n) => [entry(id(n), p.title), ...p.parts.map((x, m) => entry(id(n, m), x.title, true))])}
        </ul>
      </nav>
    </div>
  )
}

const Turn = ({ open }: { open: boolean }) => (
  <Icon
    name="chevron-right"
    size="xs"
    className={`mt-1 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}
  />
)

/** A checklist by its sections: what is done is quiet, how a thing is checked stands under it. */
/** Elsewhere says where the checklist in the repository differs from the one here. */
function Elsewhere({ repo }: { repo: NonNullable<FullChange['repo']> }) {
  const list = (name: string, all: string[]) =>
    all.length > 0 && (
      <div>
        <p className="text-muted">{name}</p>
        <ul className="mt-1 list-disc ps-5 wrap-anywhere">
          {all.map((x) => (
            <li key={x}>{inline(x)}</li>
          ))}
        </ul>
      </div>
    )
  return (
    <div className="panel overflow-hidden">
      <Fold title={t('In the repository: {done} of {all} done', { done: repo.done, all: repo.tasks })}>
        <div className="grid max-w-3xl gap-3 text-body">
          {list(t('Done here, still open there'), repo.here)}
          {list(t('Done there, still open here'), repo.there)}
        </div>
      </Fold>
    </div>
  )
}

export function Tasks({
  md,
  yours,
  repo,
  onTick,
}: {
  md: string
  yours: string[]
  repo?: FullChange['repo']
  onTick?: (line: string) => void
}) {
  const groups = checklist(md)
  const all = groups.flatMap((g) => g.tasks)
  const done = all.filter((x) => x.done).length
  const [left, setLeft] = useState(false)
  return (
    <div className="grid max-w-5xl grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-body">
        <span className="font-medium text-strong">{t('{done} of {all} tasks done', { done, all: all.length })}</span>
        <span aria-hidden="true" className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-stat-track">
          <span
            className="block h-full rounded-full bg-accent"
            style={{ width: `${(100 * done) / (all.length || 1)}%` }}
          />
        </span>
        {done > 0 && done < all.length && (
          <label className="flex items-center gap-2 text-muted">
            <input
              type="checkbox"
              className="size-4 accent-(--ot-accent)"
              checked={left}
              onChange={() => setLeft(!left)}
            />
            {t('Only what is left')}
          </label>
        )}
      </div>
      {repo && <Elsewhere repo={repo} />}
      {groups.map(
        (g, n) =>
          !(left && g.tasks.every((x) => x.done)) && (
            <Group key={n + String(left)} g={g} yours={yours} left={left} onTick={onTick} />
          ),
      )}
    </div>
  )
}

function Group({
  g,
  yours,
  left,
  onTick,
}: {
  g: TaskGroup
  yours: string[]
  left: boolean
  onTick?: (line: string) => void
}) {
  const done = g.tasks.filter((x) => x.done).length
  const [open, setOpen] = useState(done < g.tasks.length)
  if (!g.tasks.length)
    return g.title ? null : (
      <div className="text-muted">
        <Markdown small airy>
          {g.intro}
        </Markdown>
      </div>
    )
  const [, number, name] = /^(\d+)[.)]\s+(.*)$/.exec(g.title) ?? [undefined, '', g.title]
  return (
    <section className="panel overflow-hidden">
      {g.title && (
        <h2>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-12 w-full items-center gap-3 bg-raised px-4 py-2 text-start hover:bg-hover"
          >
            <Turn open={open} />
            {number && <span className="font-mono text-meta text-muted">{number}</span>}
            <span className="min-w-0 flex-1 text-body font-semibold text-strong wrap-anywhere">{name}</span>
            {done === g.tasks.length ? (
              <span className="inline-flex items-center gap-1.5 text-meta font-medium text-success">
                <Icon name="circle-check" />
                {t('Done')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-meta text-muted tabular-nums">
                <Ring part={done / g.tasks.length} />
                {done}/{g.tasks.length}
              </span>
            )}
          </button>
        </h2>
      )}
      {(open || !g.title) && (
        <div className={g.title ? 'border-t border-default' : ''}>
          {g.intro.trim() && (
            <div className="px-4 pt-3 text-muted">
              <Markdown small airy>
                {g.intro}
              </Markdown>
            </div>
          )}
          <ul>
            {g.tasks
              .filter((x) => !left || !x.done)
              .map((x, n) => (
                <One key={n} x={x} yours={yours.includes(x.line)} onTick={onTick} />
              ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function One({ x, yours, onTick }: { x: Task; yours: boolean; onTick?: (line: string) => void }) {
  return (
    <li className="flex gap-3 border-t border-soft px-4 py-3 first:border-0">
      <input
        type="checkbox"
        aria-label={x.text}
        className="mt-0.5 size-4 shrink-0 accent-(--ot-accent)"
        checked={x.done}
        disabled={!onTick}
        onChange={() => onTick?.(x.line)}
      />
      {x.number && <span className="mt-px w-7 shrink-0 font-mono text-meta text-muted">{x.number}</span>}
      <div className="grid min-w-0 flex-1 gap-1.5 [&_code]:rounded-chip [&_code]:bg-sunken [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.86em]">
        <p className={`max-w-3xl text-body wrap-anywhere ${x.done ? 'text-muted' : 'font-medium text-strong'}`}>
          {inline(x.text)}
        </p>
        {x.more && <p className="max-w-3xl text-body text-muted wrap-anywhere">{inline(x.more)}</p>}
        {x.under.trim() && (
          <Markdown small airy>
            {dedent(x.under)}
          </Markdown>
        )}
        {x.check && (
          <p className="flex max-w-3xl gap-1.5 text-meta text-muted wrap-anywhere">
            <Icon name="shield-check" className="mt-px text-faint" label={t('How it is checked')} />
            <span className="min-w-0">{inline(x.check)}</span>
          </p>
        )}
      </div>
      {yours && (
        <span>
          <Label hue="orange">{t('For you')}</Label>
        </span>
      )}
    </li>
  )
}

const dedent = (s: string) => {
  const lines = s.split('\n').filter((l) => l.trim())
  const by = Math.min(...lines.map((l) => l.search(/\S/)))
  return lines.map((l) => l.slice(by)).join('\n')
}
