// Something only a person can do on a page elsewhere: why, what happens without it, and the button that leads there.
import { useState } from 'react'
import type { Decision } from './api'
import { Bar, Stands } from './Bar'
import { useMake } from './Decide'
import { t } from './i18n'
import { State } from './List'
import { inline } from './md'
import { Ago, useHere, Who } from './parts'
import { Peeking } from './Peek'
import { Link } from './router'
import { About } from './Question'
import { local } from './Rules'
import { Button } from './ui/Button'
import type { Hue } from './ui/Chip'
import { Icon, type IconName } from './ui/Icon'

type StepOf = Decision & { step: NonNullable<Decision['step']> }

/** The button to a page elsewhere. */
export function To({ page, main, onOpen }: { page: StepOf['step']['pages'][0]; main?: boolean; onOpen?: () => void }) {
  return (
    <a
      href={page.url}
      target="_blank"
      rel="noreferrer noopener"
      onClick={onOpen}
      className={`ui-btn ui-btn--lg min-w-0 max-w-full ${main ? 'ui-btn--primary' : 'ui-btn--secondary'}`}
    >
      <Icon name="external-link" />
      <span className="truncate">{page.label}</span>
    </a>
  )
}

/** How it stands, in words, with its sign. */
function stands(d: StepOf): { says: string; icon: IconName; hue: Hue } {
  if (d.state === 'open') return { says: t('A step for you'), icon: 'external-link', hue: 'orange' }
  if (d.state === 'withdrawn') return { says: t('Not needed any more'), icon: 'circle-slash', hue: 'slate' }
  if (d.answer === 'Rejected') return { says: t('Rejected on GitHub'), icon: 'circle-slash', hue: 'red' }
  if (/^Done(\.|$)/.test(d.answer)) return { says: t('Done'), icon: 'circle-check', hue: 'green' }
  if (/^Not now(\.|$)/.test(d.answer)) return { says: t('Not now'), icon: 'circle-slash', hue: 'slate' }
  return { says: t('Answered'), icon: 'circle-check', hue: 'green' }
}

export function StepPage({ of: d }: { of: StepOf }) {
  const { project, edit } = useHere()
  const turn = useMake().decision(d)
  const [busy, setBusy] = useState(false)
  const [own, setOwn] = useState(false)
  const [went, setWent] = useState(false) // they opened the page: now “Done” comes first
  const waits = d.state === 'open'
  const { says, icon, hue } = stands(d)
  const [page, ...others] = d.step.pages
  const answer = async (n: number) => {
    setBusy(true)
    await turn.choices[n].do()
    setBusy(false)
  }
  return (
    <Peeking here={d.ref}>
      <article>
        <p className="mb-3 text-body">
          <Link href={`/${project.slug}/decisions`} className="text-accent hover:underline">
            {t('Decisions')}
          </Link>
        </p>
        <h1 className="text-display max-sm:text-h1 text-balance text-strong wrap-anywhere">
          {d.question} <span className="font-normal text-muted">{d.ref}</span>
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-body text-muted">
          <State name={says} icon={icon} hue={hue} />
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Who name={d.by} kind={d.byKind} />
            <Ago at={d.created} />
          </span>
        </div>
        <Part title={t('Why it is needed')}>
          {d.context
            .split(/\n+/)
            .filter((p) => p.trim())
            .map((p, n) => (
              <p key={n}>{inline(p, true)}</p>
            ))}
        </Part>
        <Part title={t('If you leave it')}>
          <p>{inline(d.options[1]?.effect ?? '', true)}</p>
        </Part>
        {waits ? (
          <Part title={t('Once you did it')}>
            <p>
              {d.step.watched
                ? t('Factory sees it on GitHub and closes this by itself.')
                : t('Press “Done”: Factory cannot see it, so the agent checks it and goes on.')}
            </p>
          </Part>
        ) : (
          d.state === 'decided' && (
            <Part title={t('How it ended')}>
              <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-medium text-strong">{local(d).answer}</span>
                <span className="inline-flex flex-wrap items-center gap-1.5 text-body text-muted">
                  <Who name={d.decidedBy} kind={d.decidedBy === 'GitHub' ? 'system' : 'human'} />
                  <Ago at={d.decided} />
                  {d.step.seen && t('as GitHub says')}
                </span>
              </p>
            </Part>
          )
        )}
        <About of={d} />
        {(others.length > 0 || !waits) && (
          <div className="mt-6 flex flex-wrap gap-2">
            {(waits ? others : d.step.pages).map((p) => (
              <To key={p.url} page={p} />
            ))}
          </div>
        )}
      </article>
      <Bar
        here={d.ref}
        over={!waits}
        state={
          <Stands icon={icon} hue={hue}>
            {says}
          </Stands>
        }
        menu={[
          waits && edit && { name: t('Answer in your own words'), icon: 'message-square', do: () => setOwn(true) },
        ]}
        field={
          own ? { label: t('Answer in your own words'), send: turn.words!.do, close: () => setOwn(false) } : undefined
        }
      >
        {waits && (
          <>
            {edit && (
              <Button size="lg" variant="ghost" disabled={busy} onClick={() => void answer(1)}>
                {t('Not now')}
              </Button>
            )}
            {edit && !went && (
              <Button size="lg" disabled={busy} onClick={() => void answer(0)}>
                {t('Done')}
              </Button>
            )}
            <To page={page} main={!went} onOpen={() => setWent(true)} />
            {edit && went && (
              <Button size="lg" variant="primary" disabled={busy} onClick={() => void answer(0)}>
                {t('Done')}
              </Button>
            )}
          </>
        )}
      </Bar>
    </Peeking>
  )
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-7 max-w-3xl">
    <h2 className="mb-1.5 text-title text-strong">{title}</h2>
    <div className="grid gap-3 text-prose text-default wrap-anywhere">{children}</div>
  </section>
)

/** Whether a decision is a step. */
export const isStep = (d: Decision): d is StepOf => !!d.step
