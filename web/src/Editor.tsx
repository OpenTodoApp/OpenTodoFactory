// A text to write as it will look, or as Markdown; the Markdown is what is kept. Each paragraph, heading or item is a
// field of its own, so that writing in one never touches the letters of another (see rich.ts).
import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { PICTURES } from './Drop'
import { EntryLine, EntryPicker, find, type Entry } from './entries'
import { t } from './i18n'
import { Dialog, useHere } from './parts'
import { become, block, chip, html, join, nextMark, PICTURE, read, split, type Block } from './rich'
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

/** What a text can have beside words. */
export interface Extras {
  /** Takes the files chosen for the text; their numbers come back through the Handle. */
  onPictures: (files: File[]) => void
  entries: Entry[]
  onEntry: (ref: string) => void
  /** At the end of the tools, and under the text. */
  end?: ReactNode
  foot?: ReactNode
  handle?: Ref<Handle>
}
export interface Handle {
  /** Puts pictures into the text where one was writing, by their numbers. */
  show: (pictures: number[]) => void
}
interface Props {
  label: string
  value: string
  onChange: (md: string) => void
  hint?: string
  extras?: Extras
}

const FRAME = 'panel focus-within:border-(--ot-accent)'
const TOOLS = 'z-raised flex flex-wrap items-center gap-0.5 rounded-t-card border-b border-soft bg-raised px-2 py-1'
const TOOL = 'grid h-8 min-w-8 place-items-center rounded-chip px-1.5 text-meta font-semibold hover:bg-hover'
/** A name that goes where the tools would not fit in one row beside the facts. */
const WORD = 'lg:max-[88rem]:sr-only'
const hold = (e: React.MouseEvent) => e.preventDefault() // the words chosen stay chosen

function MoreTools({ extras, onEntry }: { extras: Extras; onEntry: () => void }) {
  return (
    <>
      <label
        data-tip={t('Pictures for the text')}
        className={`${TOOL} flex! cursor-pointer items-center gap-1.5 text-default focus-within:outline-2`}
      >
        <Icon name="upload" />
        <span className={WORD}>{t('Picture')}</span>
        <input
          type="file"
          multiple
          accept={PICTURES.join(',')}
          className="sr-only"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = '' // the same one can be chosen again
            if (files.length) extras.onPictures(files)
          }}
        />
      </label>
      <button
        type="button"
        data-tip={t('Link an entry')}
        onClick={onEntry}
        className={`${TOOL} flex! items-center gap-1.5 text-default`}
      >
        <span aria-hidden="true" className="text-body text-muted">
          #
        </span>
        <span className={WORD}>{t('Entry')}</span>
      </button>
    </>
  )
}
const Foot = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center gap-2 border-t border-soft px-4 py-2 text-meta text-muted">{children}</div>
)

export function Editor({ mode, ...props }: Props & { mode: Mode }) {
  if (mode === 'visual') return <Visual {...props} />
  if (props.extras) return <Plain {...props} extras={props.extras} />
  const { label, value, hint, onChange } = props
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
}

