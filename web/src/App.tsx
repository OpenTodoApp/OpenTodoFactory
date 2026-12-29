import { Suspense, useEffect } from 'react'
import { forget, useData, useLive, type Status } from './api'
import { Gate } from './Gate'
import { t } from './i18n'
import { Fence, Outline, page } from './Late'
import { HereContext, Messages, Waiting } from './parts'
import { go, usePlace } from './router'
import { Shell } from './Shell'
import { FirstProject } from './pages/FirstProject'
import { Tips } from './ui/Tips'

const ActivityPage = page(() => import('./pages/Activity'))
const ChangePage = page(() => import('./pages/ChangePage'))
const DecisionsPage = page(() => import('./pages/Decisions'))
const DocsPage = page(() => import('./pages/Docs'))
const FeedbackPage = page(() => import('./pages/Feedback'))
const AgentsPage = page(() => import('./pages/Agents'))
const FeaturePage = page(() => import('./pages/FeaturePage'))
const FeaturesPage = page(() => import('./pages/Features'))
const FindingsPage = page(() => import('./pages/Findings'))
const InboxPage = page(() => import('./pages/Inbox'))
const GotoPage = page(() => import('./pages/Goto'))
const NewInputPage = page(() => import('./pages/NewInput'))
const HomePage = page(() => import('./pages/Home'))
const ChangesPage = page(() => import('./pages/Changes'))
const EditPage = page(() => import('./pages/EditPage'))
const RulesPage = page(() => import('./pages/Rules'))
const SettingsPage = page(() => import('./pages/Settings'))
const TestsPage = page(() => import('./pages/Tests'))

export function App() {
  return (
    <>
      <Inside />
      <Messages />
      <Tips />
    </>
  )
}

function Inside() {
  const { data: status, error, again } = useData<Status>('/status')
  const { parts, query } = usePlace()
  const project = status?.projects?.find((p) => p.slug === parts[0])
  useLive(project?.slug)
  useEffect(() => {
    if (status?.me && !parts.length && status.projects?.length) {
      const last = localStorage.getItem('otf.project')
      go('/' + (status.projects.find((p) => p.slug === last) ?? status.projects[0]).slug, true)
    }
  }, [status, parts.length])
  useEffect(() => {
    if (project) localStorage.setItem('otf.project', project.slug)
  }, [project])
  if (!status) return <main className="mx-auto w-full max-w-md p-8">{error ? <Waiting error={error} /> : null}</main>
  const special = parts[0] === 'invite' || (parts[0] === 'oauth' && parts[1] === 'authorize')
  if (!status.me || special)
    return (
      <Gate
        status={status}
        done={() => {
          forget()
          again()
        }}
      />
    )
  if (!status.projects?.length || parts[0] === 'new') return <FirstProject status={status} done={again} />
  if (!project)
    return parts.length ? (
      <main className="mx-auto w-full max-w-md p-8 text-center">
        <h1 className="mb-3 text-h2 text-strong">{t('There is nothing here')}</h1>
        <button type="button" className="ui-btn ui-btn--secondary ui-btn--md" onClick={() => go('/')}>
          {t('Go to your projects')}
        </button>
      </main>
    ) : null
  const [, place, id] = parts
  const key = project.slug + '/' + place + '/' + id
  return (
    <HereContext value={{ status, project, edit: project.role !== 'viewer' }}>
      <Shell>
        <Fence key={key}>
          <Suspense fallback={<Outline />}>
            {!place ? (
              <HomePage key={key} />
            ) : place === 'new' && project.role !== 'viewer' ? (
              <NewInputPage key={key + query} />
            ) : new RegExp(`^${project.key}-\\d+$`).test(place) ? (
              <GotoPage key={key} name={place} />
            ) : place === 'inbox' ? (
              <InboxPage key={key} open={id} />
            ) : place === 'feedback' ? (
              <FeedbackPage key={key} />
            ) : place === 'team' ? (
              <AgentsPage key={key} />
            ) : place === 'rules' ? (
              <RulesPage key={key} />
            ) : place === 'decisions' ? (
              <DecisionsPage key={key} open={id} />
            ) : place === 'features' ? (
              id ? (
                <FeaturePage key={key} slug={id} />
              ) : (
                <FeaturesPage key={key} />
              )
            ) : place === 'pipeline' || (place === 'changes' && !parts[2]) ? (
              <ChangesPage key={key} />
            ) : place === 'edit' && id ? (
              <EditPage key={key + id} name={id} />
            ) : place === 'changes' && id ? (
              <ChangePage key={key} name={id} />
            ) : place === 'findings' ? (
              <FindingsPage key={key} />
            ) : place === 'tests' ? (
              <TestsPage key={key} />
            ) : place === 'docs' ? (
              <DocsPage key={key} slug={id} />
            ) : place === 'activity' ? (
              <ActivityPage key={key} />
            ) : place === 'settings' ? (
              <SettingsPage key={project.slug} at={id ?? 'project'} />
            ) : (
              <Waiting error={Object.assign(new Error(), { code: '', status: 404 })} />
            )}
          </Suspense>
        </Fence>
      </Shell>
    </HereContext>
  )
}
