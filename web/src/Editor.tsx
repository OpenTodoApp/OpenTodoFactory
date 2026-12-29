// A text to write as it will look, or as Markdown; the Markdown is what is kept. Each paragraph, heading or item is a
// field of its own, so that writing in one never touches the letters of another (see rich.ts).
import { useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { t } from './i18n'
import { Dialog } from './parts'
import { become, block, html, join, nextMark, read, split, type Block } from './rich'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Icon, type IconName } from './ui/Icon'

export type Mode = 'visual' | 'markdown'

/** How one likes to write, remembered on this device. */
export function useMode(): [Mode, (m: Mode) => void] {
  const [mode, set] = useState<Mode>(() => (localStorage.getItem('otf.editor') === 'markdown' ? 'markdown' : 'visual'))
  return [mode, (m) => (localStorage.setItem('otf.editor', m), set(m))]
}

export function ModeSwitch({ mode, set }: { mode: Mode; set: (m: Mode) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label={t('Write as')}
      className="flex rounded-control border border-default bg-sunken p-0.5"
    >
      {(['visual', 'markdown'] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          onClick={() => set(m)}
          className={`min-h-7 rounded-chip px-3 text-meta font-medium ${mode === m ? 'bg-surface text-strong shadow-1' : 'text-muted hover:text-default'}`}
        >
          {m === 'visual' ? t('Visual') : 'Markdown'}
        </button>
      ))}
    </div>
  )
}

export function Editor({
  label,
  value,
  onChange,
  mode,
  hint,
}: {
  label: string
  value: string
  onChange: (md: string) => void
  mode: Mode
  hint?: string
}) {
  if (mode === 'markdown')
    return (
      <div className="grid gap-1.5">
        <textarea
          aria-label={label}
          spellCheck
          className="ui-input field-sizing-content min-h-40 px-4 py-3 font-mono text-meta leading-relaxed"
          value={value}
          placeholder={hint}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    )
  return <Visual label={label} value={value} onChange={onChange} hint={hint} />
}

interface Caret {
  id: number
  /** Where in the words, or their end. */
  at: number | 'end'
}

const caretIn = (el: HTMLElement): number => {
  const s = getSelection()
  if (!s?.rangeCount || !el.contains(s.focusNode)) return 0
  const r = s.getRangeAt(0).cloneRange()
  r.setStart(el, 0)
  return r.toString().length
}

function putCaret(el: HTMLElement, at: number | 'end') {
  el.focus()
  if (el instanceof HTMLTextAreaElement) return
  const s = getSelection()!
  const r = document.createRange()
  r.selectNodeContents(el)
  if (at === 'end') r.collapse(false)
  else {
    r.collapse(true)
    let left = at
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const size = n.textContent!.length
      if (left <= size) {
        r.setStart(n, left)
        r.collapse(true)
        break
      }
      left -= size
    }
  }
  s.removeAllRanges()
  s.addRange(r)
}

const KINDS: { name: string; icon?: IconName; sign?: string; kind: Block['kind']; mark: string }[] = [
  { name: 'Text', sign: 'T', kind: 'p', mark: '' },
  { name: 'Heading', sign: 'H1', kind: 'h', mark: '## ' },
  { name: 'Smaller heading', sign: 'H2', kind: 'h', mark: '### ' },
  { name: 'Bullets', icon: 'list', kind: 'li', mark: '- ' },
  { name: 'Numbers', sign: '1.', kind: 'li', mark: '1. ' },
  { name: 'Tasks', icon: 'list-checks', kind: 'li', mark: '- [ ] ' },
  { name: 'Quote', sign: '”', kind: 'quote', mark: '> ' },
  { name: 'Code block', icon: 'terminal', kind: 'code', mark: '' },
]

