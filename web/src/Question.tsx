// The page of one question: what is asked, what the answers would change, and the answers, one under the other.
import { useState, type ReactNode } from 'react'
import { ask, useData, type Decision, type Feature, type FeatureDelta, type FullChange, type Input } from './api'
import { Bar, Stands } from './Bar'
import { Marked, parse, sentences } from './Behaviour'
import { byRule, DecidedBy, pictured, useMake } from './Decide'
import { Enlarge, type Picture } from './Large'
import { t } from './i18n'
import { Label, State } from './List'
import { elsewhere, inline } from './md'
import { pieces } from './outline'
import { Ago, OP, run, useHere, Who } from './parts'
import { Peeking } from './Peek'
import { plain } from './plain'
import { Link } from './router'
import { CameBack, local, Offer } from './Rules'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

const BOX = 'rounded-surface border bg-surface'
/** A question's text in short paragraphs, whether or not its writer made any. */
const paragraphs = (text: string) =>
  text
    .split(/\n+/)
    .filter((p) => p.trim())
    .flatMap((p) => pieces(p, 160))

export function Question({ of }: { of: Decision }) {
  const d = local(of)
  const { project, edit } = useHere()
  const turn = useMake().decision(d)
  const [busy, setBusy] = useState(false)
  // The recommended one is picked already: to agree is one press.
  const [picked, setPicked] = useState(() => turn.choices.findIndex((c) => c.best))
  const [own, setOwn] = useState(false)
  const waits = d.state === 'open' || d.state === 'heard'
  const answer = async (what: () => Promise<unknown>) => {
    setBusy(true)
    const done = await what()
    setBusy(false)
    return done
  }
  const chosen =
    d.state === 'decided'
      ? d.options.findIndex((o) => d.answer === o.label || d.answer.startsWith(o.label + '. '))
      : undefined
  const there = elsewhere(d.context)
  const by = d.by.replace(/ \([^)]*\)$/, '')
  return (
    <Peeking here={d.ref}>
      <article className="mx-auto max-w-[64rem]">
        <p className="mb-3 text-body">
          <Link href={`/${project.slug}/decisions`} className="text-accent hover:underline">
            {t('Decisions')}
          </Link>
        </p>
        <h1 className="text-display max-sm:text-h1 text-balance text-strong wrap-anywhere">
          {d.question} <span className="font-normal text-muted">{d.ref}</span>
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-body text-muted">
          {waits ? (
            <State
              name={d.state === 'heard' ? turn.kind : t('Waits for your answer')}
              icon="circle-help"
              hue="orange"
            />
          ) : d.state === 'decided' ? (
            <State name={t('Decided')} icon="circle-check" hue="green" />
          ) : (
            <State name={t('Taken back')} icon="circle-slash" hue="slate" />
          )}
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Who name={d.by} kind={d.byKind} />
            <Ago at={d.created} />
          </span>
        </div>
        {(d.state === 'heard' ? turn.context : d.context) && (
          <div className="mt-6 grid max-w-[48rem] gap-3 text-prose text-default wrap-anywhere">
            {paragraphs(d.state === 'heard' ? turn.context : d.context).map((p, n) => (
              <p key={n}>{inline(p, true)}</p>
            ))}
          </div>
        )}
        <CameBack of={d} />
        <Moves of={d} />
        <About of={d} />

        {(waits || d.options.length > 0 || d.state === 'decided') && (
          <h2 className="mt-9 mb-3 text-title text-strong">{waits ? t('Your answer') : t('The answers')}</h2>
        )}
        <div className="grid grid-cols-1 gap-3">
          {chosen === -1 && (
            <Answer label={d.answer} mark={<Chosen of={d} />}>
              {d.options.length > 0 && t('In their own words.')}
            </Answer>
          )}
          {(waits ? turn.choices : d.options).map((o, n) => (
            <Answer
              key={o.label}
              label={o.label}
              image={o.image}
              images={pictured(d.options)}
              mark={chosen === n && <Chosen of={d} />}
              why={
                n === d.recommended && d.state !== 'heard'
                  ? {
                      lead: waits
                        ? t('{name} recommends this.', { name: by })
                        : t('{name} recommended this.', { name: by }),
                      said: d.reason,
                    }
                  : undefined
              }
              pick={waits && edit ? { on: picked === n, set: () => setPicked(n) } : undefined}
            >
              {chosen === n && d.answer !== o.label ? d.answer.slice(o.label.length + 2) : o.effect}
            </Answer>
          ))}
        </div>
        <div className="mt-4">
          <Offer of={d} />
        </div>
      </article>
      <Bar
        here={d.ref}
        state={
          waits ? (
            <Stands icon="circle-help" hue="orange">
              {t('Waits for your answer')}
            </Stands>
          ) : d.state === 'decided' ? (
            <Stands icon="circle-check" hue="green">
              {t('Decided')}
            </Stands>
          ) : (
            <Stands icon="circle-slash" hue="slate">
              {t('Taken back')}
            </Stands>
          )
        }
        field={
          own ? { label: t('Answer in your own words'), send: turn.words!.do, close: () => setOwn(false) } : undefined
        }
      >
        {there && (
          <a
            href={there.href}
            target="_blank"
            rel="noreferrer noopener"
            className="ui-btn ui-btn--secondary ui-btn--lg shrink-0"
          >
            <Icon name="external-link" />
            {t('Open on {site}', { site: there.site })}
          </a>
        )}
        {waits && edit && (
          <>
            {turn.words && (
              <Button
                size="lg"
                variant={turn.choices.length ? 'secondary' : 'primary'}
                className="shrink-0"
                onClick={() => setOwn(true)}
              >
                {turn.choices.length ? t('Something else') : t('Answer')}
              </Button>
            )}
            {turn.choices.length > 0 && (
              <Button
                size="lg"
                variant="primary"
                className="min-w-0"
                disabled={busy || !turn.choices[picked]}
                onClick={() => void answer(turn.choices[picked].do)}
              >
                <span className="max-w-96 truncate">
                  {turn.choices[picked]
                    ? t('Choose “{answer}”', { answer: turn.choices[picked].label })
                    : t('Choose an answer')}
                </span>
              </Button>
            )}
          </>
        )}
      </Bar>
    </Peeking>
  )
}

