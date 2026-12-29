import { useState } from 'react'
import { ask, useData, type Feature } from '../api'
import { many, t } from '../i18n'
import { Dialog, Empty, Page, run, TextArea, useHere, Waiting } from '../parts'
import { go, Link } from '../router'
import { Button } from '../ui/Button'
import { Chip, type Hue } from '../ui/Chip'
import { Field } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { Select } from '../ui/Select'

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
  const { data, error } = useData<Feature[]>(`/projects/${project.slug}/features`)
  const [filter, setFilter] = useState('')
  const [state, setState] = useState('')
  const [adding, setAdding] = useState(false)
  const words = filter.toLowerCase()
  const shown = data?.filter(
    (f) =>
      (!state || f.state === state) &&
      (!words || (f.title + ' ' + f.slug + ' ' + f.purpose + ' ' + f.area).toLowerCase().includes(words)),
  )
  const areas = [...new Set(shown?.map((f) => f.area))].sort((a, b) =>
    a === '' ? 1 : b === '' ? -1 : a.localeCompare(b),
  )
  return (
    <Page
      title={t('Features')}
      actions={
        <>
          <Select
            aria-label={t('State')}
            value={state}
            onChange={(e) => setState(e.target.value)}
            className="h-8 w-auto py-1"
          >
            <option value="">{t('All')}</option>
            {Object.entries(FEATURE).map(([id, f]) => (
              <option key={id} value={id}>
                {t(f.name)}
              </option>
            ))}
          </Select>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('Filter')}
            aria-label={t('Filter')}
            className="ui-input h-8 w-36 py-1"
          />
          {edit && (
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              {t('New feature')}
            </Button>
          )}
        </>
      }
    >
      {!data && <Waiting error={error} />}
      {data && !shown!.length && (
        <Empty icon="layers" title={data.length ? t('Nothing fits the filter') : t('No feature yet')}>
          {!data.length &&
            t(
              'A feature is something the product does, with the requirements that say exactly how. Add one, or read them in from a repository in the settings.',
            )}
        </Empty>
      )}
      <div className="grid grid-cols-1 gap-6">
        {areas.map((area) => {
          const all = shown!.filter((f) => f.area === area)
          return (
            <section key={area}>
              {(areas.length > 1 || area) && (
                <h2 className="mb-1 flex gap-2 px-2 text-h3 text-strong">
                  {area || t('Everything else')}{' '}
                  <span className="text-meta font-normal text-muted tabular-nums">{all.length}</span>
                </h2>
              )}
              <ul className="rounded-card border border-default bg-surface">
                {all.map((f) => (
                  <li key={f.slug} className="border-b border-soft last:border-0">
                    <Link
                      href={`/${project.slug}/features/${f.slug}`}
                      className="flex min-h-12 items-center gap-3 px-3 py-1.5 hover:bg-hover"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-medium text-strong">{f.title}</span>
                        <span className="block truncate text-meta text-muted">{f.purpose}</span>
                      </span>
                      <TestsOf tests={f.tests} />
                      {f.feedback > 0 && (
                        <span
                          className="inline-flex items-center gap-1 text-meta text-muted"
                          data-tip={t('Feedback to deal with')}
                        >
                          <Icon name="message-square" size="xs" />
                          {f.feedback}
                        </span>
                      )}
                      <span className="hidden w-28 text-end text-meta text-muted tabular-nums sm:block">
                        {many('{n} requirement|{n} requirements', f.built)}
                      </span>
                      <span className="flex w-28 justify-end whitespace-nowrap">
                        <Chip hue={FEATURE[f.state].hue}>{t(FEATURE[f.state].name)}</Chip>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {adding && (
        <NewFeature areas={[...new Set(data?.map((f) => f.area).filter(Boolean))]} onClose={() => setAdding(false)} />
      )}
    </Page>
  )
}

function NewFeature({ areas, onClose }: { areas: string[]; onClose: () => void }) {
  const { project } = useHere()
  const [title, setTitle] = useState('')
  const [purpose, setPurpose] = useState('')
  const [area, setArea] = useState('')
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