function Visual({
  label,
  value,
  onChange,
  hint,
}: {
  label: string
  value: string
  onChange: (md: string) => void
  hint?: string
}) {
  const [all, setAll] = useState<Block[]>(() => start(value))
  const [caret, setCaret] = useState<Caret>()
  const [active, setActive] = useState<number>()
  const [linking, setLinking] = useState<{ range: Range; id: number }>()
  const fields = useRef(new Map<number, HTMLElement>())
  const past = useRef<Block[][]>([])
  const ahead = useRef<Block[][]>([])
  const typed = useRef(0)
  const [said, setSaid] = useState(value)
  // Another text came from outside, such as from the other way to write.
  if (value !== said) {
    setSaid(value)
    setAll(start(value))
  }
  useLayoutEffect(() => {
    const el = caret && fields.current.get(caret.id)
    if (el) putCaret(el, caret.at)
  }, [caret])

  /** Takes the blocks as they are now; typing in one block is one step back. */
  const put = (now: Block[], to?: Caret, typing = false) => {
    if (!typing || Date.now() - typed.current > 1200) past.current.push(all)
    if (past.current.length > 200) past.current.shift()
    typed.current = typing ? Date.now() : 0
    ahead.current = []
    show(now, to)
  }
  const show = (now: Block[], to?: Caret) => {
    setAll(now)
    const md = join(now)
    setSaid(md)
    onChange(md)
    if (to) setCaret({ ...to })
  }
  const step = (from: Block[][], into: Block[][]) => {
    const was = from.pop()
    if (!was) return
    into.push(all)
    typed.current = 0
    // Fields draw their words once: a new id draws them again.
    const now = was.map((b) => {
      const same = all.find((x) => x.id === b.id)
      return same && same.text !== b.text ? { ...b, id: block('p', '', '', '').id } : b
    })
    const changed = now.find((b) => !all.includes(b)) ?? now[0]
    show(now, changed && { id: changed.id, at: 'end' })
  }
  const edit = (id: number, text: string) =>
    put(
      all.map((b) => (b.id === id ? { ...b, text } : b)),
      undefined,
      true,
    )
  const swap = (n: number, ...now: Block[]) => {
    const before = all.slice(0, n)
    const last = before.at(-1)
    // What is no item any more stands apart from the list above it.
    if (last && last.gap === '\n' && all[n].kind === 'li' && now[0]?.kind !== 'li')
      before[n - 1] = { ...last, gap: '\n\n' }
    return [...before, ...now, ...all.slice(n + 1)]
  }
  const turn = (kind: Block['kind'], mark: string) => {
    const n = all.findIndex((b) => b.id === active)
    if (n < 0) return
    const b = become(all[n], kind, mark)
    put(swap(n, b), { id: b.id, at: 'end' })
  }

  const key = (e: KeyboardEvent<HTMLElement>, n: number) => {
    const b = all[n]
    const el = e.currentTarget
    const mod = e.metaKey || e.ctrlKey
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) step(ahead.current, past.current)
      else step(past.current, ahead.current)
      return
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      step(ahead.current, past.current)
      return
    }
    if (b.kind === 'code' || b.kind === 'raw') return
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      link()
      return
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault()
      code()
      return
    }
    const at = caretIn(el)
    const none = getSelection()?.isCollapsed ?? true
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (b.kind === 'li' && !b.text.trim()) {
        const p = become(b, 'p', '')
        put(swap(n, p), { id: p.id, at: 0 })
        return
      }
      const [before, after] = halve(el)
      const item = b.kind === 'li'
      const gap = item ? '\n' : '\n\n'
      const first = { ...b, id: block('p', '', '', '').id, text: before, gap }
      const next = block(
        item ? 'li' : 'p',
        item ? nextMark(b.mark) : '',
        after,
        b.gap || (n < all.length - 1 ? gap : ''),
      )
      put(swap(n, first, next), { id: next.id, at: 0 })
    } else if (e.key === 'Backspace' && at === 0 && none) {
      if (b.kind !== 'p') {
        e.preventDefault()
        const p = become({ ...b, text: read(el) }, 'p', '')
        put(swap(n, p), { id: p.id, at: 0 })
      } else if (n > 0) {
        e.preventDefault()
        const last = all[n - 1]
        if (last.kind === 'hr' || last.kind === 'code' || last.kind === 'raw') {
          if (last.kind === 'hr') put([...all.slice(0, n - 1), b, ...all.slice(n + 1)], { id: b.id, at: 0 })
          return
        }
        const size = fields.current.get(last.id)?.textContent?.length ?? 0
        const one = { ...last, id: block('p', '', '', '').id, text: last.text + read(el), gap: b.gap }
        put([...all.slice(0, n - 1), one, ...all.slice(n + 1)], { id: one.id, at: size })
      }
    } else if (e.key === 'Tab' && b.kind === 'li') {
      e.preventDefault()
      const mark = e.shiftKey ? b.mark.replace(/^ {1,2}/, '') : '  ' + b.mark
      put(swap(n, { ...b, mark }))
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && none && !e.shiftKey) {
      const up = e.key === 'ArrowUp'
      const box = el.getBoundingClientRect()
      const line = getSelection()!.getRangeAt(0).getClientRects()[0]
      if (line && (up ? line.top - box.top > line.height : box.bottom - line.bottom > line.height)) return
      const to = all[n + (up ? -1 : 1)]
      const field = to && fields.current.get(to.id)
      if (!field) return
      e.preventDefault()
      putCaret(field, up ? 'end' : 0)
    }
  }

  /** What is typed at the beginning as in Markdown makes the block that. */
  const input = (el: HTMLElement, n: number) => {
    const b = all[n]
    const text = read(el)
    const m = b.kind === 'p' && /^(#{1,4} |[-*] (?:\[ ?\] )?|\d+[.)] |> |\[ ?\] )/.exec(text)
    if (m && b.text.length < text.length && !b.text.startsWith(m[1])) {
      const kind = m[1][0] === '#' ? 'h' : m[1][0] === '>' ? 'quote' : 'li'
      const mark = m[1][0] === '[' ? '- [ ] ' : m[1].replace('[]', '[ ]')
      const now = { ...become(b, kind, mark), text: text.slice(m[1].length) }
      put(swap(n, now), { id: now.id, at: 0 })
    } else edit(b.id, text)
  }

  const paste = (e: ClipboardEvent, n: number) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    if (!text) return
    e.preventDefault()
    if (!/\n/.test(text.trim())) {
      document.execCommand('insertText', false, text.trim() === text ? text : text.replace(/\n/g, ''))
      return
    }
    const b = all[n]
    const [before, after] = halve(e.currentTarget as HTMLElement)
    const came = split(text.trim() + '\n\n')
    const last = came.at(-1)!
    const now = [
      ...(before ? [{ ...b, id: block('p', '', '', '').id, text: before, gap: '\n\n' }] : []),
      ...came,
      ...(after ? [block('p', '', after, b.gap)] : []),
    ]
    if (!after) last.gap = b.gap || last.gap
    put(swap(n, ...now), { id: last.id, at: 'end' })
  }

  const here = () => {
    const el = active === undefined ? undefined : fields.current.get(active)
    const s = getSelection()
    return el && s?.rangeCount && el.contains(s.anchorNode) && el.isContentEditable
      ? { el, range: s.getRangeAt(0), id: active! }
      : undefined
  }
  const wrap = (command: 'bold' | 'italic') => {
    if (!here()) return
    document.execCommand('styleWithCSS', false, 'false')
    document.execCommand(command)
  }
  const code = () => {
    const at = here()
    if (!at || at.range.collapsed) return
    const inside = at.range.commonAncestorContainer.parentElement?.closest('code')
    if (inside && at.el.contains(inside)) inside.replaceWith(inside.textContent ?? '')
    else {
      const c = document.createElement('code')
      c.textContent = at.range.toString()
      at.range.deleteContents()
      at.range.insertNode(c)
    }
    edit(at.id, read(at.el))
  }
  const link = () => {
    const at = here()
    if (at && !at.range.collapsed) setLinking({ range: at.range.cloneRange(), id: at.id })
  }
  const setLink = (to: string) => {
    const el = linking && fields.current.get(linking.id)
    if (el && to.trim()) {
      const a = document.createElement('a')
      a.dataset.to = to.trim()
      a.append(linking.range.extractContents())
      linking.range.insertNode(a)
      edit(linking.id, read(el))
    }
    setLinking(undefined)
  }

  const now = all.find((b) => b.id === active)
  const tool = 'grid h-8 min-w-8 place-items-center rounded-chip px-1.5 text-meta font-semibold hover:bg-hover'
  const hold = (e: React.MouseEvent) => e.preventDefault() // the words chosen stay chosen
  return (
    <div className="panel focus-within:border-(--ot-accent)">
      <div
        role="toolbar"
        aria-label={t('How it looks')}
        className="sticky top-14 z-raised flex flex-wrap items-center gap-0.5 rounded-t-card border-b border-soft bg-raised px-2 py-1"
      >
        {KINDS.map((k) => {
          const on =
            now?.kind === k.kind &&
            (k.kind === 'h' ? now.mark.trim().length === k.mark.trim().length : true) &&
            (k.kind !== 'li' || sort(now.mark) === sort(k.mark))
          return (
            <button
              key={k.name}
              type="button"
              aria-label={t(k.name)}
              data-tip={t(k.name)}
              aria-pressed={on}
              onMouseDown={hold}
              onClick={() => turn(k.kind, k.mark)}
              className={`${tool} ${on ? 'bg-selected text-strong' : 'text-muted'}`}
            >
              {k.icon ? <Icon name={k.icon} /> : k.sign}
            </button>
          )
        })}
        <span className="mx-1.5 h-5 border-s border-default" />
        <button
          type="button"
          aria-label={t('Bold')}
          data-tip={t('Bold')}
          onMouseDown={hold}
          onClick={() => wrap('bold')}
          className={`${tool} text-default`}
        >
          <b>B</b>
        </button>
        <button
          type="button"
          aria-label={t('Italic')}
          data-tip={t('Italic')}
          onMouseDown={hold}
          onClick={() => wrap('italic')}
          className={`${tool} text-default`}
        >
          <i className="font-serif">I</i>
        </button>
        <button
          type="button"
          aria-label={t('Code')}
          data-tip={t('Code')}
          onMouseDown={hold}
          onClick={code}
          className={`${tool} font-mono text-default`}
        >
          {'<>'}
        </button>
        <button
          type="button"
          aria-label={t('Link')}
          data-tip={t('Link')}
          onMouseDown={hold}
          onClick={link}
          className={`${tool} text-default`}
        >
          <Icon name="link" />
        </button>
      </div>
      <div
        role="group"
        aria-label={label}
        className="prose-md editor min-h-32 cursor-text px-6 py-5"
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return
          e.preventDefault()
          const last = fields.current.get(all.at(-1)?.id ?? 0)
          if (last) putCaret(last, 'end')
        }}
      >
        {all.map((b, n) =>
          b.kind === 'hr' ? (
            <hr key={b.id} />
          ) : b.kind === 'raw' && !b.text ? null : (
            <div
              key={b.id}
              className="flex items-start gap-2.5"
              style={
                b.kind === 'li'
                  ? { paddingInlineStart: `${(/^\s*/.exec(b.mark)![0].length / 2) * 1.25}rem` }
                  : undefined
              }
              data-kind={b.kind}
            >
              {b.kind === 'li' && (
                <Sign
                  mark={b.mark}
                  tick={() =>
                    put(swap(n, { ...b, mark: b.mark.replace(/\[(.)\]/, (_, x) => (x === ' ' ? '[x]' : '[ ]')) }))
                  }
                />
              )}
              {b.kind === 'code' || b.kind === 'raw' ? (
                <textarea
                  ref={(el) => void (el ? fields.current.set(b.id, el) : fields.current.delete(b.id))}
                  aria-label={b.kind === 'code' ? t('Code block') : t('A table, as Markdown')}
                  spellCheck={false}
                  className="field-sizing-content w-full resize-none rounded-control border border-soft bg-sunken p-3 font-mono text-meta outline-none"
                  value={b.text}
                  onFocus={() => setActive(b.id)}
                  onChange={(e) => edit(b.id, e.target.value)}
                  onKeyDown={(e) => key(e, n)}
                />
              ) : (
                <Words
                  b={b}
                  hint={all.length === 1 ? hint : undefined}
                  field={(el) => void (el ? fields.current.set(b.id, el) : fields.current.delete(b.id))}
                  onFocus={() => setActive(b.id)}
                  onInput={(el) => input(el, n)}
                  onKey={(e) => key(e, n)}
                  onPaste={(e) => paste(e, n)}
                />
              )}
            </div>
          ),
        )}
      </div>
      {linking && <LinkTo onClose={() => setLinking(undefined)} onYes={setLink} />}
    </div>
  )
}

