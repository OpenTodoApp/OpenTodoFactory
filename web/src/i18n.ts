import { it } from './it'

export type Lang = 'en' | 'it'

function first(): Lang {
  try {
    const kept = localStorage.getItem('otf.lang')
    if (kept === 'en' || kept === 'it') return kept
  } catch {
    /* no storage */
  }
  return navigator.language.toLowerCase().startsWith('it') ? 'it' : 'en'
}

export const lang: Lang = first()
if (typeof document !== 'undefined') document.documentElement.lang = lang

export function setLang(next: Lang) {
  localStorage.setItem('otf.lang', next)
  location.reload()
}

/** The words in the person's language. The English is the key; {name} is filled in. */
export function t(words: string, fill: Record<string, string | number> = {}): string {
  const said = lang === 'it' ? (it[words] ?? words) : words
  return said.replace(/\{(\w+)\}/g, (all, name: string) => String(fill[name] ?? all))
}

/** One or many: "{n} feature|{n} features". */
export function many(words: string, n: number, fill: Record<string, string | number> = {}): string {
  const [one, more] = (lang === 'it' ? (it[words] ?? words) : words).split('|')
  return (n === 1 ? one : more)
    .replace('{n}', n.toLocaleString(lang))
    .replace(/\{(\w+)\}/g, (all, name: string) => String(fill[name] ?? all))
}

export function ago(at: number): string {
  if (!at) return ''
  const s = Date.now() / 1000 - at
  const f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  if (s < 60) return t('just now')
  if (s < 3600) return f.format(-Math.floor(s / 60), 'minute')
  if (s < 86400) return f.format(-Math.floor(s / 3600), 'hour')
  if (s < 86400 * 14) return f.format(-Math.floor(s / 86400), 'day')
  return new Date(at * 1000).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The time of day, with the day when it is not today. */
export function hour(at: number): string {
  const d = new Date(at * 1000)
  const today = d.toDateString() === new Date().toDateString()
  return d.toLocaleString(lang, { hour: '2-digit', minute: '2-digit', ...(today ? {} : { weekday: 'long' }) })
}

export const when = (at: number) =>
  new Date(at * 1000).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })
