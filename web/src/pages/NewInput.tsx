// A new idea or feedback, on a page of its own: its words with pictures in them, and beside them what it belongs to. What
// is not added yet is kept on this device.
import { useEffect, useRef, useState } from 'react'
import { ask, refresh } from '../api'
import { Over, pictures, sendPicture, useDrop } from '../Drop'
import { Editor, ModeSwitch, useMode, type Handle } from '../Editor'
import { useEntries } from '../entries'
import { useFacts, type About } from '../Facts'
import { t } from '../i18n'
import { Page, run, useHere } from '../parts'
import { go, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { SegmentedControl } from '../ui/SegmentedControl'

interface Draft extends About {
  kind: 'idea' | 'feedback'
  title: string
  body: string
}

export default function NewInputPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const feature = query.get('feature') ?? ''
  const key = `otf.draft.${project.slug}.input.${feature}`
  const first: Draft = {
    kind: query.get('kind') === 'feedback' ? 'feedback' : 'idea',
    title: '',
    body: '',
    feature,
    tags: [],
    refs: [],
    links: [],
  }
  const [kept] = useState<Draft | undefined>(() => {
    try {
      return { ...first, ...(JSON.parse(localStorage.getItem(key) ?? '') as Draft) }
    } catch {
      return undefined
    }
  })
  const [d, setD] = useState(kept ?? first)
  const [round, setRound] = useState(0) // draws the fields again after everything was taken back
  const [mode, setMode] = useMode()
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(0)
  const handle = useRef<Handle>(null)
  const entries = useEntries()
  const set = (more: Partial<Draft>) => setD((old) => ({ ...old, ...more }))
  const { facts, dialog } = useFacts(d, set, d.kind)

  const begun = !!(d.title.trim() || d.body.trim() || d.tags.length || d.refs.length || d.links.length)
  const saved = useRef(false)
  useEffect(() => {
    if (saved.current) return
    if (begun) localStorage.setItem(key, JSON.stringify(d))
    else localStorage.removeItem(key)
  }, [d, begun, key])

  const take = async (files: File[]) => {
    setSending((n) => n + 1)
    await run(async () => {
      const all: number[] = []
      try {
        for (const f of pictures(files)) all.push(await sendPicture(project.slug, f))
      } finally {
        // Those that arrived stand in the text, also when one after them did not.
        if (all.length) handle.current?.show(all)
      }
    })
    setSending((n) => n - 1)
  }
  const over = useDrop((files) => void take(files), edit)

  const text = [d.title.trim(), d.body.trim()].filter(Boolean).join('\n\n')
  const ready = !!text.replace(/!\[\]\(image:\d+\)/g, '').trim() && !busy && !sending
  const save = async () => {
    if (!ready) return
    setBusy(true)
    const { kind, feature, tags, refs, links } = d
    const got = await run(() =>
      ask<{ ref: string }>('POST', `/projects/${project.slug}/inputs`, { kind, text, feature, tags, refs, links }),
    )
    setBusy(false)
    if (!got) return
    saved.current = true
    localStorage.removeItem(key)
    refresh()
    go(`/${project.slug}/inbox/${got.ref}`, true)
  }
  const list = d.kind === 'feedback' ? 'feedback' : 'inbox'
  const leave = () => {
    saved.current = true
    localStorage.removeItem(key)
    go(`/${project.slug}/${list}`)
  }
  const name = d.kind === 'feedback' ? t('New feedback') : t('New idea')
  return (
    <Page
      title={name}
      crumbs={[{ name: d.kind === 'feedback' ? t('Feedback') : t('Ideas'), href: `/${project.slug}/${list}` }]}
      head={
        <header className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-h1 font-semibold text-strong">{name}</h1>
          <SegmentedControl
            label={t('What it is')}
            value={d.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { id: 'idea', label: t('Idea') },
              { id: 'feedback', label: t('Feedback') },
            ]}
          />
        </header>
      }
    >
      <Over n={over} where={t('Goes into the text.')} />
      <div
        className="grid grid-cols-1 items-start gap-x-6 gap-y-8 lg:grid-cols-[minmax(0,1fr)_18rem]"
        onKeyDownCapture={(e) => {
          if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
          e.preventDefault()
          e.stopPropagation()
          void save()
        }}
      >
        <div className="grid min-w-0 grid-cols-1 gap-4">
          {kept && begun && round === 0 && (
            <Notice
              action={
                <Button size="sm" onClick={() => (setD(first), setRound(1))}>
                  {t('Start afresh')}
                </Button>
              }
            >
              {t('What you had not saved is back.')}
            </Notice>
          )}
          <input
            key={'title' + round}
            autoFocus
            className="ui-input h-11 text-title font-semibold"
            aria-label={t('Title')}
            placeholder={t('Title')}
            value={d.title}
            onChange={(e) => set({ title: e.target.value })}
          />
          <Editor
            key={round}
            label={t('In your own words')}
            hint={t('As rough as you like: it is turned into requirements later, and what you wrote stays with them.')}
            mode={mode}
            value={d.body}
            onChange={(body) => set({ body })}
            extras={{
              handle,
              entries,
              onPictures: (files) => void take(files),
              onEntry: (ref) => setD((old) => ({ ...old, refs: [...new Set([...old.refs, ref])] })),
              end: <ModeSwitch mode={mode} set={setMode} />,
              foot: (
                <>
                  <Icon name="upload" size="xs" />
                  <span role="status">
                    {sending > 0
                      ? t('The picture is being sent…')
                      : mode === 'visual'
                        ? t('Paste or drop pictures into the text. Type # to link an entry.')
                        : t('Paste or drop pictures into the text.')}
                  </span>
                </>
              ),
            }}
          />
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
            <p className="min-w-48 flex-1 text-meta max-sm:basis-full text-muted">
              {t('Kept on this device until you add it.')}
            </p>
            <Button variant="ghost" onClick={leave}>
              {begun ? t('Discard') : t('Cancel')}
            </Button>
            <Button variant="primary" disabled={!ready} onClick={() => void save()}>
              {d.kind === 'feedback' ? t('Add feedback') : t('Add idea')}
            </Button>
          </div>
        </div>
        <div>
          {facts.map((f) => (
            <section key={f.name} className="border-t border-soft py-3 first:border-0 lg:first:pt-0">
              <div className="flex min-h-7 items-center">
                <h2 className="flex-1 text-meta font-semibold text-muted">{f.name}</h2>
                {f.action}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-body empty:hidden">{f.value}</div>
            </section>
          ))}
        </div>
      </div>
      {dialog}
    </Page>
  )
}