const start = (md: string) => {
  const all = split(md)
  return all.some((b) => b.text || b.kind === 'hr') ? all : [block('p', '', '', '')]
}
const sort = (mark: string) => (mark.includes('[') ? 'task' : /\d/.test(mark) ? 'ol' : 'ul')

/** The words before the caret and after it, as Markdown; what is chosen between goes. */
function halve(el: HTMLElement): [string, string] {
  const s = getSelection()!
  const r = s.getRangeAt(0)
  const part = (from: 'start' | 'end') => {
    const x = document.createRange()
    x.selectNodeContents(el)
    if (from === 'start') x.setEnd(r.startContainer, r.startOffset)
    else x.setStart(r.endContainer, r.endOffset)
    const box = document.createElement('div')
    box.append(x.cloneContents())
    return read(box)
  }
  return [part('start').trimEnd(), part('end').trimStart()]
}

function Sign({ mark, tick }: { mark: string; tick: () => void }) {
  const box = /\[(.)\]/.exec(mark)
  if (box)
    return (
      <input
        type="checkbox"
        aria-label={t('Done')}
        className="mt-1 size-4 shrink-0 accent-(--ot-accent)"
        checked={box[1] !== ' '}
        onChange={tick}
      />
    )
  return (
    <span aria-hidden="true" className="min-w-4 shrink-0 text-end text-muted select-none">
      {/\d/.test(mark) ? mark.trim() : '•'}
    </span>
  )
}

