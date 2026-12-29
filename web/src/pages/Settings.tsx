import { useState, type FormEvent, type ReactNode } from 'react'
import { ask, refresh, useData, type Person, type Project, type Token } from '../api'
import { Bar } from '../Bar'
import { LastCheck } from '../Hand'
import { lang, setLang, t } from '../i18n'
import { MainBranch } from '../MainBranch'
import { NothingRead } from '../NothingRead'
import { Ago, Confirm, copy, Empty, Page, run, Section, Tabs, TextArea, useHere, useSet, Waiting } from '../parts'
import { theLine } from '../queue'
import { go } from '../router'
import { Button } from '../ui/Button'
import { Face } from '../ui/Face'
import { Field } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Select } from '../ui/Select'
import { Switch } from '../ui/Switch'

export default function SettingsPage({ at }: { at: string }) {
  const { project, status } = useHere()
  const admin = project.role === 'admin'
  const tab = (id: string, name: string) => ({ id, name, href: `/${project.slug}/settings/${id}` })
  return (
    <Page title={t('Settings')}>
      <Tabs
        at={at}
        tabs={[
          ...(admin
            ? [tab('project', t('Project')), tab('automation', t('Automation')), tab('people', t('People'))]
            : []),
          tab('connect', t('Agents')),
          ...(status.me!.role === 'owner' ? [tab('server', t('Server'))] : []),
          tab('account', t('Your account')),
        ]}
      />
      <div className="grid max-w-3xl gap-8">
        {at === 'project' && admin && <ProjectForm />}
        {at === 'automation' && admin && <Automation />}
        {at === 'people' && admin && <People />}
        {(at === 'connect' || (!admin && at === 'project')) && <Connect />}
        {at === 'server' && status.me!.role === 'owner' && <Server />}
        {at === 'account' && <Account />}
      </div>
    </Page>
  )
}

function ProjectForm() {
  const { project, status } = useHere()
  const set = useSet()
  const [p, setP] = useState(project)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [nothing, setNothing] = useState(false)
  const base = `/projects/${project.slug}`
  const text = (k: 'name' | 'key' | 'repo' | 'purpose' | 'guide') => ({
    value: p[k],
    onChange: (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value }),
  })
  const dirty = (['name', 'key', 'repo', 'purpose', 'guide'] as const).some((k) => p[k] !== project[k])
  const sync = async () => {
    setBusy(true)
    const got = await run(() =>
      ask<{ features: number; changes: number; shipped: number; docs: number; notes: string[]; empty?: boolean }>(
        'POST',
        base + '/sync',
      ),
    )
    setNothing(!!got?.empty)
    if (got && !got.empty)
      await run(
        async () => {},
        t('Read: {features} features new or altered, {changes} new changes, {shipped} shipped, {docs} pages.', {
          ...got,
          notes: '',
          empty: '',
        }),
      )
    setBusy(false)
  }
  return (
    <>
      <form
        id="project"
        className="grid grid-cols-1 gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void set({ name: p.name, key: p.key, repo: p.repo, purpose: p.purpose, guide: p.guide }, t('Saved.'))
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <Field label={t('Name')} required {...text('name')} />
          <Field label={t('Key')} required {...text('key')} />
        </div>
        <TextArea label={t('What it is')} {...text('purpose')} />
        <TextArea
          label={t('What every agent has to know')}
          rows={6}
          hint={t('Conventions, where things are, what never to do. It is on top of the map and of every brief.')}
          {...text('guide')}
        />
        <Field
          label={t('GitHub repository')}
          placeholder="owner/name"
          hint={t('Pull requests that name a number such as {ref} move that change by themselves.', {
            ref: project.key + '-12',
          })}
          {...text('repo')}
        />
      </form>
      <Bar state={dirty ? t('Not saved yet') : undefined}>
        <Button size="lg" type="submit" form="project" variant="primary" disabled={!dirty}>
          {t('Save')}
        </Button>
      </Bar>
      <Section title={t('Read in what the repository has')}>
        <p className="mb-3 text-body text-muted">
          {t(
            'Takes in the openspec and docs folders: features, requirements, open and shipped changes, pages. From then on it follows them by itself.',
          )}
          {project.synced > 0 && (
            <>
              {' '}
              {t('Last read')} <Ago at={project.synced} />.
            </>
          )}
        </p>
        <Button disabled={!project.repo || busy} onClick={sync}>
          <Icon name="rotate-cw" className={busy ? 'animate-spin motion-reduce:animate-none' : ''} />
          {busy ? t('Reading…') : t('Read the repository')}
        </Button>
        {!status.github && project.repo && (
          <p className="mt-2 text-meta text-muted">
            {t('Without a GitHub token the server reads public repositories only.')}
          </p>
        )}
      </Section>
      <Section title={t('Delete the project')}>
        <Button variant="danger" onClick={() => setDeleting(true)}>
          {t('Delete “{name}”', { name: project.name })}
        </Button>
      </Section>
      {nothing && <NothingRead onClose={() => setNothing(false)} again={() => void sync()} />}
      {deleting && (
        <Confirm
          title={t('Delete “{name}”?', { name: project.name })}
          yes={t('Delete')}
          onClose={() => setDeleting(false)}
          onYes={async () => {
            await run(() => ask('DELETE', base))
            localStorage.removeItem('otf.project')
            go('/')
          }}
        >
          {t(
            'Every feature, change, idea and page in it goes. Export it first if you may need it. This cannot be undone.',
          )}
        </Confirm>
      )}
    </>
  )
}