/** The Markdown itself, with the tools for pictures and entries. */
function Plain({ label, value, hint, onChange, extras }: Props & { extras: Extras }) {
  const box = useRef<HTMLTextAreaElement>(null)
  const [linking, setLinking] = useState(false)
  const type = (text: string) => {
    const el = box.current!
    el.focus()
    // As if it was typed, so that the browser can take it back.
    if (document.execCommand?.('insertText', false, text)) return
    el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end')
    onChange(el.value)
  }
  useImperativeHandle(extras.handle, () => ({
    show: (all) => {
      const before = value.slice(0, box.current!.selectionStart)
      const after = value.slice(box.current!.selectionEnd)
      const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
      type(lead + all.map((n) => `![](image:${n})`).join('\n\n') + (after.startsWith('\n\n') ? '' : '\n\n'))
    },
  }))
  return (
    <div className={FRAME}>
      <div role="toolbar" aria-label={t('What to put in')} className={TOOLS}>
        <MoreTools extras={extras} onEntry={() => setLinking(true)} />
        <span className="ms-auto py-0.5">{extras.end}</span>
      </div>
      <textarea
        ref={box}
        aria-label={label}
        spellCheck
        className="field-sizing-content block min-h-56 w-full resize-none bg-transparent px-6 py-5 font-mono text-meta leading-relaxed outline-none placeholder:text-faint"
        value={value}
        placeholder={hint}
        onChange={(e) => onChange(e.target.value)}
      />
      {extras.foot && <Foot>{extras.foot}</Foot>}
      {linking && (
        <EntryPicker
          not={[]}
          onClose={() => setLinking(false)}
          onChoose={(e) => {
            setLinking(false)
            // Once the window is closed, which gives the focus back.
            setTimeout(() => type(e.ref + ' '))
            extras.onEntry(e.ref)
          }}
        />
      )}
    </div>
  )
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
      const whole = n.parentElement!.closest('[data-raw]')
      if (left <= size) {
        if (whole) r.setStartAfter(whole)
        else r.setStart(n, left)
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

/** Where a # was typed, and what after it. */
interface Naming {
  id: number
  text: Text
  from: number
  query: string
  left: number
  top: number
}

function Visual({ label, value, onChange, hint, extras }: Props) {
  const { project } = useHere()
  const frame = useRef<HTMLDivElement>(null)
  const [naming, setNaming] = useState<Naming>()
  const [chosen, setChosen] = useState(0)
  const [finding, setFinding] = useState<Range | null>()
  const listId = useId()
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

  const hits = naming && extras ? find(extras.entries, naming.query, 6) : []
  /** After a # the entries that fit are offered. */
  const look = (id: number) => {
    const s = getSelection()
    const text = s?.isCollapsed && s.anchorNode
    const m =
      extras && text instanceof Text && !text.parentElement!.closest('code, [data-raw]')
        ? /(?:^|[\s(])#((?:[^\s#][^#]{0,40})?)$/.exec(text.data.slice(0, s!.anchorOffset))
        : null
    if (!m || !frame.current) return setNaming(undefined)
    const from = s!.anchorOffset - m[1].length - 1
    const r = document.createRange()
    r.setStart(text as Text, from)
    const at = r.getBoundingClientRect?.() ?? { left: 0, bottom: 0 }
    const box = frame.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(at.left - box.left, box.width - 344))
    setNaming({ id, text: text as Text, from, query: m[1], left, top: at.bottom - box.top + 4 })
    setChosen(0)
  }
  /** Puts an entry in place of a range, with a space after it to write on. */
  const name = (id: number, range: Range, ref: string) => {
    const el = fields.current.get(id)
    if (!el) return
    const box = document.createElement('div')
    box.innerHTML = chip(ref)
    const space = document.createTextNode('\u00a0')
    range.deleteContents()
    range.insertNode(space)
    range.insertNode(box.firstChild!)
    el.focus()
    getSelection()!.collapse(space, 1)
    edit(id, read(el))
    setNaming(undefined)
    extras!.onEntry(ref)
  }
  const choose = (e: Entry) => {
    const r = document.createRange()
    r.setStart(naming!.text, naming!.from)
    r.setEnd(naming!.text, naming!.from + 1 + naming!.query.length)
    name(naming!.id, r, e.ref)
  }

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

  useImperativeHandle(extras?.handle, () => ({
    show: (pictures) => {
      const shown = pictures.map((p) => block('img', '', `![](image:${p})`, '\n\n'))
      const found = all.findIndex((b) => b.id === active)
      const n = found < 0 ? all.length - 1 : found
      const b = all[n]
      const el = fields.current.get(b.id)
      const inside = el?.contains(getSelection()?.anchorNode ?? null)
      const [before, after] = b.kind === 'p' && el && inside ? halve(el) : [b.text, '']
      const first = { ...b, id: block('p', '', '', '').id, text: before, gap: '\n\n' }
      const next = all[n + 1]
      // There is always a line after a picture to write on.
      const more = after || next?.kind !== 'p' ? [block('p', '', after, next ? b.gap : '')] : []
      put([...all.slice(0, n), ...(before || b.mark ? [first] : []), ...shown, ...more, ...all.slice(n + 1)], {
        id: (more[0] ?? next).id,
        at: 0,
      })
    },
  }))

  const key = (e: KeyboardEvent<HTMLElement>, n: number) => {
    const b = all[n]
    if (naming && hits.length) {
      const turn = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? hits.length - 1 : 0
      if (turn) setChosen((chosen + turn) % hits.length)
      else if (e.key === 'Enter' || e.key === 'Tab') choose(hits[chosen])
      else if (e.key === 'Escape') setNaming(undefined)
      if (turn || ['Enter', 'Tab', 'Escape'].includes(e.key)) {
        e.preventDefault()
        return
      }
    }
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
        if (last.kind === 'hr' || last.kind === 'img' || last.kind === 'code' || last.kind === 'raw') {
          if (last.kind === 'hr' || last.kind === 'img')
            put([...all.slice(0, n - 1), b, ...all.slice(n + 1)], { id: b.id, at: 0 })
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
      // What has no words, such as a line or a picture, is passed over.
      const way = up ? all.slice(0, n).reverse() : all.slice(n + 1)
      const field = way.map((x) => fields.current.get(x.id)).find(Boolean)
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
    } else {
      edit(b.id, text)
      look(b.id)
    }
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
  return (
    <div ref={frame} className={`${FRAME} relative`}>
      <div role="toolbar" aria-label={t('How it looks')} className={`${TOOLS} sticky ${extras ? 'top-0' : 'top-14'}`}>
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
              className={`${TOOL} ${on ? 'bg-selected text-strong' : 'text-muted'} ${extras && k.name === 'Numbers' ? 'lg:max-[88rem]:hidden' : ''}`}
            >
              {k.icon ? <Icon name={k.icon} /> : k.sign}
            </button>
          )
        })}
        <span className="mx-1 h-5 border-s border-default" />
        <button
          type="button"
          aria-label={t('Bold')}
          data-tip={t('Bold')}
          onMouseDown={hold}
          onClick={() => wrap('bold')}
          className={`${TOOL} text-default`}
        >
          <b>B</b>
        </button>
        <button
          type="button"
          aria-label={t('Italic')}
          data-tip={t('Italic')}
          onMouseDown={hold}
          onClick={() => wrap('italic')}
          className={`${TOOL} text-default`}
        >
          <i className="font-serif">I</i>
        </button>
        <button
          type="button"
          aria-label={t('Code')}
          data-tip={t('Code')}
          onMouseDown={hold}
          onClick={code}
          className={`${TOOL} font-mono text-default`}
        >
          {'<>'}
        </button>
        <button
          type="button"
          aria-label={t('Link')}
          data-tip={t('Link')}
          onMouseDown={hold}
          onClick={link}
          className={`${TOOL} text-default`}
        >
          <Icon name="link" />
        </button>
        {extras && (
          <>
            <span className="mx-1 h-5 border-s border-default" />
            <MoreTools extras={extras} onEntry={() => setFinding(here()?.range.cloneRange() ?? null)} />
            <span className="ms-auto py-0.5">{extras.end}</span>
          </>
        )}
      </div>
      <div
        role="group"
        aria-label={label}
        className={`prose-md editor cursor-text px-6 py-5 ${extras ? 'min-h-56' : 'min-h-32'}`}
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
          ) : b.kind === 'img' ? (
            <InText
              key={b.id}
              text={b.text}
              edit={(text) => edit(b.id, text)}
              drop={() => {
                const left = all.filter((x) => x !== b)
                put(left.length ? left : [block('p', '', '', '')])
              }}
            />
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
                  mark={extras ? project.key : ''}
                  list={naming?.id === b.id && hits.length ? listId : undefined}
                  option={listId + chosen}
                  onFocus={() => setActive(b.id)}
                  onBlur={() => setNaming(undefined)}
                  onInput={(el) => input(el, n)}
                  onKey={(e) => key(e, n)}
                  onPaste={(e) => paste(e, n)}
                />
              )}
            </div>
          ),
        )}
      </div>
      {extras?.foot && <Foot>{extras.foot}</Foot>}
      {naming && hits.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('Link an entry')}
          className="ui-menu absolute z-panel w-84 max-w-[calc(100%-1rem)]"
          style={{ left: naming.left, top: naming.top }}
        >
          {hits.map((e, n) => (
            <li
              key={e.ref}
              id={listId + n}
              role="option"
              aria-selected={n === chosen}
              onMouseDown={hold}
              onClick={() => choose(e)}
              className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-control px-2 text-body hover:bg-hover ${n === chosen ? 'bg-hover' : ''}`}
            >
              <EntryLine entry={e} />
            </li>
          ))}
        </ul>
      )}
      {finding !== undefined && (
        <EntryPicker
          not={[]}
          onClose={() => setFinding(undefined)}
          onChoose={(e) => {
            setFinding(undefined)
            const b = all.findLast((x) => fields.current.get(x.id)?.isContentEditable)
            const id = finding ? active! : b?.id
            const el = id !== undefined && fields.current.get(id)
            if (!el) return
            const r = finding ?? document.createRange()
            if (!finding) {
              r.selectNodeContents(el)
              r.collapse(false)
            }
            // Once the window is closed, which gives the focus back.
            setTimeout(() => name(id, r, e.ref))
          }}
        />
      )}
      {linking && <LinkTo onClose={() => setLinking(undefined)} onYes={setLink} />}
    </div>
  )
}

const start = (md: string) => {
  const all = split(md)
  if (!all.some((b) => b.text || b.kind === 'hr')) return [block('p', '', '', '')]
  const last = all.at(-1)!
  // A line to write on after a picture.
  return last.kind === 'img' ? [...all.slice(0, -1), { ...last, gap: '\n\n' }, block('p', '', '', '')] : all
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

/** A picture in the text, with what it shows under it. */
function InText({ text, edit, drop }: { text: string; edit: (text: string) => void; drop: () => void }) {
  const { project } = useHere()
  const [, says, id] = PICTURE.exec(text)!
  return (
    <figure className="overflow-hidden rounded-card border border-default">
      <img
        src={`/api/v1/projects/${project.slug}/images/${id}`}
        alt={says || t('Picture')}
        className="mx-auto block max-h-96 w-full bg-sunken object-contain"
      />
      <figcaption className="flex items-center gap-2 border-t border-soft ps-3 pe-1.5">
        <input
          className="min-h-9 min-w-0 flex-1 bg-transparent text-meta text-default outline-none placeholder:text-muted"
          aria-label={t('What it shows')}
          placeholder={t('What it shows')}
          value={says}
          onChange={(e) => edit(`![${e.target.value.replace(/[[\]]/g, '')}](image:${id})`)}
        />
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
          aria-label={t('Take the picture out')}
          data-tip={t('Take the picture out')}
          onClick={drop}
        >
          <Icon name="trash-2" size="xs" />
        </button>
      </figcaption>
    </figure>
  )
}

function Words({
  b,
  hint,
  mark,
  list,
  option,
  field,
  onFocus,
  onBlur,
  onInput,
  onKey,
  onPaste,
}: {
  b: Block
  hint?: string
  /** The key of the project, whose entries are marked. */
  mark: string
  /** The entries offered now, and the one the keys are on. */
  list?: string
  option: string
  field: (el: HTMLElement | null) => void
  onFocus: () => void
  onBlur: () => void
  onInput: (el: HTMLElement) => void
  onKey: (e: KeyboardEvent<HTMLElement>) => void
  onPaste: (e: ClipboardEvent) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Its words are drawn once; from then on the browser keeps them.
  useLayoutEffect(() => {
    box.current!.innerHTML = html(b.text, mark)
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
      aria-controls={list}
      aria-activedescendant={list && option}
      className={`min-w-0 flex-1 outline-none ${b.kind === 'h' ? (size < 3 ? 'text-h2 font-semibold text-strong' : size === 3 ? 'text-h3 font-semibold text-strong' : 'font-semibold text-strong') : b.kind === 'quote' ? 'border-s-2 border-default ps-3 text-muted' : ''}`}
      onFocus={onFocus}
      onBlur={onBlur}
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
