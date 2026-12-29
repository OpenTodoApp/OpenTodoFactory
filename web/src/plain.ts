// What someone wrote, as a title and the rest: the first line without its Markdown, and without where it came from.
const BEFORE = /^(?:GitHub #\d+|Discord|Reddit)\s*(?:\([^)]*\))?:\s*/i
const KIND =
  /^(?:\[[^\]]{1,24}\]|(?:bug|feature request|feature|feat|fix|idea|request|fr|issue)(?:\([^)]*\))?)\s*[:-]\s*/i

const bare = (line: string) =>
  line
    .replace(/<!--.*?-->|<[^>]+>/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, '')
    .replace(/(\*{1,3}|`)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/(?<!\w)(_{1,3})(\S(?:.*?\S)?)\1(?!\w)/g, '$2')
    .trim()

const MOST = 110

/** Without what the form of an issue leaves behind: questions nobody answered, and empty blocks of code. */
export const tidy = (text: string) =>
  text
    .replace(/^#{1,6} [^\n]*\n\s*(?:_No response_|(`{3,})[^\n]*\n\s*\1)[ \t]*(?=\n|$)/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export function plain(text: string): { title: string; rest: string } {
  text = tidy(text.replace(/\r\n?/g, '\n'))
  const lines = text.split('\n')
  const at = lines.findIndex((l) => bare(l))
  if (at < 0) return { title: text.trim(), rest: '' }
  // Who said it and where, above their words: “From Ada, in the chat:”. The words are the title.
  const next = lines.findIndex((l, n) => n > at && l.trim())
  if (/:$/.test(bare(lines[at])) && next > 0 && /^\s*>\s*\S/.test(lines[next]))
    return { title: plain(lines.slice(next).join('\n')).title, rest: text.trim() }
  let line = bare(lines[at])
  let rest = lines.slice(at + 1).join('\n')
  if (BEFORE.test(line)) {
    line = line.replace(BEFORE, '')
    const m = /^[“"](.+?)[”"]\s*[—–:-]?\s*(.*)$/.exec(line)
    if (m) {
      line = m[1]
      rest = m[2] + '\n' + rest
    }
  }
  line = line.replace(KIND, '')
  line = line.charAt(0).toUpperCase() + line.slice(1)
  if (line.length > MOST) {
    const first = /^(.{12,}?[.!?])\s/.exec(line)?.[1]
    const title = first && first.length <= MOST ? first : line.slice(0, MOST).replace(/\s+\S*$/, '') + '…'
    return { title, rest: text.trim() }
  }
  return { title: line, rest: rest.trim() }
}
