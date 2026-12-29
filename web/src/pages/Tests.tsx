import { useState } from 'react'
import { useData, type Test, type TestState } from '../api'
import { t } from '../i18n'
import { Empty, Fold, Page, ProductTabs, TEST, useHere, Waiting } from '../parts'
import { TestList } from './FeaturePage'

const STATES: TestState[] = ['failing', 'planned', 'written', 'passing']

export default function TestsPage() {
  const { project } = useHere()
  const { data, error } = useData<Test[]>(`/projects/${project.slug}/tests`)
  const [state, setState] = useState<TestState>('')
  const shown = data?.filter((x) => !state || x.state === state) ?? []
  const features = [...new Set(shown.map((x) => x.feature))]
  return (
    <Page title={t('Product')}>
      <ProductTabs at="tests" />
      {!data && <Waiting error={error} />}
      {data && !data.length && (
        <Empty icon="shield-check" title={t('No test is known yet')}>
          {t(
            'A test says which requirement and which scenario it checks. Agents plan them with a change and report how they stand while they build.',
          )}
        </Empty>
      )}
      {!!data?.length && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={state === s}
              onClick={() => setState(state === s ? '' : s)}
              className={`rounded-card border p-3 text-start hover:border-strong ${state === s ? 'border-accent bg-accent-soft' : 'border-default bg-surface'}`}
            >
              <span className="flex items-center gap-2 text-h1 text-strong tabular-nums">
                <span aria-hidden="true" className={`size-3 rounded-full ${TEST[s].dot}`} />
                {data.filter((x) => x.state === s).length}
              </span>
              <span className="text-meta text-muted">{t(TEST[s].name)}</span>
            </button>
          ))}
        </div>
      )}
      <div>
        {features.map((f) => (
          <Fold key={f} open={features.length < 4} title={f}>
            <TestList tests={shown.filter((x) => x.feature === f)} />
          </Fold>
        ))}
      </div>
    </Page>
  )
}
