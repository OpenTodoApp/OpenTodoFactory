// The main branch is closed, or open: said once, for every agent and person.
import { useState } from 'react'
import { ask } from './api'
import { t } from './i18n'
import { Ago, run, Section, useHere } from './parts'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Icon } from './ui/Icon'

function useBranch() {
  const { project } = useHere()
  return (closed: boolean, why: string, done: string) =>
    run(() => ask('PUT', `/projects/${project.slug}/branch`, { closed, why }), done)
}

/** That it is closed, why, and who said so, with the button that ends it. Nothing while it is open. */
export function BranchClosed() {
  const { project, edit } = useHere()
  const say = useBranch()
  if (!project.closed) return null
  return (
    <div className="panel flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3 text-body">
      <span data-hue="orange" className="text-hue-solid">
        <Icon name="lock" />
      </span>
      <p className="min-w-0 flex-1 basis-60 wrap-anywhere">
        <span className="font-medium text-strong">{t('The main branch is closed')}</span>
        <span className="text-default">: {project.closed}</span>
        <span className="block text-meta text-muted">
          {t('{name} said so', { name: project.closedBy })}, <Ago at={project.closedAt} />
        </span>
      </p>
      {edit && (
        <Button onClick={() => say(false, '', t('The main branch is open. What waited for it is in line again.'))}>
          {t('It is open again')}
        </Button>
      )}
    </div>
  )
}

/** The same in the settings, where it can be closed too. */
export function MainBranch() {
  const { project } = useHere()
  const say = useBranch()
  const [why, setWhy] = useState('')
  return (
    <Section title={t('The main branch')}>
      {project.closed ? (
        <BranchClosed />
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void say(true, why, t('The main branch is closed. Every agent is told.')).then(() => setWhy(''))
          }}
        >
          <Field
            className="min-w-0 flex-1 basis-60"
            label={t('It is open. Close it because of')}
            placeholder={t('Version 1.33 is being released')}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
          <Button type="submit" disabled={!why.trim()}>
            {t('It is closed')}
          </Button>
        </form>
      )}
      <p className="mt-2 text-meta text-muted">
        {t(
          'While it is closed, agents build and check, but push nothing. When it opens, the finished work that waited is first in line. Agents can say it too. Nothing changes on GitHub.',
        )}
      </p>
    </Section>
  )
}
