// The rules of a project: what they answered for the person, with its pictures and the way back, and what else they could answer.
import { useState } from 'react'
import { ask, useData, type Change as Work, type Decision, type Preview, type Rule } from '../api'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { inline } from '../md'
import { Ago, Page, run, useHere, Waiting } from '../parts'
import { TakeBack } from '../Question'
import { Link } from '../router'
import { Change, local, saved, Sentence, STAYS, useRules, useSetRule } from '../Rules'
import { Button } from '../ui/Button'
import type { Hue } from '../ui/Chip'
import { Icon, type IconName } from '../ui/Icon'
import { Switch } from '../ui/Switch'

type Kind = Rule['kind']
const LOOKS: Record<Kind, { icon: IconName; hue: Hue }> = {
  merge: { icon: 'git-pull-request', hue: 'blue' },
  solved: { icon: 'message-square', hue: 'pink' },
  look: { icon: 'eye', hue: 'violet' },
}
/** What a rule says before anybody chose its words: the most careful of its answers. */
const FIRST: Record<Kind, Pick<Rule, 'answer' | 'from'>> = {
  merge: { answer: 'merge', from: '' },
  solved: { answer: 'open', from: 'trusted' },
  look: { answer: 'designs', from: '' },
}
const FEW = 3

export default function RulesPage() {
  const { project } = useHere()
  const { data, error } = useRules()
  const { data: out } = useData<Work[]>(`/projects/${project.slug}/changes?stage=shipped`)
  const { data: open } = useData<Work[]>(`/projects/${project.slug}/changes`)
  if (!data)
    return (
      <Page title={t('Rules')}>
        <Waiting error={error} />
      </Page>
    )
  const admin = project.role === 'admin'
  const works = [...(open ?? []), ...(out ?? [])]
  const did = data.rules.flatMap((r) => r.decided).filter((d) => !d.undone)
  const since = (at: number) => did.filter((d) => d.decided >= at / 1000).length
  const today = since(new Date().setHours(0, 0, 0, 0))
  const week = since(Date.now() - 7 * 864e5)
  const on = data.rules.filter((r) => r.on)
  const could = (['solved', 'look', 'merge'] as Kind[])
    .filter((kind) => !on.some((r) => r.kind === kind))
    .map((kind) => {
      const proposal = data.proposals.find((p) => p.kind === kind)
      const kept = data.rules.find((r) => r.kind === kind)
      const none: Rule = {
        kind,
        ...FIRST[kind],
        on: false,
        by: '',
        made: '',
        at: 0,
        except: [],
        decided: [],
        spared: {},
      }
      return { kind, proposal, rule: { ...none, ...kept, ...proposal, decided: kept?.decided ?? [] } }
    })
    .toSorted((a, b) => Number(!!b.proposal) - Number(!!a.proposal))
  return (
    <Page title={t('Rules')} head={<></>}>
      <div className="grid grid-cols-1 gap-10">
        <header>
          <h1 className="text-display text-strong max-sm:text-h1">
            {today
              ? many('One question less for you today|{n} questions less for you today', today)
              : week
                ? many('One question less for you this week|{n} questions less for you this week', week)
                : on.length
                  ? t('Your rules answer for you')
                  : t('Everything is asked of you')}
          </h1>
          <p className="mt-1 text-prose text-muted">
            {t('A rule gives the answer that you always give. Only people make them.')}
          </p>
        </header>
        {on.length > 0 && (
          <ul aria-label={t('Rules that are on')} className="grid grid-cols-1 gap-4">
            {on.map((r) => (
              <On key={r.kind} of={r} works={works} admin={admin} />
            ))}
          </ul>
        )}
        {could.length > 0 && (
          <section>
            <h2 className="mb-3 text-title text-strong">
              {on.length ? t('What else a rule can answer') : t('What a rule can answer')}
            </h2>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {could.map(({ kind, rule, proposal }) => (
                <Could
                  key={kind + rule.answer + rule.from}
                  of={rule}
                  because={proposal?.because}
                  asked={data.asked[kind] ?? []}
                  works={works}
                  admin={admin}
                />
              ))}
            </ul>
          </section>
        )}
        <section className="flex flex-wrap items-center gap-x-5 gap-y-2 text-body text-muted">
          <h2 className="font-semibold text-strong">{t('Always yours')}</h2>
          {[t('Releasing'), t('Deleting data'), t('Changing these rules')].map((name) => (
            <span key={name} className="inline-flex items-center gap-1.5">
              <Icon name="lock" size="xs" />
              {name}
            </span>
          ))}
        </section>
      </div>
      <Bar
        state={
          <Stands icon="zap" hue={on.length ? 'green' : 'slate'}>
            {on.length ? many('One rule is on|{n} rules are on', on.length) : t('No rule is on')}
          </Stands>
        }
      />
    </Page>
  )
}

