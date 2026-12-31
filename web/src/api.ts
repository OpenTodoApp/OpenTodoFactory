import { useCallback, useEffect, useRef, useState } from 'react'

export type Stage = 'proposed' | 'backlog' | 'next' | 'building' | 'review' | 'release' | 'shipped' | 'dropped'
export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent'
export type Op = 'add' | 'modify' | 'remove' | 'rename'
export type TestState = '' | 'planned' | 'written' | 'passing' | 'failing'

export interface Me {
  id: number
  email: string
  name: string
  role: 'owner' | 'member'
}
export interface Project {
  slug: string
  key: string
  name: string
  purpose: string
  guide: string
  hue: string
  repo: string
  agentsAccept: boolean
  afterMerge: 'stay' | 'release' | 'shipped'
  issues: 'off' | 'trusted' | 'all'
  trusted: string
  auto: 'off' | 'discuss' | 'propose'
  /** Agents that look for work begin what is accepted. */
  starts: boolean
  /** How many changes they build at the same time, 0 for no limit. */
  atOnce: number
  /** Agents merge what was accepted once its checks pass; otherwise a person does. */
  agentsMerge: boolean
  synced: number
  /** Why nothing goes to the main branch now, empty while it is open. */
  closed: string
  closedBy: string
  closedAt: number
  role: 'admin' | 'editor' | 'viewer'
}
export interface Status {
  version: string
  setup: boolean
  me?: Me
  ai?: boolean
  github?: boolean
  mcp?: string
  projects?: Project[]
}
export interface Counts {
  features: number
  requirements: number
  tests: Record<string, number>
  stages: Partial<Record<Stage, number>>
  inputs: number
  findings: number
  decisions: number
  trials: number
  feedback: number
  working: number
}
export interface Feature {
  slug: string
  title: string
  purpose: string
  area: string
  rev: number
  updated: number
  built: number
  coming: number
  state: 'planned' | 'built' | 'changing'
  changes: string[]
  tests: Record<string, number>
  feedback: number
}
export interface Scenario {
  name: string
  state: TestState
}
export interface Delta {
  op: Op
  name: string
  newName?: string
  text?: string
}
export interface Coming extends Delta {
  change: string
  title: string
  stage: Stage
}
export interface Requirement {
  name: string
  text: string
  evidence?: string
  scenarios: Scenario[]
  next?: Coming[]
}
export interface Test {
  id: number
  feature: string
  requirement: string
  scenario: string
  title: string
  kind: string
  ref: string
  state: TestState
  updated: number
}
export interface Doc {
  slug: string
  title: string
  section: string
  body?: string
  features: string[]
  origin?: string
  updated: number
}
export interface Input {
  ref: string
  kind: 'idea' | 'feedback'
  feature: string
  text: string
  state: 'new' | 'done' | 'dismissed'
  outcome: string
  by: string
  byKind: string
  created: number
  closed: number
  changes: string[]
  source: string
  known: boolean
  held: boolean
  notes: Note[]
  tags: string[]
  /** Other entries it is linked to. */
  refs: string[]
  /** Addresses of pages elsewhere. */
  links: string[]
  images: number[]
  split: Split | null
}
/** A message divided into the things it holds. */
export interface Split {
  by: string
  at: number
  version: number
  pieces: Piece[]
  /** The whole message in order; the id is that of its piece, 0 for words that belong to none. */
  text: { id: number; text: string }[]
}
export interface Piece {
  id: number
  title: string
  /** Empty when it is to be built. */
  state: '' | 'talk' | 'off'
  ask: string
  /** The entry it is since a person said yes. */
  became: string
  /** It has more than one part. */
  divides?: boolean
}
/** A message under an idea, feedback or a change. */
export interface Note {
  id: number
  by: string
  byKind: string
  at: number
  text: string
  wish: '' | 'go' | 'look' | 'note'
  /** A person wrote it, and no agent answered yet. */
  waits: boolean
  read: number
  readBy: string
  /** The places on a picture it is about, or the answers to them. */
  marks: Marks | null
  /** What an agent understood, one by one. */
  points?: Point[]
  /** An agent needs nothing from the person. */
  calm?: boolean
}
/** Something an agent understood; with answers to press where it is unclear. */
export interface Point {
  text: string
  answers?: string[]
  answer?: string
  /** What a person says it is instead. */
  wrong?: string
  /** The message that told the agents so. */
  said?: number
}
/** Points with words and lines on a picture, in parts of its size; or the answers to those of a message. */
export interface Marks {
  /** The picture that was marked; of an answer the new one. */
  image?: number
  points?: { x: number; y: number; text: string }[]
  strokes?: number[][]
  to?: number
  answers?: string[]
}
/** Something that waits for an agent. */
export interface Queued {
  ref: string
  title: string
  input: boolean
  stage: string
  why: 'answer' | 'opened' | 'merge' | 'finish' | 'write' | 'shape' | 'build'
  since: number
  waits: string[]
  /** The agent that built it and has it first, empty when anyone may take it. */
  for: string
}
export interface Queue {
  items: Queued[]
  /** When an agent last asked what waits, 0 for never. */
  checked: number
  checkedBy: string
  /** About when agents look next, 0 when their looks have no rhythm. */
  next: number
}
export interface FullFeature extends Feature {
  doc: string
  requirements: Requirement[]
  new: Coming[]
  testList: Test[]
  docs: Doc[]
  said: Input[]
}
export interface Link {
  kind: string
  url: string
  title: string
  state: string
}
export interface Work {
  who: string
  note: string
  started: number
  beat: number
  quiet: boolean
  /** It is built and waits, or did. */
  hold?: Hold
}
export interface Hold {
  why: 'branch' | 'pull' | 'person' | 'other'
  note: string
  /** Where the work is: a branch, a commit, or words. */
  at: string
  pull: string
  since: number
  /** When what it waited for was there; 0 while it waits. */
  over: number
}
export interface Quality {
  scenarios: number
  planned: number
  passing: number
  failing: number
}
/** An open task that only a person can do. */
export interface Ask {
  number: string
  text: string
  expect: string
  steps: string[]
  /** What keeps a person from acting on it. */
  lacks?: string
  /** The line of the checklist, which names it in an answer. */
  line: string
}
export interface Change {
  ref: string
  slug: string
  title: string
  stage: Stage
  priority: Priority
  by: string
  byKind: string
  created: number
  updated: number
  shipped: number
  features: string[]
  waits: string[]
  deltas: number
  done: number
  tasks: number
  links: Link[]
  inputs: string[]
  quality: Quality
  work?: Work
  /** Begun, and nobody is on it. */
  left: boolean
  /** What a person still has to try, now that it is out. */
  trial: string
  /** Its open tasks that only a person can do. */
  asks?: Ask[]
  /** Tasks that seem to be a person’s but do not tell them what to do: nobody is asked them. */
  unclear?: Ask[]
  /** What changes for who uses the product, in plain words. */
  summary: string
  /** It corrects how built requirements read, and a person’s yes is all it needs. */
  wordsOnly: boolean
  /** A person wants to look at its code before it is merged. */
  checkCode: boolean
  /** The first words of why. */
  gist: string
  /** While someone is on it, the tasks around where they are. */
  steps?: { text: string; done: boolean }[]
  /** Since when a person’s message waits for an agent. */
  waiting?: number
  /** Its pictures, 0 for none. */
  before: number
  after: number
}
export interface Option {
  label: string
  effect: string
  /** What it means to a rule, for a question of a kind that rules can answer. */
  is?: string
  image?: number
  accepts?: string[]
  drops?: string[]
}
export interface Decision {
  ref: string
  question: string
  context: string
  options: Option[]
  recommended: number
  reason: string
  refs: string[]
  accepts: string[]
  state: 'open' | 'heard' | 'decided' | 'withdrawn'
  answer: string
  decidedBy: string
  /** Of those that were answered elsewhere, the option that was chosen, -1 for their own words. */
  picked: number
  place: string
  decided: number
  by: string
  byKind: string
  created: number
  /** What answering takes of the person, empty when the agent did not say. */
  takes: '' | Takes
  /** What rules can cover it, '' for none, and the meaning of the answer that was chosen. */
  kind: '' | Rule['kind']
  chosen: string
  /** A rule answered it; `undone` is when a person took that back. */
  ruled: boolean
  undone: number
  /** What whoever reported it wrote after a rule had answered, which brought it back. */
  reply?: { by: string; at: number; text: string; url: string; did: string; then: number }
  /** It is something to do on a page elsewhere, and no choice. `watched`: GitHub says when it is over; `seen`: it did. */
  step?: { pages: { label: string; url: string }[]; watched: boolean; seen: boolean }
}
/** What is answered without asking, because a person said so. */
export interface Rule {
  kind: 'solved' | 'look' | 'merge'
  answer: string
  from: '' | 'anyone' | 'trusted'
  /** What it leaves to a person all the same. */
  except: Exception[]
  on: boolean
  by: string
  /** The question whose answer it was made from. */
  made: string
  at: number
  decided: Decision[]
  /** For each exception, those of its decisions that would have come to a person with it. */
  spared: Partial<Record<Exception, string[]>>
}
export type Exception = 'again' | 'data' | 'ours'
/** A question a rule would have answered: its number, what it was about, and the answers it had. */
export interface Preview {
  ref: string
  about: string
  answers: string[]
  trusted: boolean
}
export interface Rules {
  rules: Rule[]
  proposals: (Rule & { because: Preview[] })[]
  asked: Partial<Record<Rule['kind'], Preview[]>>
}
export type Takes = 'minute' | 'phone' | 'computer' | 'calm'
export interface Image {
  id: number
  ref: string
  kind: '' | 'before' | 'after' | 'variant'
  label: string
  by: string
  byKind: string
  created: number
}
export interface FeatureDelta extends Delta {
  feature: string
  before?: string
  scenarios: Scenario[]
}
export interface FullChange extends Change {
  why: string
  design: string
  taskList: string
  decisions: Decision[]
  images: Image[]
  requirements: FeatureDelta[]
  /** The last a person said of a try. */
  tried?: { by: string; at: number; works: boolean }
  /** What the repository says of its tasks, when it is something else. */
  repo?: { done: number; tasks: number; here: string[]; there: string[] }
  /** What does not fit between the last report, the tasks and the links. */
  amiss?: { kind: 'finished' | 'nothingLeft' | 'pullLinked'; tasks: string[] }[]
  said: Input[]
  talk: Note[]
}
export interface Ready {
  ready: (Change & { beside: string[] })[]
  blocked: { ref: string; title: string; on: string[] }[]
}
export interface Finding {
  ref: string
  kind: 'duplicate' | 'inconsistency' | 'gap' | 'opportunity' | 'question'
  severity: 'high' | 'medium' | 'low'
  title: string
  detail: string
  refs: string[]
  state: 'open' | 'resolved' | 'dismissed'
  outcome: string
  by: string
  byKind: string
  created: number
}
export interface Event {
  id: number
  at: number
  by: string
  byKind: string
  verb: string
  ref: string
  title: string
  note: string
}
/** An idea, feedback or a change with the last that happened to it. */
export interface Thing {
  event: number
  ref: string
  kind: 'idea' | 'feedback' | 'change'
  title: string
  stage: Stage | ''
  at: number
}
/** What came in and what was released since a moment, each with the newest of it. */
export interface Flow {
  came: number
  newest: string
  out: number
  shipped: string
}
/** The time somebody was at work on a change. */
export interface Run {
  ref: string
  title: string
  who: string
  started: number
  /** The last they said. */
  beat: number
  /** 0 while they are on it. */
  ended: number
}
export interface Pass extends Change {
  requirements: FeatureDelta[]
  events: Event[]
  checks: Test[]
}
export interface Trace {
  inputs: Input[]
  changes: Pass[]
}
export interface Revision {
  rev: number
  by: string
  byKind: string
  reason: string
  at: number
  text: string
}
export interface Hit {
  kind: 'feature' | 'change' | 'doc'
  ref: string
  part: string
  title: string
  piece: string
}
export interface Job {
  id: number
  kind: 'inbox' | 'discuss' | 'review' | 'arrange' | 'ask'
  state: 'running' | 'done' | 'failed' | 'stopped'
  by: string
  started: number
  ended: number
  steps: { at: number; what: string; text: string }[]
  error: string
  in: number
  out: number
}
export interface Person extends Me {
  in: Project['role']
}
export interface Token {
  id: number
  name: string
  readOnly: boolean
  created: number
  used: number
  app: boolean
}

