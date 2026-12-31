import { useState } from 'react'
import { ask, useData, type Doc, type Feature } from '../api'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { Markdown } from '../md'
import { Ago, Confirm, copy, Dialog, Empty, Fold, Page, run, TextArea, useHere, Waiting } from '../parts'
import { go, Link } from '../router'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Icon } from '../ui/Icon'

export default function DocsPage({ slug }: { slug?: string }) {
  const { project, edit } = useHere()
  const base = `/projects/${project.slug}/docs`
  const { data, error } = useData<Doc[]>(base)
  const { data: features } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const one = useData<Doc>(slug ? `${base}/${encodeURIComponent(slug)}` : null)
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<Doc>()
  const [deleting, setDeleting] = useState(false)
  const words = filter.toLowerCase()
  const shown = data?.filter((d) => !words || (d.title + ' ' + d.section).toLowerCase().includes(words)) ?? []
  const sections = [...new Set(shown.map((d) => d.section))]
  const d = one.data
  const exported = (kind: string) => location.assign(`/api/v1/projects/${project.slug}/export?kind=${kind}`)
  return (
    <Page
      title={d?.title ?? t('Docs')}
      crumbs={slug ? [{ name: t('Docs'), href: `/${project.slug}/docs` }] : undefined}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label={t('Pages')}
          className={`${slug ? 'max-lg:hidden' : ''} min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto`}
        >
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('Filter')}
            aria-label={t('Filter')}
            className="ui-input mb-4"
          />
          {!data && <Waiting error={error} />}
          {sections.map((s) => (
            <details key={s} open={!!words || sections.length < 5 || s === d?.section} className="group">
              <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 text-meta font-semibold text-muted">
                <Icon name="chevron-right" size="xs" className="transition-transform group-open:rotate-90" />
                <span className="truncate">{s || t('Pages')}</span>
                <span className="ms-auto font-normal tabular-nums">{shown.filter((x) => x.section === s).length}</span>
              </summary>
              <ul className="mb-2">
                {shown
                  .filter((x) => x.section === s)
                  .map((x) => (
                    <li key={x.slug}>
                      <Link
                        href={`/${project.slug}/docs/${x.slug}`}
                        aria-current={x.slug === slug ? 'page' : undefined}
                        className={`block truncate rounded-control px-2 py-1 text-body ${x.slug === slug ? 'bg-selected font-medium text-strong' : 'hover:bg-hover'}`}
                      >
                        {x.title}
                      </Link>
                    </li>
                  ))}
              </ul>
            </details>
          ))}
        </nav>
        {slug ? (
          d ? (
            <article className="max-w-3xl min-w-0 text-prose">
              <p className="mb-4 flex flex-wrap gap-x-3 text-meta text-muted empty:hidden">
                {d.origin && <span className="font-mono text-hint">{d.origin}</span>}
                {d.features.map((f) => (
                  <Link key={f} href={`/${project.slug}/features/${f}`} className="text-accent hover:underline">
                    {f}
                  </Link>
                ))}
              </p>
              <Markdown>{d.body ?? ''}</Markdown>
            </article>
          ) : (
            <Waiting error={one.error} />
          )
        ) : (
          <div className="min-w-0">
            {data && !data.length && !features?.some((f) => f.built) ? (
              <Empty icon="book-open" title={t('No page yet')}>
                {t(
                  'How the product works, for people. Write pages here, read them in from the docs folder of a repository, or let an agent write them.',
                )}
              </Empty>
            ) : (
              <>
                <h2 className="mb-4 text-title text-strong">{t('How each feature works')}</h2>
                <div className="panel overflow-hidden">
                  {[...new Set(features?.filter((f) => f.built).map((f) => f.area))].map((area) => (
                    <Fold key={area} title={area || t('Everything else')}>
                      <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                        {features
                          ?.filter((f) => f.built && f.area === area)
                          .map((f) => (
                            <li key={f.slug}>
                              <Link
                                href={`/${project.slug}/features/${f.slug}?tab=doc`}
                                className="block truncate rounded-control px-2 py-1.5 text-body hover:bg-hover"
                              >
                                {f.title}
                              </Link>
                            </li>
                          ))}
                      </ul>
                    </Fold>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <Bar
        state={
          d ? (
            <Stands icon="book-open" hue="blue">
              {t('Updated')} <Ago at={d.updated} />
            </Stands>
          ) : (
            !!data?.length &&
            !slug && (
              <Stands icon="book-open" hue="blue">
                {many('One page|{n} pages', data.length)}
              </Stands>
            )
          )
        }
        menu={[
          !!d && { name: t('Copy as Markdown'), icon: 'copy', do: () => void copy(`# ${d.title}\n\n${d.body}`) },
          { name: t('Export the documentation'), icon: 'book-open', do: () => exported('docs') },
          { name: t('Export as OpenSpec folders'), icon: 'folder', do: () => exported('openspec') },
          { name: t('Export everything, as Markdown'), icon: 'download', do: () => exported('all') },
          edit && !!d && { name: t('Delete'), icon: 'trash-2', danger: true, do: () => setDeleting(true) },
        ]}
      >
        {edit && d && (
          <Button size="lg" variant="primary" onClick={() => setEditing(d)}>
            <Icon name="notebook-pen" />
            {t('Edit')}
          </Button>
        )}
        {edit && !slug && (
          <Button
            size="lg"
            variant="primary"
            onClick={() => setEditing({ slug: '', title: '', section: '', body: '', features: [], updated: 0 })}
          >
            <Icon name="plus" />
            {t('New page')}
          </Button>
        )}
      </Bar>
      {editing && <EditDoc doc={editing} onClose={() => setEditing(undefined)} />}
      {deleting && d && (
        <Confirm
          title={t('Delete “{name}”?', { name: d.title })}
          yes={t('Delete')}
          onClose={() => setDeleting(false)}
          onYes={async () => {
            await run(() => ask('DELETE', `${base}/${d.slug}`))
            go(`/${project.slug}/docs`)
          }}
        >
          {t('This cannot be undone.')}
        </Confirm>
      )}
    </Page>
  )
}

function EditDoc({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const { project } = useHere()
  const [d, setD] = useState(doc)
  const slug =
    doc.slug ||
    d.title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  return (
    <Dialog
      wide
      title={doc.slug ? t('Edit the page') : t('New page')}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          disabled={!slug}
          onClick={() =>
            run(async () => {
              await ask('PUT', `/projects/${project.slug}/docs/${slug}`, {
                title: d.title,
                section: d.section,
                body: d.body,
                features: d.features,
                origin: d.origin,
              })
              onClose()
              go(`/${project.slug}/docs/${slug}`)
            }, t('Saved.'))
          }
        >
          {t('Save')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Field label={t('Title')} data-focus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        <Field label={t('Section')} value={d.section} onChange={(e) => setD({ ...d, section: e.target.value })} />
        <TextArea
          label={t('Text')}
          rows={18}
          value={d.body}
          onChange={(e) => setD({ ...d, body: e.target.value })}
          hint="Markdown"
        />
      </div>
    </Dialog>
  )
}
