import { useState } from 'react'
import { ask, useData, type Feature } from '../api'
import { Bar, Stands } from '../Bar'
import { many, t } from '../i18n'
import { Box, Label } from '../List'
import { inline } from '../md'
import { Dialog, Empty, Menu, Page, ProductTabs, run, TextArea, useHere, Waiting } from '../parts'
import { go, Link, usePlace } from '../router'
import { Button } from '../ui/Button'
import { type Hue } from '../ui/Chip'
import { Field } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { JobPanel, NoKey, useJob } from './Inbox'

export const FEATURE: Record<Feature['state'], { name: string; hue: Hue }> = {
  built: { name: 'Built', hue: 'green' },
  changing: { name: 'Changing', hue: 'orange' },
  planned: { name: 'Planned', hue: 'blue' },
}

export function TestsOf({ tests }: { tests: Record<string, number> }) {
  const all = Object.values(tests).reduce((a, b) => a + b, 0)
  if (!all) return null
  return (
    <span
      className={`inline-flex items-center gap-1 text-meta tabular-nums ${tests.failing ? 'text-danger' : 'text-muted'}`}
      data-tip={t('{passing} of {all} tests pass', { passing: tests.passing ?? 0, all })}
    >
      <Icon name="shield-check" size="xs" />
      {tests.passing ?? 0}/{all}
    </span>
  )
}

