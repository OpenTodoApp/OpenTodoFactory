// Choices that agents wrote down because a person made them elsewhere, such as in a chat: confirmed with one press, each of
// them in sight.
import { useState } from 'react'
import { ask, useData, type Change, type Decision } from './api'
import { Bar, Stands } from './Bar'
import { does, useWhere } from './Decide'
import { many, t } from './i18n'
import { Label } from './List'
import { Ago, Empty, Page, run, useHere, Who } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'

/** What it says is part of it: another answer to the same question was not in sight. */
const id = (d: Decision) => d.ref + ' ' + d.answer

export function Confirm({ all }: { all: Decision[] }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: changes } = useData<Change[]>(base + '/changes')
  const where = useWhere()
  // What comes in while the page is open is not ticked: nobody confirms what they did not read.
  const [first] = useState(() => new Set(all.map(id)))
  const [ticked, setTicked] = useState(first)
  const [busy, setBusy] = useState(false)
  const now = all.filter((d) => ticked.has(id(d)))
  const press = async (what: () => Promise<unknown>) => {
    setBusy(true)
    await what()
    setBusy(false)
  }
  const flip = (d: Decision) => setTicked((was) => new Set([...was].filter((x) => x !== id(d)).concat(was.has(id(d)) ? [] : id(d)))) // prettier-ignore
  return (
    <Page title={t('Is this what you chose?')} crumbs={[{ name: t('Decisions'), href: `/${project.slug}/decisions` }]}>
      {all.length ? (
        <ul className="grid grid-cols-1 gap-3">
          {all.map((d) => {
            const moves = [...d.accepts, ...(d.options[d.picked]?.drops ?? [])]
            return (
              <li
                key={d.ref}
                className={`rounded-surface border bg-surface px-5 py-4 ${ticked.has(id(d)) ? 'border-accent' : 'border-default'}`}
              >
                <label className={`flex items-start gap-3.5 ${edit ? 'cursor-pointer' : ''}`}>
                  {edit && (
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-(--ot-accent)"
                      aria-label={d.question}
                      checked={ticked.has(id(d))}
                      onChange={() => flip(d)}
                    />
                  )}
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="block text-body text-muted">{d.question}</span>
                    <span className="mt-0.5 block text-title text-strong">“{d.answer}”</span>
                  </span>
                </label>
                <div className={`mt-2 grid gap-1 text-body text-muted ${edit ? 'ps-7.5' : ''}`}>
                  {moves.length > 0 && (
                    <p>
                      {does(d)}{' '}
                      {moves.map((ref) => (
                        <Link key={ref} href={where(ref)} className="me-2 text-accent hover:underline">
                          {changes?.find((c) => c.ref === ref)?.title ?? ref}
                        </Link>
                      ))}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
                    <Who name={d.decidedBy} kind="human" />
                    {/^https?:/.test(d.place) ? (
                      <a
                        href={d.place}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-accent hover:underline"
                      >
                        {t('Where it was chosen')}
                      </a>
                    ) : (
                      <span>{d.place}</span>
                    )}
                    <Ago at={d.decided} />
                    {!first.has(id(d)) && <Label hue="blue">{t('Came in after you opened this page')}</Label>}
                    {edit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ms-auto"
                        disabled={busy}
                        onClick={() =>
                          press(() =>
                            run(
                              () => ask('PUT', `${base}/decisions/${d.ref}`, { withdraw: true, option: -1 }),
                              d.options.length
                                ? t('The question is open again, with all its answers.')
                                : t('The record goes, and the changes stay proposed.'),
                            ),
                          )
                        }
                      >
                        {t('It was not chosen')}
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <Empty icon="check" title={t('Nothing to confirm')} />
      )}
      <Bar
        here="confirm"
        over={!all.length}
        state={
          <Stands icon={all.length ? 'circle-help' : 'circle-check'} hue={all.length ? 'orange' : 'green'}>
            {all.length ? t('To confirm') : t('Nothing to confirm')}
          </Stands>
        }
      >
        {edit && all.length > 0 && (
          <Button
            size="lg"
            variant="primary"
            disabled={busy || !now.length}
            onClick={() =>
              press(() =>
                run(
                  () =>
                    ask(
                      'POST',
                      `${base}/decisions/confirm`,
                      now.map((d) => ({ ref: d.ref, answer: d.answer })),
                    ),
                  t('Confirmed. What waited for it goes on.'),
                ),
              )
            }
          >
            {many('Confirm it|Confirm {n}', now.length)}
          </Button>
        )}
      </Bar>
    </Page>
  )
}