const Tile = ({ kind }: { kind: Kind }) => (
  <span className="grid size-10 shrink-0 place-items-center rounded-control bg-hue-soft text-hue-solid">
    <Icon name={LOOKS[kind].icon} size="md" />
  </span>
)

/** A rule that is on, and under it the last that it answered. */
function On({ of: r, works, admin }: { of: Rule; works: Work[]; admin: boolean }) {
  const [all, setAll] = useState(false)
  const [changing, setChanging] = useState(false)
  const set = useSetRule()
  const off = () => set({ ...r, on: false }, t('It is off. You are asked again.'))
  if (changing)
    return (
      <li>
        <Change of={r} close={() => setChanging(false)} />
      </li>
    )
  return (
    <li data-hue={LOOKS[r.kind].hue} className="card p-5 max-sm:p-4">
      <div className="flex items-start gap-3.5">
        <Tile kind={r.kind} />
        <div className="min-w-0 flex-1 pt-2">
          <Sentence of={r} large />
          <Origin of={r} change={admin && r.kind !== 'merge' ? () => setChanging(true) : undefined} />
        </div>
        <span className="pt-2.5">
          <Switch hideLabel label={t('This rule is on')} checked disabled={!admin} onChange={off} />
        </span>
      </div>
      {r.decided.length ? (
        <>
          <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {r.decided.slice(0, FEW).map((d) => (
              <Shot
                key={d.ref}
                of={local(d)}
                work={works.find((c) => c.ref === d.refs[0])}
                off={admin ? off : undefined}
              />
            ))}
          </ul>
          {all && <Did all={r.decided.slice(FEW)} off={admin ? off : undefined} />}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-muted">
            <span className="min-w-56 flex-1">{t(STAYS[r.kind])}</span>
            {r.decided.length > FEW && (
              <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? t('Show fewer') : t('Show all {n}', { n: r.decided.length })}
                <Icon name="chevron-down" size="xs" className={all ? 'rotate-180' : ''} />
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="mt-3 ps-13.5 text-body text-muted">{t('Nothing came up for it yet')}</p>
      )}
    </li>
  )
}

/** Where a rule comes from, what it leaves out, and who switched it. */
function Origin({ of: r, change }: { of: Rule; change?: () => void }) {
  const { project } = useHere()
  if (r.kind !== 'merge' && !r.made && !r.by && !change) return null
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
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
      {change && (
        <button type="button" className="text-accent hover:underline" onClick={change}>
          {t('Change it')}
        </button>
      )}
    </p>
  )
}

/** Where one reads what a rule answered: the change it let in, or the question. */
function useTo(d: Decision) {
  const { project } = useHere()
  return `/${project.slug}/${d.kind === 'merge' && d.state !== 'open' ? 'changes/' + d.refs[0] : 'decisions/' + d.ref}`
}

