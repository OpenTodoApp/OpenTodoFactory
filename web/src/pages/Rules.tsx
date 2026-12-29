// The rules of a project: what is decided without asking, what they decided, and the way back.
import { useState } from 'react'
import { ask, type Decision, type Rule } from '../api'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { Ago, Page, run, useHere, Waiting } from '../parts'
import { TakeBack } from '../Question'
import { Link } from '../router'
import { Draft, local, Sentence, STAYS, useRules, useSetRule } from '../Rules'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Switch } from '../ui/Switch'

export default function RulesPage() {
  const { project } = useHere()
  const { data, error } = useRules()
  const [open, setOpen] = useState<string>() // the proposal one changes
  if (!data)
    return (
      <Page title={t('Rules')}>
        <Waiting error={error} />
      </Page>
    )
  const admin = project.role === 'admin'
  const midnight = new Date().setHours(0, 0, 0, 0) / 1000
  const today = data.rules.flatMap((r) => r.decided).filter((d) => !d.undone && d.decided >= midnight).length
  return (
    <Page title={t('Rules')} head={<></>}>
      <div className="mx-auto grid max-w-3xl grid-cols-1 gap-6">
        <header>
          <h1 className="text-display max-sm:text-h1 text-strong">{t('Rules')}</h1>
          <p className="mt-0.5 text-body text-muted">
            {t('What you always answer the same way is decided without asking you. Only people make rules.')}
          </p>
        </header>
        {data.proposals.map((p) =>
          open === p.kind ? (
            <Draft key={p.kind} of={p} asked={data.asked[p.kind] ?? []} close={() => setOpen(undefined)} />
          ) : (
            <section key={p.kind} aria-label={t('A rule that is proposed')} data-hue="orange" className="panel p-4">
              <p className="mb-2 flex items-center gap-1.5 text-meta font-medium text-hue">
                <Icon name="bell" size="xs" />
                {t('Factory proposes')}
              </p>
              <Sentence of={p} />
              <p className="mt-1 text-meta text-muted">
                {t('You answered this {n} times in a row: {refs}.', {
                  n: p.because.length,
                  refs: p.because.map((b) => b.about).join(', '),
                })}
              </p>
              {admin && (
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  <Button
                    variant="ghost"
                    onClick={() =>
                      run(
                        () => ask('PUT', `/projects/${project.slug}/rules/${p.kind}`, { none: true }),
                        t('You are asked as before.'),
                      )
                    }
                  >
                    {t('Not now')}
                  </Button>
                  <Button onClick={() => setOpen(p.kind)}>{t('Make a rule of it')}</Button>
                </div>
              )}
            </section>
          ),
        )}
        <ul className="panel divide-y divide-(--ot-border-soft)">
          {data.rules.map((r) => (
            <One key={r.kind} of={r} admin={admin} />
          ))}
        </ul>
        <section>
          <h2 className="mb-2 text-meta font-semibold text-muted">{t('Always yours')}</h2>
          <ul className="flex flex-wrap gap-2">
            {[t('Releasing'), t('Deleting data'), t('Changing these rules')].map((name) => (
              <li
                key={name}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-default px-3 text-meta text-muted"
              >
                <Icon name="lock" size="xs" />
                {name}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <Bar
        state={
          <Stands icon="zap" hue={today ? 'green' : 'slate'}>
            {today
              ? many('One question less for you today|{n} questions less for you today', today)
              : t('No rule decided anything today')}
          </Stands>
        }
      />
    </Page>
  )
}

function One({ of: r, admin }: { of: Rule; admin: boolean }) {
  const { project } = useHere()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const set = useSetRule()
  const flip = (on: boolean) =>
    set({ ...r, on }, on ? t('The rule is on. You are not asked this any more.') : t('It is off. You are asked again.'))
  return (
    <li className="px-4 py-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <Sentence
            of={r}
            set={
              changing
                ? (to) => {
                    setChanging(false)
                    void set(to, t('Saved.'))
                  }
                : undefined
            }
          />
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
            {r.kind === 'merge' && <span>{t('Not where you marked “I want to check the code”.')}</span>}
            {r.made && (
              <span>
                {t('From your answer to')}{' '}
                <Link href={`/${project.slug}/decisions/${r.made}`} className="text-accent hover:underline">
                  {r.made}
                </Link>
              </span>
            )}
            {r.by && (
              <span>
                {r.on ? t('Switched on by {name}', { name: r.by }) : t('Switched off by {name}', { name: r.by })}{' '}
                <Ago at={r.at} />
              </span>
            )}
            {admin && r.kind !== 'merge' && (
              <button type="button" className="text-accent hover:underline" onClick={() => setChanging(!changing)}>
                {changing ? t('Leave it as it is') : t('Change the words')}
              </button>
            )}
          </p>
        </div>
        <Switch hideLabel label={t('This rule is on')} checked={r.on} disabled={!admin} onChange={flip} />
      </div>
      {r.decided.length ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-2 inline-flex min-h-8 items-center gap-1.5 text-body text-muted hover:text-strong"
        >
          <Icon name="zap" size="xs" />
          {many('It decided once|It decided {n} times', r.decided.length)}
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size="xs" />
        </button>
      ) : (
        <p className="mt-2 text-body text-muted">{t('It has not decided anything yet')}</p>
      )}
      {open && (
        <div className="mt-1 border-t border-soft">
          <p className="py-2 text-meta text-muted">{t(STAYS[r.kind])}</p>
          <ul className="divide-y divide-(--ot-border-soft) border-t border-soft">
            {r.decided.map((d) => (
              <Did key={d.ref} of={local(d)} off={r.on && admin ? () => flip(false) : undefined} />
            ))}
          </ul>
        </div>
      )}
    </li>
  )
}

/** One thing a rule decided, with the way back. */
function Did({ of: d, off }: { of: Decision; off?: () => void }) {
  const { project } = useHere()
  const merge = d.kind === 'merge' && d.state !== 'open'
  const back = d.undone > 0
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-body">
      <Link
        href={`/${project.slug}/${merge ? 'changes/' + d.refs[0] : 'decisions/' + d.ref}`}
        className={`min-w-40 flex-1 hover:underline wrap-anywhere ${back ? 'text-muted' : 'text-default'}`}
      >
        {d.question}
      </Link>
      <span className="text-meta text-muted">
        {back ? (
          d.state === 'decided' ? (
            t('You decided: {answer}', { answer: d.answer })
          ) : (
            t('Back with you')
          )
        ) : (
          <>
            {d.answer}, <Ago at={d.decided} />
          </>
        )}
      </span>
      {!back && <TakeBack of={d} />}
      {back && off && (
        <button type="button" className="text-meta text-accent hover:underline" onClick={off}>
          {t('Always ask me from now on')}
        </button>
      )}
    </li>
  )
}