/** One answer: what it is called, what it does, its picture, and why it is recommended. */
function Answer({
  label,
  children,
  image,
  images = [],
  why,
  mark,
  pick,
}: {
  label: string
  children?: ReactNode
  image?: number
  /** Those of all the answers, to go from one to the next. */
  images?: Picture[]
  why?: { lead: string; said: string }
  mark?: ReactNode
  /** It can be picked, for the bar to take it. */
  pick?: { on: boolean; set: () => void }
}) {
  const { project } = useHere()
  const src = `/api/v1/projects/${project.slug}/images/${image}`
  return (
    <section className={`${BOX} px-5 py-4 ${mark ? 'border-success' : pick?.on ? 'border-accent' : 'border-default'}`}>
      <label className={`flex items-start gap-3.5 ${pick ? 'cursor-pointer' : ''}`}>
        {pick && (
          <input
            type="radio"
            name="answer"
            className="mt-1 size-4 shrink-0 accent-(--ot-accent)"
            aria-label={label}
            checked={pick.on}
            onChange={pick.set}
          />
        )}
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span role="heading" aria-level={3} className="block text-title text-strong">
            {label}
          </span>
          {children && <span className="mt-1 block max-w-[48rem] text-prose text-muted">{children}</span>}
        </span>
      </label>
      {!!image && (
        <Enlarge all={images} at={images.findIndex((p) => p.id === image)} className="mt-4 block w-full">
          <img
            src={src}
            alt={t('A picture of “{answer}”', { answer: label })}
            className="w-full rounded-card border border-default bg-sunken"
          />
        </Enlarge>
      )}
      {mark}
      {why && (
        <p className="mt-3.5 flex gap-2.5 border-t border-soft pt-3 text-body text-muted wrap-anywhere">
          <Icon name="circle-check" className={`mt-[3px] shrink-0 ${mark ? '' : 'text-success'}`} />
          <span>
            <span className="font-medium text-default">{why.lead}</span> {inline(why.said, true)}
          </span>
        </p>
      )}
    </section>
  )
}

/** Who chose it, when, and where when it was not here. */
function Chosen({ of: d }: { of: Decision }) {
  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-soft pt-3 text-body text-muted">
      <Icon name="check" className="text-success" />
      <span className="font-medium text-strong">{t('Chosen')}</span>
      <DecidedBy of={d} />
      <Ago at={d.decided} />
      {byRule(d) ? (
        <TakeBack of={d} />
      ) : /^https?:/.test(d.place) ? (
        <a href={d.place} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
          {t('Where it was chosen')}
        </a>
      ) : (
        d.place && <span>{d.place}</span>
      )}
    </div>
  )
}

/** What a rule decided goes back to the person with one press. */
export function TakeBack({ of: d }: { of: Decision }) {
  const { project, edit } = useHere()
  const [busy, setBusy] = useState(false)
  if (!edit) return null
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await run(
          () => ask('POST', `/projects/${project.slug}/decisions/${d.ref}/undo`),
          t('It is back with you, and the agent is told.'),
        )
        setBusy(false)
      }}
    >
      {t('Undo it')}
    </Button>
  )
}

