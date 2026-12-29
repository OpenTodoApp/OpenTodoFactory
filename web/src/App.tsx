import { lazy, Suspense, useEffect } from 'react'
import { forget, useData, useLive, type Status } from './api'
import { Gate } from './Gate'
import { t } from './i18n'
import { HereContext, Messages, Waiting } from './parts'
import { go, usePlace } from './router'
import { Shell } from './Shell'
import { FirstProject } from './pages/FirstProject'
import { Tips } from './ui/Tips'

const ActivityPage = lazy(() => import('./pages/Activity'))
const ChangePage = lazy(() => import('./pages/ChangePage'))
const DecisionsPage = lazy(() => import('./pages/Decisions'))
const DocsPage = lazy(() => import('./pages/Docs'))
const FeedbackPage = lazy(() => import('./pages/Feedback'))
const AgentsPage = lazy(() => import('./pages/Agents'))
const FeaturePage = lazy(() => import('./pages/FeaturePage'))
const FeaturesPage = lazy(() => import('./pages/Features'))
const FindingsPage = lazy(() => import('./pages/Findings'))
const InboxPage = lazy(() => import('./pages/Inbox'))
const GotoPage = lazy(() => import('./pages/Goto'))
const NewInputPage = lazy(() => import('./pages/NewInput'))
const HomePage = lazy(() => import('./pages/Home'))
const ChangesPage = lazy(() => import('./pages/Changes'))
const EditPage = lazy(() => import('./pages/EditPage'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const TestsPage = lazy(() => import('./pages/Tests'))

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
  const [, page, id] = parts
  const key = project.slug + '/' + page + '/' + id
  return (
    <HereContext value={{ status, project, edit: project.role !== 'viewer' }}>
      <Shell>
        <Suspense fallback={null}>
          {!page ? (
            <HomePage key={key} />
          ) : page === 'new' && project.role !== 'viewer' ? (
            <NewInputPage key={key + query} />
          ) : new RegExp(`^${project.key}-\\d+$`).test(page) ? (
            <GotoPage key={key} name={page} />
          ) : page === 'inbox' ? (
            <InboxPage key={key} open={id} />
          ) : page === 'feedback' ? (
            <FeedbackPage key={key} />
          ) : page === 'team' ? (
            <AgentsPage key={key} />
          ) : page === 'decisions' ? (
            <DecisionsPage key={key} open={id} />
          ) : page === 'features' ? (
            id ? (
              <FeaturePage key={key} slug={id} />
            ) : (
              <FeaturesPage key={key} />
            )
          ) : page === 'pipeline' || (page === 'changes' && !parts[2]) ? (
            <ChangesPage key={key} />
          ) : page === 'edit' && id ? (
            <EditPage key={key + id} name={id} />
          ) : page === 'changes' && id ? (
            <ChangePage key={key} name={id} />
          ) : page === 'findings' ? (
            <FindingsPage key={key} />
          ) : page === 'tests' ? (
            <TestsPage key={key} />
          ) : page === 'docs' ? (
            <DocsPage key={key} slug={id} />
          ) : page === 'activity' ? (
            <ActivityPage key={key} />
          ) : page === 'settings' ? (
            <SettingsPage key={project.slug} at={id ?? 'project'} />
          ) : (
            <Waiting error={Object.assign(new Error(), { code: '', status: 404 })} />
          )}
        </Suspense>
      </Shell>
    </HereContext>
  )
}