export class Refused extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** Asks the server. What it refuses is thrown in its own words. */
/** While somebody answers one thing after the other, the server keeps what takes the last answer back. */
export const keeping = { on: false }

export async function ask<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/v1' + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(keeping.on && method !== 'GET' ? { 'Otf-Keep': '1' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Refused('offline', 'The server cannot be reached.', 0)
  }
  if (!res.ok) {
    const said = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null
    throw new Refused(said?.error?.code ?? 'internal', said?.error?.message ?? res.statusText, res.status)
  }
  if (res.status === 204) return null as T // done, with nothing to say: undefined is what `run` gives when it was refused
  return (res.headers.get('Content-Type')?.startsWith('application/json') ? res.json() : res.text()) as Promise<T>
}

// What was read last, by address, so that a page seen before shows at once while it is asked for again.
const seen = new Map<string, unknown>()
export const forget = () => seen.clear()

// Pages ask again when the project's stream says that something changed.
const ears = new Set<() => void>()
export const refresh = () => ears.forEach((ear) => ear())

/** Follows a project while its tab is looked at: a browser keeps few connections open to one server. */
export function useLive(project: string | undefined) {
  useEffect(() => {
    if (!project || typeof EventSource === 'undefined') return
    let stream: EventSource | undefined
    let first = true
    const look = () => {
      if (document.hidden) {
        stream?.close()
        stream = undefined
      } else if (!stream) {
        stream = new EventSource(`/api/v1/projects/${project}/live`)
        stream.addEventListener('hello', () => {
          if (!first) refresh() // nobody listened for a while: something may have been missed
          first = false
        })
        stream.addEventListener('changed', refresh)
      }
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => {
      document.removeEventListener('visibilitychange', look)
      stream?.close()
    }
  }, [project])
}

/** Reads something and keeps it up to date. */
export function useData<T>(path: string | null): { data?: T; error?: Refused; again: () => void } {
  const [, draw] = useState(0)
  const [error, setError] = useState<Refused>()
  const last = useRef(0)
  const again = useCallback(() => {
    if (!path) return
    const turn = ++last.current
    ask<T>('GET', path).then(
      (got) => {
        if (JSON.stringify(seen.get(path)) !== JSON.stringify(got)) seen.set(path, got)
        if (turn !== last.current) return
        setError(undefined)
        draw((n) => n + 1)
      },
      (e: Refused) => turn === last.current && setError(e),
    )
  }, [path])
  useEffect(() => {
    again()
    ears.add(again)
    return () => {
      ears.delete(again)
    }
  }, [again])
  return { data: path ? (seen.get(path) as T | undefined) : undefined, error, again }
}
