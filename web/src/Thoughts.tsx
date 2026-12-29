// The chat on Home: a thought written there becomes an idea in line for an agent, and what agents say to it is named here.
import { useState } from 'react'
import { ask, refresh, useData, type Decision, type Input } from './api'
import { Answers, Questions, useAsked } from './Asks'
import { Bubble, Line, Side, Teller } from './Chat'
import { Over, PICTURES, pictures, sendPicture, useDrop } from './Drop'
import { WhenRead } from './Hand'
import { ago, many, t } from './i18n'
import { run, useHere } from './parts'
import { reads } from './Pieces'
import { plain } from './plain'
import { place, short, useQueue } from './queue'
import { Link } from './router'
import { Pulse } from './Timeline'
import { Face } from './ui/Face'
import { Icon } from './ui/Icon'

const FEW = 3
const MOST = 20

/** What an agent said last to a thought: its words, or a question. */
interface Answer {
  by: string
  at: number
  text: string
  href?: string
  /** It is a message divided into pieces. */
  split?: boolean
}

/** The ideas of the person who looks, the one where something was said last at the end, and what they write now. */
export function useThoughts() {
  const { status, project, edit } = useHere()
  const base = `/projects/${project.slug}`
  const { data: inputs } = useData<Input[]>(edit ? base + '/inputs' : null)
  const { data: decisions } = useData<Decision[]>(edit ? base + '/decisions?state=waiting' : null)
  const [text, setText] = useState('')
  const [images, setImages] = useState<number[]>([])
  const [sending, setSending] = useState(0)
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(false)
  const asked = useAsked()

  const open = () => {
    setOpened(true)
    // After it is drawn.
    setTimeout(() => document.getElementById('write')?.focus())
  }
  // A piece of a message is told with the message.
  const pieces = new Set(inputs?.flatMap((i) => i.split?.pieces.map((p) => p.became) ?? []))
  const all = (inputs ?? [])
    .filter((i) => !pieces.has(i.ref) && i.kind === 'idea' && i.byKind === 'human' && i.by === status.me?.name)
    .map((i) => {
      const said = i.notes.findLast((n) => n.byKind !== 'human')
      const asks = decisions?.findLast((d) => d.refs.includes(i.ref))
      const answer: Answer | undefined =
        asks && asks.created >= (said?.at ?? 0)
          ? { by: asks.by, at: asks.created, text: asks.question, href: `/${project.slug}/decisions/${asks.ref}` }
          : i.split && i.split.at >= (said?.at ?? 0)
            ? { by: i.split.by, at: i.split.at, text: t('I read in it:') + ' ' + reads(i.split), split: true }
            : said && { by: said.by, at: said.at, text: said.text }
      return { i, answer, at: Math.max(i.created, answer?.at ?? 0) }
    })
    .sort((a, b) => a.at - b.at)
    .slice(-MOST)

  const take = async (files: Iterable<File>) => {
    setSending((n) => n + 1)
    await run(async () => {
      for (const f of pictures(files)) {
        const id = await sendPicture(project.slug, f)
        setImages((old) => [...old, id])
      }
    })
    setSending((n) => n - 1)
  }
  const can = !!text.trim() && !busy && !sending
  const send = async () => {
    if (!can) return
    setBusy(true)
    const words = [text.trim(), ...images.map((id) => `![](image:${id})`)].join('\n\n')
    const got = await run(() =>
      ask<{ ref: string }>('POST', base + '/inputs', { kind: 'idea', text: words, look: true }),
    )
    setBusy(false)
    if (!got) return
    setText('')
    setImages([])
    refresh()
  }
  return {
    all,
    newest: all.findLast((x) => x.i.notes.some((n) => n.waits)),
    asked,
    text,
    setText,
    images,
    drop: (id: number) => setImages((old) => old.filter((x) => x !== id)),
    take,
    sending: sending > 0,
    can,
    send,
    opened,
    open,
    close: () => setOpened(false),
  }
}
type Of = { of: ReturnType<typeof useThoughts> }
type Thought = Of['of']['all'][number]