export default function FeaturesPage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const area = query.get('area')
  const { data, error } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const job = useJob()
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string>()
  const words = filter.toLowerCase()
  const base = `/${project.slug}/features`
  const areas = [...new Set(data?.map((f) => f.area))].sort((a, b) =>
    a === '' ? 1 : b === '' ? -1 : a.localeCompare(b),
  )
  const loose = data?.filter((f) => !f.area).length ?? 0
  const list = !!words || area !== null || areas.length < 2
  const shown = data?.filter((f) =>
    words ? (f.title + ' ' + f.slug + ' ' + f.purpose).toLowerCase().includes(words) : area === null || f.area === area,
  )
  const name = (a: string) => a || t('Everything else')
  const all = areas.filter(Boolean)
  const move = (to: string, slugs: string[]) =>
    run(() => ask('POST', `/projects/${project.slug}/arrange`, { [to]: slugs }))
  return (
    <Page
      title={area === null ? t('Features') : name(area)}
      crumbs={area === null ? undefined : [{ name: t('Features'), href: base }]}
      tools={
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('Find a feature')}
          aria-label={t('Find a feature')}
          className="ui-input w-52 max-sm:w-full"
        />
      }
    >
      {area === null && <ProductTabs at="features" />}
      <JobPanel job={job} />
      {!data && <Waiting error={error} />}
      {data && !shown!.length && (
        <Empty icon="layers" title={data.length ? t('Nothing fits the filter') : t('No feature yet')}>
          {!data.length && t('Add one, or read them in from a repository in the settings.')}
        </Empty>
      )}
      {edit && area === null && !words && loose > 12 && (
        <div className="panel mb-4 flex flex-wrap items-center gap-4 px-4 py-2.5 text-body">
          <span className="min-w-48 flex-1">
            {many('{n} feature is in no area|{n} features are in no area', loose)}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={job.running}
            onClick={() =>
              job.start(
                'arrange',
                [],
                t(
                  'In the OpenTodo Factory project “{project}”, read project_map and list the features under 6 to 12 areas a user would name, with arrange.',
                  { project: project.slug },
                ),
              )
            }
          >
            <Icon name="sparkles" />
            {t('Arrange them by area')}
          </Button>
        </div>
      )}
      {!list && (
        <Box title={t('Areas')} count={areas.length}>
          {areas.map((a) => {
            const of = data!.filter((f) => f.area === a)
            const n = of.filter((f) => f.state !== 'built').length
            return (
              <li key={a} className="border-t border-soft first:border-0">
                <Link
                  href={`${base}?area=${encodeURIComponent(a)}`}
                  className="flex items-start gap-2.5 px-4 py-2 hover:bg-hover"
                >
                  <Icon name="folder" className="mt-[3px] text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-strong">{name(a)}</span>
                    <span className="line-clamp-1 text-meta text-muted">{of.map((f) => f.title).join(', ')}</span>
                  </span>
                  <span className="shrink-0 pt-px text-end text-meta text-muted tabular-nums">
                    {many('One feature|{n} features', of.length)}
                    {n > 0 && <span className="block">{many('One is changing|{n} are changing', n)}</span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </Box>
      )}
      {list && !!shown?.length && (
        <Box title={t('Features')} count={shown.length}>
          {shown.map((f) => (
            <li
              key={f.slug}
              className="flex items-start gap-2.5 border-t border-soft px-4 py-2 first:border-0 hover:bg-hover"
            >
              <Icon name="layers" className="mt-[3px] text-muted" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-1.5">
                  <Link
                    href={`${base}/${f.slug}`}
                    className="text-body font-semibold text-strong wrap-anywhere hover:text-accent"
                  >
                    {f.title}
                  </Link>
                  {f.state !== 'built' && <Label hue={FEATURE[f.state].hue}>{t(FEATURE[f.state].name)}</Label>}
                </p>
                <p className="line-clamp-1 text-meta text-muted">{inline(f.purpose)}</p>
              </div>
              <span className="pt-px">
                <TestsOf tests={f.tests} />
              </span>
              {edit && all.length > 0 && (
                <Menu
                  label={t('Area')}
                  items={all.map((a) => ({ name: a, on: a === f.area, do: () => void move(a, [f.slug]) }))}
                >
                  <Icon name="ellipsis" />
                </Menu>
              )}
            </li>
          ))}
        </Box>
      )}
      {edit && (
        <Bar
          state={
            !!shown?.length && (
              <Stands icon="layers" hue="green">
                {many('One feature|{n} features', shown.length)}
              </Stands>
            )
          }
          menu={[!!area && { name: t('Rename the area'), icon: 'pencil', do: () => setRenaming(area) }]}
        >
          <Button size="lg" variant="primary" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('New feature')}
          </Button>
        </Bar>
      )}
      {adding && <NewFeature areas={all} at={area ?? ''} onClose={() => setAdding(false)} />}
      {renaming !== undefined && (
        <Dialog
          title={t('Rename the area')}
          onClose={() => setRenaming(undefined)}
          footer={
            <Button
              variant="primary"
              disabled={!renaming.trim()}
              onClick={async () => {
                await move(
                  renaming.trim(),
                  data!.filter((f) => f.area === area).map((f) => f.slug),
                )
                setRenaming(undefined)
                go(`${base}?area=${encodeURIComponent(renaming.trim())}`, true)
              }}
            >
              {t('Save')}
            </Button>
          }
        >
          <Field label={t('Name')} data-focus value={renaming} onChange={(e) => setRenaming(e.target.value)} />
        </Dialog>
      )}
      {job.told && <NoKey prompt={job.told} onClose={job.close} />}
    </Page>
  )
}

function NewFeature({ areas, at, onClose }: { areas: string[]; at: string; onClose: () => void }) {
  const { project } = useHere()
  const [title, setTitle] = useState('')
  const [purpose, setPurpose] = useState('')
  const [area, setArea] = useState(at)
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return (
    <Dialog
      title={t('New feature')}
      onClose={onClose}
      footer={
        <Button
          variant="primary"
          disabled={!slug || !purpose.trim()}
          onClick={async () => {
            if (
              await run(() =>
                ask('POST', `/projects/${project.slug}/propose`, { features: [{ slug, title, purpose, area }] }),
              )
            )
              go(`/${project.slug}/features/${slug}`)
          }}
        >
          {t('Add')}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Field label={t('Title')} data-focus value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea
          label={t('What it is for')}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          hint={t('In one or two sentences. Its requirements come next, with a change.')}
        />
        <Field
          label={t('Area')}
          list="areas"
          value={area}
          onChange={(e) => setArea(e.target.value)}
          hint={t('The part of the product it is listed under.')}
        />
        <datalist id="areas">
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </div>
    </Dialog>
  )
}
