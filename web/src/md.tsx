// Markdown as React elements: what the specs, changes and pages of a project use. Nothing in it is ever HTML, and a link
// leads only to http(s), mail or a page of the app.
import { Fragment, type ReactNode } from 'react'
import { t } from './i18n'
import { pieces } from './outline'

const INLINE =
  /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|(?<![\w*])\*([^\s*][^*]*?)\*(?![\w*])|(?<!\w)_([^\s_][^_]*?)_(?!\w)|!?\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"])/

const KEYS = /^(?:(?:g|G) )?(?:[A-Za-z0-9?/]|Esc|Enter|Tab|Space|(?:Ctrl|Cmd|Alt|Shift|Mod)(?:\+\S{1,6})+)$/

/** One line of Markdown. With `keys`, a key in backticks looks like the key it is. */
export function inline(text: string, keys = false): ReactNode[] {
  const out: ReactNode[] = []
  let rest = text
  for (let key = 0; rest; key++) {
    const m = INLINE.exec(rest)
    if (!m) {
      out.push(rest)
      break
    }
    if (m.index) out.push(rest.slice(0, m.index))
    if (m[2] !== undefined && keys && KEYS.test(m[2].trim()))
      out.push(
        ...m[2]
          .trim()
          .split(' ')
          .map((k, n) => (
            <kbd key={key + '.' + n} className="keycap">
              {k.length === 1 ? k.toUpperCase() : k}
            </kbd>
          )),
      )
    else if (m[2] !== undefined) out.push(<code key={key}>{m[2].trim()}</code>)
    else if (m[3] !== undefined) out.push(<strong key={key}>{inline(m[3], keys)}</strong>)
    else if (m[4] !== undefined || m[5] !== undefined) out.push(<em key={key}>{inline(m[4] ?? m[5], keys)}</em>)
    else if (m[8] !== undefined) out.push(anchor(key, m[8], m[8].replace(/^https:\/\/(github\.com\/)?/, '')))
    else out.push(anchor(key, m[7], inline(m[6] || m[7])))
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

function anchor(key: number, href: string, body: ReactNode) {
  if (!/^(https?:\/\/|mailto:)/i.test(href)) return <Fragment key={key}>{body}</Fragment> // a file of the repository
  return (
    <a key={key} href={href} target="_blank" rel="noreferrer noopener">
      {body}
    </a>
  )
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
/** A name in bold that begins an item, before what it is. */
const TERM = /^\*\*([^*]{3,90}?):?\*\*:?\s+(?=\S.{60})/
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll('\\|', '|'))

function blocks(lines: string[], onTick?: (line: string) => void, airy = false): ReactNode[] {
  const out: ReactNode[] = []
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const key = out.length
    if (!line.trim()) {
      i++
      continue
    }
    const fence = /^\s*(```+|~~~+)/.exec(line)
    if (fence) {
      const from = ++i
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) i++
      out.push(
        <pre key={key}>
          <code>{lines.slice(from, i++).join('\n')}</code>
        </pre>,
      )
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const Tag = (['h2', 'h2', 'h3', 'h4', 'h5', 'h5'] as const)[heading[1].length - 1]
      out.push(<Tag key={key}>{inline(heading[2])}</Tag>)
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push(<hr key={key} />)
      i++
      continue
    }
    if (line.startsWith('>')) {
      const from = i
      while (i < lines.length && lines[i].startsWith('>')) i++
      out.push(
        <blockquote key={key}>
          {blocks(
            lines.slice(from, i).map((l) => l.replace(/^>\s?/, '')),
            onTick,
            airy,
          )}
        </blockquote>,
      )
      continue
    }
    if (line.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      const head = cells(line)
      const from = (i += 2)
      while (i < lines.length && lines[i].includes('|')) i++
      out.push(
        <table key={key}>
          <thead>
            <tr>
              {head.map((c, n) => (
                <th key={n}>{inline(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.slice(from, i).map((row, r) => (
              <tr key={r}>
                {cells(row).map((c, n) => (
                  <td key={n}>{inline(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      )
      continue
    }
    const first = ITEM.exec(line)
    if (first) {
      const depth = first[1].length
      const items: { line: string; text: string; rest: string[] }[] = []
      while (i < lines.length) {
        const m = ITEM.exec(lines[i])
        if (m && m[1].length <= depth + 1 && m[1].length >= depth) {
          items.push({ line: lines[i], text: m[3], rest: [] })
        } else if (/^\s+\S/.test(lines[i])) {
          items.at(-1)!.rest.push(lines[i])
        } else if (!lines[i].trim() && (ITEM.test(lines[i + 1] ?? '') || /^\s{2,}\S/.test(lines[i + 1] ?? ''))) {
          items.at(-1)!.rest.push('')
        } else break
        i++
      }
      const Tag = /\d/.test(first[2]) ? 'ol' : 'ul'
      out.push(
        <Tag key={key} start={Tag === 'ol' ? parseInt(first[2]) : undefined}>
          {items.map((item, n) => {
            // A line that goes on without a mark of its own is part of the item's own text.
            const more = item.rest.findIndex((l) => !l.trim() || ITEM.test(l) || /^\s*```/.test(l))
            const own = [item.text, ...item.rest.slice(0, more < 0 ? undefined : more).map((l) => l.trim())].join(' ')
            const under = more < 0 ? [] : item.rest.slice(more)
            const indent = Math.min(...under.filter((l) => l.trim()).map((l) => l.search(/\S/)))
            const task = /^\[([ xX])\]\s+([\s\S]*)$/.exec(own)
            return (
              <li key={n} className={task ? 'task' : undefined}>
                {task ? (
                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-(--ot-accent)"
                      checked={task[1] !== ' '}
                      disabled={!onTick}
                      onChange={() => onTick?.(item.line)}
                    />
                    <span className={task[1] !== ' ' ? 'text-muted' : ''}>{inline(task[2])}</span>
                  </label>
                ) : airy && TERM.test(own) ? (
                  <>
                    <strong className="block">{inline(TERM.exec(own)![1])}</strong>
                    {inline(own.replace(TERM, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()))}
                  </>
                ) : (
                  inline(own)
                )}
                {under.length > 0 &&
                  blocks(
                    under.map((l) => l.slice(indent)),
                    onTick,
                    airy,
                  )}
              </li>
            )
          })}
        </Tag>,
      )
      continue
    }
    const from = i++
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|\s*```)/.test(lines[i]) && !ITEM.test(lines[i])) i++
    const said = lines.slice(from, i).join(' ')
    const all = airy ? (
      pieces(said).map((x, n) => <p key={key + '.' + n}>{inline(x)}</p>)
    ) : (
      <p key={key}>{inline(said)}</p>
    )
    // What else was thought of, and not taken, stands apart.
    if (airy && /^\**Alternatives?\b[^.]{0,30}:/i.test(said)) {
      let to = i
      while (to < lines.length && (!lines[to].trim() || ITEM.test(lines[to]) || /^\s+\S/.test(lines[to]))) to++
      out.push(
        <aside key={key}>
          {all}
          {blocks(lines.slice(i, to), onTick, airy)}
        </aside>,
      )
      i = to
    } else out.push(all)
  }
  return out
}

/** Markdown on a page. With onTick, the boxes of a checklist can be ticked: it is told the line. */
export function Markdown({
  children,
  small,
  airy,
  onTick,
}: {
  children: string
  small?: boolean
  /** For a long text: short paragraphs, and more room. */
  airy?: boolean
  onTick?: (line: string) => void
}) {
  if (!children.trim()) return <p className="text-body text-muted">{t('Nothing written yet.')}</p>
  const text = children.replace(/<\/?(details|summary)[^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '')
  return (
    <div className={`prose-md ${small ? 'prose-md--small' : ''} ${airy ? 'prose-md--airy' : ''}`}>
      {blocks(text.split('\n'), onTick, airy)}
    </div>
  )
}
