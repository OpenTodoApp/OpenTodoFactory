// Long Markdown taken apart for reading: its headings, what is under each, and the tasks of a checklist. It only looks at
// the text; what is saved is never made from it.

export interface Part {
  title: string
  /** The number of # it had. */
  level: number
  body: string
  parts: Part[]
}

const bare = (s: string) => s.replace(/[*_`]/g, '').trim()

/** The text up to its first heading, and its sections, each with those under it. */
export function outline(md: string): { lead: string; parts: Part[] } {
  const all: Part[] = []
  const lead: string[] = []
  let fence = ''
  let body = lead
  const bodies = new Map<Part, string[]>()
  for (const line of md.split('\n')) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1]
    if (mark && (!fence || line.trim().startsWith(fence))) fence = fence ? '' : mark
    const m = fence || mark ? null : /^(#{1,3})\s+(.*)$/.exec(line)
    if (!m) {
      body.push(line)
      continue
    }
    const part = { title: bare(m[2]), level: m[1].length, body: '', parts: [] }
    all.push(part)
    bodies.set(part, (body = []))
  }
  for (const p of all) p.body = bodies.get(p)!.join('\n').trim()
  // A single # at the top is the name of the page, which stands above it already.
  if (all[0]?.level === 1 && all.filter((p) => p.level === 1).length === 1) lead.push(all.shift()!.body)
  const top = Math.min(...all.map((p) => p.level))
  const parts: Part[] = []
  for (const p of all) {
    if (p.level === top || !parts.length) parts.push(p)
    else parts.at(-1)!.parts.push(p)
  }
  return { lead: lead.join('\n').trim(), parts }
}

export interface Task {
  line: string
  number: string
  done: boolean
  owner: '' | 'person' | 'agent'
  /** What to do, up to the end of its first thought. */
  text: string
  more: string
  /** How it is checked. */
  check: string
  under: string
}
export interface TaskGroup {
  title: string
  intro: string
  tasks: Task[]
}

const TASK = /^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/

/** Where a first thought ends that is not inside code or brackets. */
function cut(s: string): number {
  let code = false
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '`') code = !code
    else if (code) continue
    else if ('(['.includes(s[i])) depth++
    else if (')]'.includes(s[i])) depth--
    else if (depth <= 0 && i > 24 && /[.;](?=\s)/.test(s.slice(i, i + 2))) return i + 1
  }
  return s.length
}

export function checklist(md: string): TaskGroup[] {
  const groups: TaskGroup[] = [{ title: '', intro: '', tasks: [] }]
  for (const line of md.split('\n')) {
    const group = groups.at(-1)!
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      if (heading[1].length > 1) groups.push({ title: bare(heading[2]), intro: '', tasks: [] })
      continue
    }
    const m = TASK.exec(line)
    if (!m) {
      const last = group.tasks.at(-1)
      if (last && (/^\s/.test(line) || !line.trim())) last.under += line + '\n'
      else group.intro += line + '\n'
      continue
    }
    const [, number = '', owner = '', said] = /^(\d+(?:\.\d+)*)?\.?\s*(?:@(person|agent)\b:?\s*)?(.*)$/i.exec(m[3])!
    const at = said.search(/\s*\b(?:Verif(?:y|ied)(?: by| with)?|Expect(?:ed)?|Test):?\s/)
    const text = at > 0 ? said.slice(0, at) : said
    const end = cut(text)
    groups.at(-1)!.tasks.push({
      line,
      number,
      done: m[2] !== ' ',
      owner: owner.toLowerCase() as Task['owner'],
      text: text.slice(0, end),
      more: text.slice(end).trim(),
      check: at > 0 ? said.slice(at).replace(/^\s*\w+(?: by| with)?:?\s+/, '') : '',
      under: '',
    })
  }
  return groups.filter((g) => g.tasks.length || g.intro.trim() || g.title)
}

/** A long paragraph in pieces of a few sentences, for the eye. */
export function pieces(text: string, most = 300): string[] {
  if (text.length < most * 1.4) return [text]
  const out: string[] = []
  let code = false
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '`') code = !code
    else if (text[i] === '(' || text[i] === '[') depth++
    else if (text[i] === ')' || text[i] === ']') depth--
    if (code || depth > 0 || !/^[.!?]["”)]? (?=[A-Z“"`(])/.test(text.slice(i, i + 4))) continue
    if (i - from < most * 0.6 || text.length - i < 90 || (text.slice(from, i).split('**').length - 1) % 2) continue
    const end = i + (text[i + 1] === ' ' ? 1 : 2)
    out.push(text.slice(from, end))
    from = end + 1
  }
  out.push(text.slice(from))
  return out
}