/** The field. Pictures can be chosen, pasted, or dropped anywhere on the page. */
export function Write({ of }: Of) {
  const { status, project } = useHere()
  const over = useDrop((files) => {
    of.open()
    void of.take(files)
  })
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void of.send()
      }}
    >
      <Over n={over} where={t('Goes with your thought.')} />
      {!of.text.trim() && !of.images.length && <Questions asked={of.asked} />}
      <Line
        label={t('Write a thought')}
        text={of.text}
        set={of.setText}
        send={of.send}
        can={of.can}
        above={
          of.images.length > 0 && (
            <div className="flex flex-wrap gap-2 p-1.5">
              {of.images.map((id) => (
                <span key={id} className="relative">
                  <img
                    src={`/api/v1/projects/${project.slug}/images/${id}`}
                    alt={t('Picture')}
                    className="h-20 max-w-40 rounded-control border border-default object-cover"
                  />
                  <button
                    type="button"
                    aria-label={t('Take the picture out')}
                    className="absolute -end-1.5 -top-1.5 grid size-6 place-items-center rounded-full border border-default bg-raised text-default"
                    onClick={() => of.drop(id)}
                  >
                    <Icon name="x" size="xs" />
                  </button>
                </span>
              ))}
            </div>
          )
        }
        start={
          <label
            data-tip={t('Add a picture')}
            className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--md cursor-pointer focus-within:outline-2"
          >
            <Icon name="plus" />
            <input
              type="file"
              multiple
              accept={PICTURES.join(',')}
              aria-label={t('Add a picture')}
              className="sr-only"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = '' // the same one can be chosen again
                if (files.length) void of.take(files)
              }}
            />
          </label>
        }
      />
      {(of.sending || of.images.length > 0 || !!of.text.trim()) && (
        <p role="status" className="px-1 pt-2 text-meta text-muted">
          {of.sending
            ? t('The picture is being sent…')
            : !of.text.trim()
              ? t('Say in a line what it is about.')
              : status.ai
                ? t('It becomes an idea, and the AI of the server answers in it.')
                : t('It becomes an idea in line for an agent, which answers in it.')}
        </p>
      )}
    </form>
  )
}

/** What became of a thought until now, in a few words. */
function Stand({ i, answered, when }: { i: Input; answered: boolean; when: boolean }) {
  const { project } = useHere()
  const line = useQueue().find(i.ref)
  const read = i.notes.findLast((n) => n.waits && n.read)
  if (i.changes.length)
    return i.changes.map((ref) => (
      <Link key={ref} href={`/${project.slug}/changes/${ref}`} className="text-accent hover:underline">
        {t('Became {ref}', { ref })}
      </Link>
    ))
  const taken = i.split?.pieces.filter((p) => p.became).length
  if (taken)
    return (
      <Link href={`/${project.slug}/inbox/${i.ref}`} className="text-accent hover:underline">
        {many('Became one entry|Became {n} entries', taken)}
      </Link>
    )
  if (i.state !== 'new') return t('Closed')
  if (read)
    return t('{name} read it {time}, and has not answered yet.', { name: short(read.readBy), time: ago(read.read) })
  if (line)
    return (
      <>
        <span>{place(line.place)}</span>
        {when && <WhenRead />}
      </>
    )
  return answered ? null : t('Not in line')
}

/** What was written, without its pictures. */
const words = (i: Input) => plain(i.text.replace(/!\[[^\]]*\]\(image:\d+\)/g, ''))

