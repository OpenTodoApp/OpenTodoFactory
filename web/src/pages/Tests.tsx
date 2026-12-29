import { useState } from 'react'
import { useData, type Test, type TestState } from '../api'
import { t } from '../i18n'
import { Empty, Fold, Num, Page, ProductTabs, TEST, useHere, Waiting } from '../parts'
import { once, TestList } from './FeaturePage'

const STATES: TestState[] = ['failing', 'planned', 'written', 'passing']

export default function TestsPage() {
  const { project } = useHere()
  const { data, error } = useData<Test[]>(`/projects/${project.slug}/tests`)
  const [state, setState] = useState<TestState>('')
  const shown = data?.filter((x) => !state || x.state === state) ?? []
  const features = [...new Set(shown.map((x) => x.feature))]
  return (
    <Page title={t('Features')}>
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
        <div className="mb-4 flex flex-wrap gap-2">
          {STATES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={state === s}
              onClick={() => setState(state === s ? '' : s)}
              className={`ui-btn ui-btn--secondary ui-btn--md ${state === s ? 'border-(--ot-accent-text)!' : ''}`}
            >
              <span aria-hidden="true" className={`size-2.5 rounded-full ${TEST[s].dot}`} />
              {t(TEST[s].name)}
              <Num n={once(data.filter((x) => x.state === s)).length} />
            </button>
          ))}
        </div>
      )}
      <div className={features.length ? 'panel overflow-hidden' : ''}>
        {features.map((f) => (
          <Fold key={f} open={features.length < 4} title={f}>
            <TestList tests={shown.filter((x) => x.feature === f)} />
          </Fold>
        ))}
      </div>
    </Page>
  )
}
