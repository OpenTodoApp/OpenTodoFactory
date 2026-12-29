// What an agent understood of what a person wrote, line by line: one is set right, an unclear one answered, then comes the yes.
import { useState, type FormEvent } from 'react'
import { ask, type Note, type Point } from './api'
import { many, t } from './i18n'
import { inline } from './md'
import { run, TextArea, useHere } from './parts'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

/** The last that was said back, and what keeps it from a yes. */
export function understood(talk: Note[]) {
  const at = talk.findLastIndex((n) => n.points?.length)
  if (at < 0) return undefined
  const note = talk[at]
  const points = note.points!
  return {
    note,
    points,
    /** A person said yes to it. */
    yes: talk.slice(at).some((n) => n.wish === 'go'),
    unclear: points.filter((p) => p.answers?.length && !p.answer && !p.wrong).length,
    /** A correction waits for the agent. */
    waits: points.some((p) => p.said && talk.some((n) => n.id === p.said && n.waits)),
  }
}

/** How many lines keep it from a yes, for the bar. */
export const toClear = (n: number) => many('One thing to clear up|{n} things to clear up', n)

export function Understood({ talk, open }: { talk: Note[]; /** There is no yes yet. */ open: boolean }) {
  const { edit } = useHere()
  const u = understood(talk)
  if (!u) return null
  return (
    <section aria-label={t('What was understood')} className="panel overflow-hidden">
      <h2 className="panel-head text-body font-semibold text-strong">
        {t('{name} understood it like this', { name: u.note.by.replace(/( \(|, ).*$/, '') })}
      </h2>
      <ul>
        {u.points.map((p, n) => (
          <Line key={`${u.note.id}.${n}`} p={p} n={n} message={u.note.id} live={edit && open && !u.yes} />
        ))}
      </ul>
    </section>
  )
}

function Line({ p, n, message, live }: { p: Point; n: number; message: number; live: boolean }) {
  const { project } = useHere()
  const [words, setWords] = useState<string>()
  const [busy, setBusy] = useState(false)
  const put = async (body: { answer?: string; text?: string }, said?: string) => {
    setBusy(true)
    const done = await run(async () => {
      await ask('POST', `/projects/${project.slug}/talk/${message}/points/${n}`, body)
      return true
    }, said)
    setBusy(false)
    if (done) setWords(undefined)
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (words?.trim() && !busy) void put({ text: words }, t('It is in line for an agent.'))
  }
  const open = !!p.answers?.length && !p.answer && !p.wrong
  const writes = words !== undefined
  const may = live && !p.wrong && !writes
  return (
    <li className="border-t border-soft px-4 py-3 text-body first:border-0">
      <div className="flex items-start gap-3">
        <Icon
          name={p.wrong ? 'pencil' : open ? 'circle-help' : 'check'}
          label={p.wrong ? t('Set right') : open ? t('Unclear') : t('Understood')}
          className={`mt-[3px] ${p.wrong ? 'text-info' : open ? 'text-warning' : 'text-success'}`}
        />
        <div className="min-w-0 flex-1">
          <p className={`wrap-anywhere ${p.wrong ? 'text-muted line-through' : 'text-strong'}`}>
            {inline(p.text, true)}
          </p>
          {p.wrong && <p className="mt-1 whitespace-pre-line text-strong wrap-anywhere">{p.wrong}</p>}
          {!!p.answers?.length && !p.wrong && !writes && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {live
                ? p.answers.map((a) => (
                    <Button
                      key={a}
                      aria-pressed={a === p.answer}
                      disabled={busy}
                      className={`h-auto! min-h-8 py-1 whitespace-normal! pointer-coarse:min-h-11 ${a === p.answer ? 'bg-selected! text-strong!' : ''}`}
                      onClick={() => put({ answer: a })}
                    >
                      {a === p.answer && <Icon name="check" className="text-success" />}
                      {a}
                    </Button>
                  ))
                : p.answer && <p className="text-muted">{p.answer}</p>}
            </div>
          )}
        </div>
        {may && (
          <Button size="sm" variant="ghost" className="-my-0.5 pointer-coarse:min-h-11" onClick={() => setWords('')}>
            {p.answers?.length ? t('Something else') : t('Not so')}
          </Button>
        )}
      </div>
      {writes && (
        <form
          onSubmit={send}
          onKeyDown={(e) => e.key === 'Escape' && setWords(undefined)}
          className="mt-3 grid gap-2 ps-7"
        >
          <TextArea
            label={t('How is it instead?')}
            autoFocus
            rows={2}
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setWords(undefined)}>{t('Cancel')}</Button>
            <Button type="submit" variant="primary" disabled={busy || !words.trim()}>
              {t('Send')}
            </Button>
          </div>
        </form>
      )}
    </li>
  )
}
