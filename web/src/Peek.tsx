// Another change or idea, looked at beside the page one is on: a link leads here first, and from here to its own page.
import { useState, type MouseEvent, type ReactNode } from 'react'
import { useData, type FullChange, type Input } from './api'
import { Noticed } from './Behaviour'
import { t } from './i18n'
import { Head, Label, signOf, Standing, State, useAreas } from './List'
import { inline, Markdown } from './md'
import { Dialog, useHere, Waiting } from './parts'
import { plain } from './plain'
import { Link } from './router'
import { Said } from './Trace'
import { Icon } from './ui/Icon'

/** Links to other changes and ideas inside it open beside the page. */
export function Peeking({ here, children }: { here: string; children: ReactNode }) {
  const { project } = useHere()
  const [at, setAt] = useState<string>()
  const [last, setLast] = useState(here)
  if (last !== here) {
    setLast(here)
    setAt(undefined)
  }
  const click = (e: MouseEvent) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const link = (e.target as Element).closest('a')
    const [, slug, kind, ref, more] = link?.getAttribute('href')?.split(/[/?]/) ?? []
    // The bar goes where it says: what it leads to is answered there. Its clicks come up here through React.
    if (
      !link ||
      link.dataset.whole ||
      link.closest('[data-bar]') ||
      slug !== project.slug ||
      (kind !== 'changes' && kind !== 'inbox')
    )
      return
    if (!ref || more || ref === here) return
    e.preventDefault()
    e.stopPropagation()
    setAt(`${kind}/${ref}`)
  }
  return (
    <div onClickCapture={click}>
      {children}
      {at && (
        <Dialog
          side
          title={at.split('/')[1]}
          onClose={() => setAt(undefined)}
          footer={
            <Link href={`/${project.slug}/${at}`} data-whole="1" className="ui-btn ui-btn--primary ui-btn--md">
              {t('Open its page')}
              <Icon name="arrow-right" />
            </Link>
          }
        >
          {at.startsWith('changes/') ? (
            <OneChange key={at} name={at.slice(8)} />
          ) : (
            <OneInput key={at} name={at.slice(6)} />
          )}
        </Dialog>
      )}
    </div>
  )
}

function OneChange({ name }: { name: string }) {
  const { project } = useHere()
  const { data: c, error } = useData<FullChange>(`/projects/${project.slug}/changes/${name}`)
  const areas = useAreas()
  const [noticed, setNoticed] = useState(false)
  if (!c) return <Waiting error={error} />
  const s = signOf(c)
  return (
    <div className="grid gap-5">
      <Head title={c.title} number={c.ref} state={<State name={t(s.name)} icon={s.icon} hue={s.hue} />}>
        <span>
          <Standing of={c} />
        </span>
        {areas(c.features).map((a) => (
          <Label key={a}>{a}</Label>
        ))}
      </Head>
      {(c.summary || c.gist) && <p className="text-prose text-strong">{inline(c.summary || c.gist, true)}</p>}
      <Noticed c={c} open={noticed} toggle={() => setNoticed(!noticed)} />
      {c.summary && c.why.trim() && (
        <section>
          <h3 className="mb-2 text-h3 text-strong">{t('Why it came up')}</h3>
          <Markdown small airy>
            {c.why.replace(/^### What changes\n/m, '')}
          </Markdown>
        </section>
      )}
    </div>
  )
}

function OneInput({ name }: { name: string }) {
  const { project } = useHere()
  const { data, error } = useData<Input[]>(`/projects/${project.slug}/inputs`)
  const i = data?.find((x) => x.ref === name)
  if (!i) return <Waiting error={error} />
  return (
    <div className="grid gap-4">
      <h3 className="text-h2 text-strong">{plain(i.text).title}</h3>
      <Said input={i} />
      {i.outcome && <p className="text-body text-muted">{i.outcome}</p>}
    </div>
  )
}
