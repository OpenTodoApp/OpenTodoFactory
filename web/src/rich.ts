// Markdown as blocks to edit in sight, and back. What nobody touches comes back letter by letter: a text is cut into
// pieces that give the text again when put together, and only a piece that was edited is written anew.

export type Kind = 'p' | 'h' | 'li' | 'quote' | 'code' | 'raw' | 'hr'
export interface Block {
  id: number
  kind: Kind
  /** What stands before the words: "## ", "  - [ ] ", "> ". */
  mark: string
  /** The words with their inline Markdown; for code and what is only shown as text, all of it. */
  text: string
  /** The line ends and empty lines after it. */
  gap: string
}

let ids = 0
export const block = (kind: Kind, mark: string, text: string, gap: string): Block => ({
  id: ++ids,
  kind,
  mark,
  text,
  gap,
})

export const ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)(.*)$/
const FENCE = /^\s*(```+|~~~+)/
const TABLE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/

export function split(md: string): Block[] {
  const lines = md.split('\n')
  const out: Block[] = []
  let lead = '' // empty lines before anything
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    if (!line.trim()) {
      const more = line + (i < lines.length - 1 ? '\n' : '')
      const last = out.at(-1)
      if (last) last.gap += more
      else lead += more
      i++
      continue
    }
    const from = i++
    let kind: Kind = 'p'
    let mark = ''
    const heading = /^(#{1,6}\s+)(.*)$/.exec(line)
    const item = ITEM.exec(line)
    const fence = FENCE.exec(line)
    if (fence) {
      kind = 'code'
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) i++
      if (i < lines.length) i++
    } else if (heading) {
      kind = 'h'
      mark = heading[1]
    } else if (HR.test(line)) kind = 'hr'
    else if (/^>\s?/.test(line)) {
      kind = 'quote'
      mark = /^>\s?/.exec(line)![0]
    } else if (line.includes('|') && TABLE.test(lines[i] ?? '')) {
      kind = 'raw'
      while (i < lines.length && lines[i].includes('|')) i++
    } else if (/^\s*<!--/.test(line)) {
      kind = 'raw'
      while (i < lines.length && !lines[i - 1].includes('-->')) i++
    } else {
      if (item) {
        kind = 'li'
        mark = item[1]
      }
      const own = (l: string) =>
        l.trim() && !ITEM.test(l) && !/^(#{1,6}\s|>)/.test(l) && !FENCE.test(l) && !HR.test(l) && !TABLE.test(l)
      while (i < lines.length && own(lines[i]) && !TABLE.test(lines[i + 1] ?? '')) i++
    }
    const text = lines.slice(from, i).join('\n').slice(mark.length)
    out.push(block(kind, mark, text, i < lines.length ? '\n' : ''))
  }
  if (lead) out.unshift(block('raw', '', '', lead))
  return out
}

export const join = (all: Block[]) => all.map((b) => b.mark + b.text + b.gap).join('')

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const INLINE =
  /(`+)([\s\S]+?)\1(?!`)|\*\*([\s\S]+?)\*\*|(?<![\w*])\*([^\s*][^*]*?)\*(?![\w*])|(?<!\w)_([^\s_][^_]*?)_(?!\w)|(!?)\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/

/** Inline Markdown as HTML to edit. Every sign it takes away it keeps in an attribute, for the way back. */
export function html(md: string): string {
  let out = ''
  for (let rest = md; rest;) {
    const m = INLINE.exec(rest)
    if (!m) return out + escape(rest)
    out += escape(rest.slice(0, m.index))
    if (m[2] !== undefined) out += `<code data-m="${m[1]}">${escape(m[2])}</code>`
    else if (m[3] !== undefined) out += `<strong>${html(m[3])}</strong>`
    else if (m[4] !== undefined) out += `<em data-m="*">${html(m[4])}</em>`
    else if (m[5] !== undefined) out += `<em data-m="_">${html(m[5])}</em>`
    else if (m[6]) out += `<span contenteditable="false" data-raw="${escape(m[0])}">🖼 ${escape(m[7] || m[8])}</span>`
    else out += `<a data-to="${escape(m[8])}" title="${escape(m[8])}">${html(m[7])}</a>`
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

/** What stands in an edited element, as inline Markdown. */
export function read(node: Node): string {
  let out = ''
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      out += (child.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u200b/g, '')
      continue
    }
    if (child.nodeType !== 1) continue
    const el = child as HTMLElement
    const raw = el.dataset.raw
    if (raw !== undefined) {
      out += raw
      continue
    }
    const inner = read(el)
    // Spaces at the edges belong outside the signs, or they are none.
    const around = (sign: string) => {
      const [, a, words, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!
      return words ? a + sign + words + sign + b : inner
    }
    switch (el.tagName) {
      case 'BR':
        out += el.nextSibling || el.parentElement !== node ? '\n' : ''
        break
      case 'CODE': {
        const text = (el.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u200b/g, '')
        const own = el.dataset.m || '`'
        const sign = text.includes(own) ? own + '`' : own
        out += text ? sign + text + sign : ''
        break
      }
      case 'STRONG':
      case 'B':
        out += around('**')
        break
      case 'EM':
      case 'I':
        out += around(el.dataset.m || '*')
        break
      case 'A':
        out += inner ? `[${inner}](${el.dataset.to ?? el.getAttribute('href') ?? ''})` : ''
        break
      case 'DIV':
      case 'P':
        out += (out && !out.endsWith('\n') ? '\n' : '') + inner
        break
      default:
        out += inner
    }
  }
  return out
}

/** A block turned into another kind, with the mark that kind has. */
export function become(b: Block, kind: Kind, mark: string): Block {
  const text = b.kind === 'code' ? b.text.replace(/^.*\n/, '').replace(/\n?.*$/, '') : b.text
  if (kind === 'code') return { ...b, id: ++ids, kind, mark: '', text: '```\n' + text + '\n```', gap: '\n\n' }
  return { ...b, id: ++ids, kind, mark, text, gap: kind === 'li' ? b.gap : b.gap.replace(/^\n?$/, '\n\n') }
}

/** The mark of the item after one: the next number, an open box. */
export const nextMark = (mark: string) => mark.replace(/\d+/, (n) => String(Number(n) + 1)).replace(/\[[xX]\]/, '[ ]')
