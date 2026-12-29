/** What changed between two texts, by lines: the longest common sequence kept, the rest taken out or put in. */
export function diff(before: string, after: string): { op: ' ' | '-' | '+'; text: string }[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const len = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  const out: { op: ' ' | '-' | '+'; text: string }[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push({ op: ' ', text: a[(i++, j++, i - 1)] })
    else if (i < a.length && (j === b.length || len[i + 1][j] >= len[i][j + 1])) out.push({ op: '-', text: a[i++] })
    else out.push({ op: '+', text: b[j++] })
  }
  return out
}