/** One answer of a rule as one sees it: what came of it, or in words where there is no picture. */
function Shot({ of: d, work: c, off }: { of: Decision; work?: Work; off?: () => void }) {
  const { project } = useHere()
  const to = useTo(d)
  const shot = c?.after || c?.before
  const words = c?.summary || c?.gist || (d.kind === 'merge' ? '' : d.answer)
  return (
    <li className="relative flex overflow-hidden rounded-control border border-default bg-raised hover:border-strong sm:flex-col">
      {shot ? (
        <img
          src={`/api/v1/projects/${project.slug}/images/${shot}`}
          alt=""
          loading="lazy"
          className="aspect-[16/10] w-full border-soft bg-sunken object-cover object-top max-sm:w-28 max-sm:self-stretch max-sm:border-e sm:border-b"
        />
      ) : (
        <p className="grid aspect-[16/10] w-full place-content-center border-b border-soft bg-surface px-4 text-center max-sm:hidden">
          <span className="line-clamp-4 text-body text-default wrap-anywhere">{inline(words)}</span>
        </p>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3 pb-1.5">
        <Link
          href={to}
          className="line-clamp-2 text-body font-medium text-strong wrap-anywhere after:absolute after:inset-0"
        >
          {d.question}
        </Link>
        <span className="mt-auto flex min-h-8 items-center justify-between gap-2 text-meta text-muted">
          <State of={d} brief />
          <span className="relative -me-1.5">
            <Back of={d} off={off} />
          </span>
        </span>
      </div>
    </li>
  )
}

function State({ of: d, brief }: { of: Decision; brief?: boolean }) {
  if (d.undone)
    return <>{d.state === 'decided' ? t('You decided: {answer}', { answer: d.answer }) : t('Back with you')}</>
  return (
    <span>
      {!brief && d.kind !== 'merge' && <>{d.answer}, </>}
      <Ago at={d.decided} />
    </span>
  )
}

/** Takes an answer back; once that is done, the rule can be switched off there. */
function Back({ of: d, off }: { of: Decision; off?: () => void }) {
  if (!d.undone) return <TakeBack of={d} />
  if (!off) return null
  return (
    <button type="button" className="text-meta text-accent hover:underline" onClick={off}>
      {t('Always ask me from now on')}
    </button>
  )
}

/** The older answers of a rule, one line each. */
function Did({ all, off }: { all: Decision[]; off?: () => void }) {
  return (
    <ul className="mt-3 divide-y divide-(--ot-border-soft) border-y border-soft">
      {all.map((d) => (
        <Line key={d.ref} of={local(d)} off={off} />
      ))}
    </ul>
  )
}

function Line({ of: d, off }: { of: Decision; off?: () => void }) {
  const to = useTo(d)
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-body">
      <Link
        href={to}
        className={`min-w-40 flex-1 hover:underline wrap-anywhere ${d.undone ? 'text-muted' : 'text-default'}`}
      >
        {d.question}
      </Link>
      <span className="text-meta text-muted">
        <State of={d} />
      </span>
      <Back of={d} off={off} />
    </li>
  )
}

/** A rule that is not on: its words are chosen right here, and one press switches it on. */
function Could({
  of,
  because,
  asked,
  works,
  admin,
}: {
  of: Rule
  /** The same answers in a row that made Factory propose it. */
  because?: Preview[]
  asked: Preview[]
  works: Work[]
  admin: boolean
}) {
  const { project } = useHere()
  const [r, setR] = useState(of)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const set = useSetRule()
  const got = saved(r, asked)
  const name = (p: Preview) => works.find((c) => c.ref === p.about)?.title ?? p.about
  return (
    <li
      aria-label={because ? t('A rule that is proposed') : undefined}
      data-hue={because ? 'orange' : LOOKS[r.kind].hue}
      className={`flex flex-col gap-3 rounded-card border p-4 ${because ? 'border-strong bg-surface shadow-lift' : 'border-default'}`}
    >
      {because && (
        <p className="flex items-center gap-1.5 text-meta font-medium text-hue">
          <Icon name="bell" size="xs" />
          {t('Factory proposes')}
        </p>
      )}
      <div className="flex items-start gap-3.5">
        <Tile kind={r.kind} />
        <div className="min-w-0 flex-1">
          <Sentence of={r} set={admin ? setR : undefined} small />
        </div>
      </div>
      {(because || got.length > 0) && (
        <p className="text-meta text-muted wrap-anywhere">
          {because
            ? t('You answered this {n} times in a row: {refs}.', {
                n: because.length,
                refs: because.map(name).join(', '),
              })
            : many(
                'In the last 7 days it would have saved you one question: {refs}.|In the last 7 days it would have saved you {n} questions: {refs}.',
                got.length,
                { refs: got.map(name).join(', ') },
              )}
        </p>
      )}
      {(admin || r.decided.length > 0) && (
        <div className="mt-auto flex flex-wrap items-center justify-end gap-2">
          {r.decided.length > 0 && (
            <Button variant="ghost" className="me-auto" aria-expanded={open} onClick={() => setOpen(!open)}>
              {many('It decided once|It decided {n} times', r.decided.length)}
              <Icon name="chevron-down" size="xs" className={open ? 'rotate-180' : ''} />
            </Button>
          )}
          {admin && because && (
            <Button
              variant="ghost"
              onClick={() =>
                run(
                  () => ask('PUT', `/projects/${project.slug}/rules/${r.kind}`, { none: true }),
                  t('You are asked as before.'),
                )
              }
            >
              {t('Not now')}
            </Button>
          )}
          {admin && (
            <Button
              variant={because ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await set({ ...r, on: true }, t('The rule is on. You are not asked this any more.'))
                setBusy(false)
              }}
            >
              {t('Switch the rule on')}
            </Button>
          )}
        </div>
      )}
      {open && <Did all={r.decided} />}
    </li>
  )
}