/** The proposed changes that an answer accepts or gives up, to be read where one stands. */
function Moves({ of: d }: { of: Decision }) {
  const all = [
    ...d.accepts.map((ref) => ({ ref, says: t('accepted with this choice') })),
    ...d.options.flatMap((o) => [
      ...(o.accepts ?? []).map((ref) => ({ ref, says: t('“{answer}” accepts it', { answer: o.label }) })),
      ...(o.drops ?? []).map((ref) => ({ ref, says: t('“{answer}” gives it up', { answer: o.label }) })),
    ]),
  ]
  const refs = [...new Set(all.map((x) => x.ref))]
  if (!refs.length) return null
  return (
    <section className={`${BOX} mt-6 overflow-hidden border-default`} aria-label={t('What the answers change')}>
      {refs.map((ref) => (
        <Move key={ref} name={ref} says={all.filter((x) => x.ref === ref).map((x) => x.says)} />
      ))}
    </section>
  )
}

function Move({ name, says }: { name: string; says: string[] }) {
  const { project } = useHere()
  const { data: c } = useData<FullChange>(`/projects/${project.slug}/changes/${name}`)
  const [open, setOpen] = useState(false)
  if (!c) return null
  return (
    <div className="border-t border-soft first:border-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3.5 px-5 py-3 text-start hover:bg-hover"
      >
        <Icon name="git-pull-request" className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className="block text-body font-medium text-strong">{c.title}</span>
          <span className="text-meta text-muted">{[c.ref, ...says].join(', ')}</span>
        </span>
        <Icon name="chevron-down" className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="grid gap-5 border-t border-soft px-5 py-4">
          {(c.summary || c.gist) && <p className="text-prose text-default">{inline(c.summary || c.gist, true)}</p>}
          {c.requirements.map((r) => (
            <Text key={r.feature + r.op + r.name} of={r} />
          ))}
          <Link
            href={`/${project.slug}/changes/${c.ref}`}
            data-whole="1"
            className="justify-self-start text-body text-accent hover:underline"
          >
            {t('Open its page')}
          </Link>
        </div>
      )}
    </div>
  )
}

const said = (text: string) => sentences(parse(text).rules).join(' ')

/** What a requirement will say, with what is new in it marked. */
function Text({ of: r }: { of: FeatureDelta }) {
  const text = r.text ?? ''
  const { project } = useHere()
  const { data } = useData<Feature[]>(`/projects/${project.slug}/features`)
  return (
    <div className="wrap-anywhere">
      <p className="mb-0.5 flex flex-wrap items-center gap-2 text-meta text-muted">
        {data?.find((f) => f.slug === r.feature)?.title ?? r.feature}
        <Label hue={OP[r.op].hue}>{t(OP[r.op].name)}</Label>
      </p>
      <h3 className="mb-1.5 text-body font-semibold text-strong">
        {r.name}
        {r.newName && ` → ${r.newName}`}
      </h3>
      {text.trim() && (
        <p className="text-prose text-default">
          {r.op === 'modify' && r.before ? (
            <Marked before={said(r.before)} after={said(text)} />
          ) : (
            inline(said(text), true)
          )}
        </p>
      )}
    </div>
  )
}

/** What else it is about: the ideas, feedback and features it was asked for. */
function About({ of: d }: { of: Decision }) {
  const { project } = useHere()
  const moved = [...d.accepts, ...d.options.flatMap((o) => [...(o.accepts ?? []), ...(o.drops ?? [])])]
  const refs = d.refs.filter((r) => !moved.includes(r))
  const { data: inputs } = useData<Input[]>(refs.length ? `/projects/${project.slug}/inputs` : null)
  const { data: features } = useData<Feature[]>(refs.length ? `/projects/${project.slug}/features` : null)
  if (!refs.length || !inputs || !features) return null
  return (
    <div className="mt-6 text-body">
      <p className="mb-1 text-meta font-semibold text-muted">{t('What it is about')}</p>
      <ul className="grid gap-1">
        {refs.map((r) => {
          const input = inputs.find((i) => i.ref === r)
          const feature = features.find((f) => f.slug === r.split('#')[0])
          const to = input ? `inbox/${r}` : feature ? `features/${feature.slug}` : `changes/${r}`
          return (
            <li key={r} className="wrap-anywhere">
              <Link href={`/${project.slug}/${to}`} className="text-accent hover:underline">
                {input ? plain(input.text).title : (feature?.title ?? r)}
              </Link>
              {input && <span className="text-muted"> {r}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