function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string
  value: T
  options: { id: T; title: string; about: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={name} className="grid grid-cols-1 gap-2">
      {options.map((o) => (
        <label
          key={o.id}
          className={`flex cursor-pointer gap-3 rounded-card border p-3 ${o.id === value ? 'border-accent bg-accent-soft/40' : 'border-default hover:border-strong'}`}
        >
          <input
            type="radio"
            name={name}
            className="mt-0.5 size-4 shrink-0 accent-(--ot-accent)"
            checked={o.id === value}
            onChange={() => onChange(o.id)}
          />
          <span>
            <span className="block text-body font-medium text-strong">{o.title}</span>
            <span className="block text-meta text-muted">{o.about}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

function Automation() {
  const { project, status } = useHere()
  const set = useSet()
  const [trusted, setTrusted] = useState(project.trusted)
  return (
    <>
      <MainBranch />
      <Section title={t('What comes in from GitHub')}>
        <Choice
          name={t('What comes in from GitHub')}
          value={project.issues}
          onChange={(issues) => set({ issues })}
          options={[
            { id: 'off', title: t('No issues'), about: t('Only what is written here.') },
            {
              id: 'trusted',
              title: t('Issues of people you trust'),
              about: t('Those who may write to the repository, and those named below.'),
            },
            {
              id: 'all',
              title: t('Every issue'),
              about: t(
                'Those of strangers are marked. Where agents work without your yes, they are held until you let them in.',
              ),
            },
          ]}
        />
        {project.issues !== 'off' && (
          <form
            className="mt-4 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void set({ trusted }, t('Saved.'))
            }}
          >
            <Field
              className="flex-1"
              label={t('Others you trust')}
              placeholder="ada, grace"
              value={trusted}
              onChange={(e) => setTrusted(e.target.value)}
            />
            <Button type="submit">{t('Save')}</Button>
          </form>
        )}
        {project.issues !== 'off' && (!project.repo || !status.github) && (
          <div className="mt-3">
            <Notice tone="warning">{t('This needs the project’s repository and a GitHub token on the server.')}</Notice>
          </div>
        )}
      </Section>
      <Section title={t('What agents do with what comes in')}>
        <Choice
          name={t('What agents do with what comes in')}
          value={project.auto}
          onChange={(auto) => set({ auto })}
          options={[
            {
              id: 'off',
              title: t('Nothing'),
              about: t('It waits until you hand it over or write under it.'),
            },
            {
              id: 'discuss',
              title: t('They look into it'),
              about: t('They find out what is behind it and ask you which way to go. Then you decide.'),
            },
            {
              id: 'propose',
              title: t('They write the change'),
              about: t(
                'Every new idea and feedback becomes a change with requirements and tasks, which waits for your yes.',
              ),
            },
          ]}
        />
        {project.auto !== 'off' && status.ai && (
          <p className="mt-2 text-meta text-muted">
            {t(
              'The AI of the server: at most 24 runs a day, of up to 10 ideas each, and only on what trusted people wrote.',
            )}
          </p>
        )}
      </Section>
      <Section title={t('Your yes')}>
        <div className="grid grid-cols-1 gap-5">
          <Switch
            checked={!project.agentsAccept}
            onChange={(v) => set({ agentsAccept: !v })}
            label={t('New changes wait for a person’s yes')}
            description={
              project.agentsAccept
                ? t(
                    'Off: what agents propose goes straight into the pipeline, and an agent may build it. Everything stays on record, and you can stop or drop anything.',
                  )
                : t('Agents propose, you accept. Nothing is built before.')
            }
          />
          <Switch
            checked={project.starts}
            onChange={(starts) => set({ starts })}
            label={t('Agents begin what is accepted by themselves')}
            description={
              project.starts
                ? t('An agent that looks for work takes the first in line, one after the other.')
                : t('Off: they only take what you hand over with “Build it”, and what you ask them for.')
            }
          />
          <label className="grid gap-1.5 text-body">
            <span className="font-medium text-default">{t('How many changes agents build at the same time')}</span>
            <Select value={project.atOnce} onChange={(e) => set({ atOnce: Number(e.target.value) })}>
              <option value={0}>{t('As many as they like')}</option>
              {[1, 2, 3, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
          <Switch
            checked={project.agentsMerge}
            onChange={(agentsMerge) => set({ agentsMerge })}
            label={t('Agents merge what was accepted')}
            description={
              project.agentsMerge
                ? t(
                    'Once everything is done and the checks of the pull request pass. What fails they repair. You are asked only where you marked “I want to check the code”.',
                  )
                : t('Off: every pull request waits for you to read and merge it.')
            }
          />
          <label className="grid gap-1.5 text-body">
            <span className="font-medium text-default">{t('When the pull request of a change is merged')}</span>
            <Select
              value={project.afterMerge}
              onChange={(e) => set({ afterMerge: e.target.value as Project['afterMerge'] })}
            >
              <option value="shipped">{t('It is out: people have it at once')}</option>
              <option value="release">{t('It waits for the release')}</option>
              <option value="stay">{t('It stays in review, and a person moves it')}</option>
            </Select>
          </label>
        </div>
      </Section>
    </>
  )
}

function People() {
  const { project, status } = useHere()
  const base = `/projects/${project.slug}`
  const { data, error } = useData<Person[]>(base + '/people')
  const [role, setRole] = useState('editor')
  const [link, setLink] = useState('')
  const names: Record<string, string> = { admin: t('Runs it'), editor: t('Edits'), viewer: t('Reads') }
  return (
    <>
      <Section title={t('People')}>
        {!data && <Waiting error={error} />}
        <ul className="panel">
          {data?.map((p) => (
            <li key={p.id} className="flex min-h-12 items-center gap-3 border-b border-soft px-3 last:border-0">
              <Face name={p.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body">{p.name}</span>
                <span className="block truncate text-meta text-muted">{p.email}</span>
              </span>
              <Select
                aria-label={t('What {name} may do', { name: p.name })}
                className="w-auto"
                value={p.in}
                onChange={(e) => run(() => ask('PUT', `${base}/people/${p.id}`, { role: e.target.value }))}
              >
                {Object.entries(names).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
              {p.id !== status.me!.id && (
                <button
                  type="button"
                  className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm"
                  aria-label={t('Take {name} out', { name: p.name })}
                  onClick={() => run(() => ask('PUT', `${base}/people/${p.id}`, { role: '' }))}
                >
                  <Icon name="x" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('Invite someone')}>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label={t('What they may do')}
            className="w-auto"
            value={role}
            onChange={(e) => (setRole(e.target.value), setLink(''))}
          >
            {Object.entries(names).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <Button
            onClick={() =>
              run(async () => setLink((await ask<{ url: string }>('POST', base + '/invites', { role })).url))
            }
          >
            {t('Make a link')}
          </Button>
        </div>
        {link && <Secret value={link} hint={t('Send it to one person. It works once, for seven days.')} />}
      </Section>
    </>
  )
}

function Secret({ value, hint }: { value: string; hint: string }) {
  return (
    <div className="mt-3 rounded-card border border-accent bg-accent-soft/40 p-3">
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 font-mono text-meta wrap-anywhere select-all">{value}</code>
        <Button size="sm" onClick={() => copy(value)}>
          <Icon name="copy" />
          {t('Copy')}
        </Button>
      </div>
      <p className="mt-2 text-meta text-muted">{hint}</p>
    </div>
  )
}

const Code = ({ children }: { children: string }) => (
  <div className="flex items-start gap-2 rounded-control border border-soft bg-sunken p-3">
    <code className="min-w-0 flex-1 font-mono text-meta wrap-anywhere whitespace-pre-wrap select-all">{children}</code>
    <button
      type="button"
      className="ui-btn ui-btn--ghost ui-btn--icon ui-btn--sm -my-1"
      aria-label={t('Copy')}
      onClick={() => copy(children)}
    >
      <Icon name="copy" />
    </button>
  </div>
)

function How({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="panel group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-body font-medium text-strong">
        <Icon name="chevron-right" className="text-muted transition-transform group-open:rotate-90" />
        {title}
      </summary>
      <div className="grid grid-cols-1 gap-3 border-t border-soft p-3 text-body">{children}</div>
    </details>
  )
}

function Connect() {
  const { status, project } = useHere()
  const { data } = useData<Token[]>('/tokens')
  const [name, setName] = useState('')
  const [readOnly, setReadOnly] = useState(false)
  const [secret, setSecret] = useState('')
  const mcp = status.mcp!
  const host = mcp.replace(/\/mcp$/, '')
  return (
    <>
      <Section title={t('Connect an agent')}>
        <p className="mb-3 text-body text-muted">
          {t(
            'This is the address of Factory for agents. They sign in with your account and can do what you can, except say yes for you.',
          )}
        </p>
        <Code>{mcp}</Code>
        <div className="mt-3 grid gap-2">
          <How title={t('Claude: Projects, chat and the app')}>
            <p>
              {t(
                'In claude.ai open Settings, Connectors, Add custom connector. Paste the address, connect, and sign in here. Then turn it on in the project.',
              )}
            </p>
          </How>
          <How title="Claude Code">
            <Code>{`claude mcp add --transport http factory ${mcp}`}</Code>
            <p>{t('Then write /mcp in Claude Code and sign in.')}</p>
          </How>
          <How title="Codex">
            <Code>{`codex mcp add factory --url ${mcp}\ncodex mcp login factory`}</Code>
          </How>
          <How title={t('The otf command, for scripts and other agents')}>
            <Code>{`curl -fsSLo otf ${host}/cli/otf-linux-amd64 && chmod +x otf\necho "$TOKEN" | ./otf login ${host}\n./otf skill\n./otf ready`}</Code>
            <p>{t('Make a token below. For a Mac: otf-darwin-arm64.')}</p>
          </How>
        </div>
      </Section>
      <Section title={t('Put it to work')}>
        <p className="mb-3 text-body text-muted">
          {t(
            'Say this to an agent that is connected, or give it to a scheduled task. It finds in Factory what waits, in order, and the rules for it. Nothing else has to be set up.',
          )}
        </p>
        <Code>{theLine(project.slug)}</Code>
        <p className="mt-2 text-meta text-muted">
          <LastCheck />
        </p>
      </Section>
      <Section title={t('Tokens and connected apps')}>
        <form
          className="mb-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              setSecret((await ask<{ secret: string }>('POST', '/tokens', { name, readOnly })).secret)
              setName('')
            })
          }}
        >
          <Field
            className="min-w-48 flex-1"
            label={t('Name')}
            placeholder={t('CI, my laptop…')}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="py-2">
            <Switch checked={readOnly} onChange={setReadOnly} label={t('Only reads')} />
          </div>
          <Button type="submit">{t('Make a token')}</Button>
        </form>
        {secret && <Secret value={secret} hint={t('It is shown only now. Keep it where you need it.')} />}
        <ul className="panel mt-3 empty:hidden">
          {data?.map((k) => (
            <li key={k.id} className="flex min-h-11 items-center gap-3 border-b border-soft px-3 last:border-0">
              <Icon name={k.app ? 'bot' : 'key-round'} className="text-muted" />
              <span className="min-w-0 flex-1 truncate text-body">{k.name}</span>
              <span className="text-meta text-muted">
                {k.readOnly && `${t('Only reads')} · `}
                {k.used ? (
                  <>
                    {t('used')} <Ago at={k.used} />
                  </>
                ) : (
                  t('never used')
                )}
              </span>
              <Button size="sm" variant="danger" onClick={() => run(() => ask('DELETE', '/tokens/' + k.id))}>
                {t('End')}
              </Button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  )
}

interface Keys {
  github: { set: boolean; fixed: boolean }
  anthropic: { set: boolean; fixed: boolean }
  model: string
}

function Server() {
  const { status } = useHere()
  const { data, error } = useData<Keys>('/keys')
  if (!data) return <Waiting error={error} />
  return (
    <>
      <Key
        id="github"
        title={t('GitHub token')}
        state={data.github}
        placeholder="github_pat_…"
        about={t(
          'Makes issues, follows pull requests and reads private repositories. Make a fine-grained token for your repositories with Contents and Pull requests to read, and Issues to read and write.',
        )}
      />
      <details className="group" open={data.anthropic.set}>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-body text-muted hover:text-default">
          <Icon name="chevron-right" size="xs" className="transition-transform group-open:rotate-90" />
          {t('An AI inside Factory, if you ever want one')}
        </summary>
        <div className="mt-4 grid gap-6">
          <Key
            id="anthropic"
            title={t('Anthropic key')}
            state={data.anthropic}
            placeholder="sk-ant-…"
            about={t(
              'Optional. With it the AI inside Factory turns ideas into requirements at the press of a button; it costs what Anthropic asks for the tokens. Without it, your own agents do the same through MCP.',
            )}
          />
          <form
            className="flex items-end gap-2"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault()
              void run(() => ask('PUT', '/keys', Object.fromEntries(new FormData(e.currentTarget))), t('Saved.'))
            }}
          >
            <Field
              className="flex-1"
              name="model"
              label={t('Model')}
              defaultValue={data.model}
              hint={t(
                'Claude Opus 5.6 needs an organization that keeps data for 30 days. Without that, use claude-opus-5-5.',
              )}
            />
            <Button type="submit" className="mb-6">
              {t('Save')}
            </Button>
          </form>
        </div>
      </details>
      <p className="text-meta text-muted">OpenTodo Factory {status.version}</p>
    </>
  )
}

function Key({
  id,
  title,
  about,
  state,
  placeholder,
}: {
  id: 'github' | 'anthropic'
  title: string
  about: string
  state: Keys['github']
  placeholder: string
}) {
  const [value, setValue] = useState('')
  const save = (v: string) => run(() => ask('PUT', '/keys', { [id]: v }), t('Saved.')).then(() => setValue(''))
  return (
    <Section title={title}>
      <p className="mb-3 text-body text-muted">{about}</p>
      {state.fixed ? (
        <Notice tone="success">{t('Set by the server’s environment.')}</Notice>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void save(value.trim())
          }}
        >
          <input
            type="password"
            autoComplete="off"
            aria-label={title}
            className="ui-input min-w-0 flex-1"
            placeholder={state.set ? t('Set. Paste another to change it.') : placeholder}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button type="submit" disabled={!value.trim()}>
            {t('Save')}
          </Button>
          {state.set && (
            <Button variant="danger" onClick={() => save('')}>
              {t('Remove')}
            </Button>
          )}
        </form>
      )}
    </Section>
  )
}

function Account() {
  const { status } = useHere()
  const [mode, setMode] = useState(() => localStorage.getItem('otf.mode') ?? 'system')
  const look = (next: string) => {
    setMode(next)
    if (next === 'system') {
      localStorage.removeItem('otf.mode')
      document.documentElement.removeAttribute('data-theme')
    } else {
      localStorage.setItem('otf.mode', next)
      document.documentElement.setAttribute('data-theme', next)
    }
  }
  if (!status.me) return <Empty icon="lock" title="" />
  return (
    <>
      <Section title={status.me.name}>
        <p className="text-body text-muted">{status.me.email}</p>
      </Section>
      <Section title={t('Look')}>
        <SegmentedControl
          label={t('Look')}
          value={mode}
          onChange={look}
          options={[
            { id: 'system', label: t('As the system') },
            { id: 'light', label: t('Light'), icon: 'sun' },
            { id: 'dark', label: t('Dark'), icon: 'moon' },
          ]}
        />
      </Section>
      <Section title={t('Language')}>
        <SegmentedControl
          label={t('Language')}
          value={lang}
          onChange={setLang}
          options={[
            { id: 'en', label: 'English' },
            { id: 'it', label: 'Italiano' },
          ]}
        />
      </Section>
      <Section title={t('Password')}>
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault()
            const form = e.currentTarget
            void run(async () => {
              await ask('POST', '/password', Object.fromEntries(new FormData(form)))
              form.reset()
              refresh()
            }, t('Changed. Your other devices are signed out.'))
          }}
        >
          <Field label={t('The one you have')} name="old" type="password" autoComplete="current-password" required />
          <Field
            label={t('The new one')}
            name="new"
            type="password"
            autoComplete="new-password"
            minLength={10}
            required
            hint={t('At least 10 characters.')}
          />
          <Button type="submit" className="justify-self-start">
            {t('Change it')}
          </Button>
        </form>
      </Section>
    </>
  )
}