function Words({
  b,
  hint,
  field,
  onFocus,
  onInput,
  onKey,
  onPaste,
}: {
  b: Block
  hint?: string
  field: (el: HTMLElement | null) => void
  onFocus: () => void
  onInput: (el: HTMLElement) => void
  onKey: (e: KeyboardEvent<HTMLElement>) => void
  onPaste: (e: ClipboardEvent) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Its words are drawn once; from then on the browser keeps them.
  useLayoutEffect(() => {
    box.current!.innerHTML = html(b.text)
  }, []) // eslint-disable-line
  // Before the caret is put, which an effect of the parent does.
  useLayoutEffect(() => {
    field(box.current)
    return () => field(null)
  }) // eslint-disable-line
  const size = b.mark.trim().length
  return (
    <div
      ref={box}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-hint={hint}
      className={`min-w-0 flex-1 outline-none ${b.kind === 'h' ? (size < 3 ? 'text-h2 font-semibold text-strong' : size === 3 ? 'text-h3 font-semibold text-strong' : 'font-semibold text-strong') : b.kind === 'quote' ? 'border-s-2 border-default ps-3 text-muted' : ''}`}
      onFocus={onFocus}
      onInput={(e) => onInput(e.currentTarget)}
      onKeyDown={onKey}
      onPaste={onPaste}
    />
  )
}

function LinkTo({ onClose, onYes }: { onClose: () => void; onYes: (to: string) => void }) {
  const [to, setTo] = useState('https://')
  return (
    <Dialog
      title={t('Link')}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={() => onYes(to)}>
          {t('Save')}
        </Button>
      }
    >
      <Field label={t('Address')} data-focus value={to} onChange={(e) => setTo(e.target.value)} />
    </Dialog>
  )
}