/** In the chat. What is finished is kept short. */
function One({ of: { i, answer }, when }: { of: Thought; when: boolean }) {
  const { project } = useHere()
  const href = `/${project.slug}/inbox/${i.ref}`
  const { title, rest } = words(i)
  const open = i.state === 'new'
  return (
    <li className="grid grid-cols-1 gap-3">
      <div className="flex flex-col items-end ps-10">
        <Teller name={i.by} at={i.created} mine />
        <Bubble mine>
          <p className={open ? 'line-clamp-6 whitespace-pre-line' : 'line-clamp-2'}>
            {rest.startsWith(title) ? rest : [title, rest].join('\n').trim()}
          </p>
          {open && i.images.length > 0 && (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {i.images.map((id) => (
                <img
                  key={id}
                  src={`/api/v1/projects/${project.slug}/images/${id}`}
                  alt={t('Picture')}
                  loading="lazy"
                  className="h-16 max-w-32 rounded-control object-cover"
                />
              ))}
            </span>
          )}
        </Bubble>
        <p className="mt-1 flex flex-wrap justify-end gap-x-2 text-meta text-muted">
          <Link href={href} className="text-accent hover:underline">
            {i.ref}
          </Link>
          <Stand i={i} answered={!!answer} when={when} />
        </p>
      </div>
      {answer && (
        <div className="flex items-start gap-2.5 pe-6">
          <span className="mt-0.5">
            <Face name={answer.by} kind="agent" />
          </span>
          <div className="flex min-w-0 flex-col items-start">
            <Teller name={answer.by} at={answer.at} />
            <Bubble mine={false}>
              <p className="line-clamp-3">{plain(answer.text).title}</p>
              <Link href={answer.href ?? href} className="mt-1 inline-block font-medium text-accent hover:underline">
                {answer.href
                  ? t('Answer the question')
                  : answer.split
                    ? t('See the pieces')
                    : t('Read the answer in {ref}', { ref: i.ref })}
              </Link>
            </Bubble>
          </div>
        </div>
      )}
    </li>
  )
}

/** A thought in the middle of the page, a line of its own. One that was answered waits for the person, and stands above. */
function Row({ i, when }: { i: Input; when: boolean }) {
  const { project } = useHere()
  return (
    <li className="relative flex items-start gap-3 px-4 py-3 text-body hover:bg-hover">
      <Icon name="message-square" className="mt-[3px] text-muted" />
      <div className="min-w-0 flex-1">
        <Link
          href={`/${project.slug}/inbox/${i.ref}`}
          className="line-clamp-1 font-medium text-strong wrap-anywhere after:absolute after:inset-0"
        >
          {words(i).title}
        </Link>
        <p className="z-raised flex w-fit flex-wrap gap-x-2 text-meta text-muted">
          <span>{ago(i.created)}</span>
          <Stand i={i} answered={false} when={when} />
        </p>
      </div>
    </li>
  )
}

/** Under the field in the middle of the page: what Factory answered, and the thoughts that are not finished, the newest first. */
export function Thoughts({ of }: Of) {
  const open = of.all.filter((x) => x.i.state === 'new')
  return (
    <>
      {of.asked.all.length > 0 && (
        <ol aria-label={t('Answers')} className="grid grid-cols-1 gap-5">
          <Answers asked={of.asked} />
        </ol>
      )}
      {open.length > 0 && (
        <ol aria-label={t('Your thoughts')} className="panel divide-y divide-(--ot-border-soft) overflow-hidden">
          {open
            .slice(-FEW)
            .toReversed()
            .map((x) => (
              <Row key={x.i.ref} i={x.i} when={x === of.newest} />
            ))}
        </ol>
      )}
    </>
  )
}

/** The chat beside the list, with how many things are at work above it. */
export const Beside = ({ of, working }: Of & { working: number }) => (
  <Side
    opened={of.opened}
    close={of.close}
    n={of.all.length}
    asked={of.asked}
    none={t('Write it as it comes. It becomes an idea, and an agent answers there.')}
    head={
      <p className="flex min-w-0 items-center gap-2 text-meta text-muted">
        <Pulse on={working > 0} />
        {working ? many('Agents work on one thing|Agents work on {n} things', working) : t('No agent is at work')}
      </p>
    }
    foot={
      <div className="shrink-0 p-4 pt-2.5 pb-[max(--spacing(4),env(safe-area-inset-bottom))]">
        <Write of={of} />
      </div>
    }
  >
    {of.all.map((x) => (
      <One key={x.i.ref} of={x} when={x === of.newest} />
    ))}
    <Answers asked={of.asked} />
  </Side>
)
