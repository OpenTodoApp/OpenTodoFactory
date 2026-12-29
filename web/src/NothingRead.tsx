// The repository has nothing Factory could read in: what that means, and the ways to go on from there.
import { useState } from 'react'
import { AddInput } from './AddInput'
import { ask } from './api'
import { LastCheck } from './Hand'
import { t } from './i18n'
import { copy, Dialog, run, useHere } from './parts'
import { theLine } from './queue'
import { go } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

const SAMPLE = `# reminders Specification

## Purpose
People are reminded of what they have to do, in time.

## Requirements

### Requirement: Remind at the chosen time
The app SHALL show a notice at the time the person chose.

#### Scenario: The time comes
- **WHEN** a task has a reminder at nine and it is nine
- **THEN** a notice with the name of the task shows
`

const row = 'grid gap-2 rounded-card border border-default p-4'

export function NothingRead({ onClose, again }: { onClose: () => void; again: () => void }) {
  const { project } = useHere()
  const [queued, setQueued] = useState('')
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const base = `/projects/${project.slug}`
  const hand = async () => {
    setBusy(true)
    const ref = await run(async () => {
      const got = await ask<{ ref: string }>('POST', base + '/inputs', {
        kind: 'idea',
        feature: '',
        text: t('Write down what the product already does'),
      })
      await ask('POST', base + '/talk', {
        refs: [got.ref],
        wish: '',
        text: t(
          'Read the code of {repo} and write down here what the product does today. If the main branch is almost empty, look at the open pull requests too. Make each thing it does a feature with propose: a plain title, what it is for, its area, and under “built” the requirements the code really has, each with a scenario. Few and true: about 6 to 8 areas, 20 features and one to three requirements each, the most important first. What is “built” is written at once, and you can correct it afterwards only with a change, so check every sentence against the code before you send it, and send one small feature first. Say in the doc of a feature what you found in the code but nobody has seen working. Link the tests that exist with report_tests. Add no wishes and guess nothing: put what is unclear as a question under “findings”. When you are done, ask once whether this describes the product as it is, and close this entry with a line on what you found.',
          { repo: project.repo },
        ),
      })
      return got.ref
    })
    if (ref) setQueued(ref)
    setBusy(false)
  }
  if (adding) return <AddInput kind="idea" open onClose={onClose} />
  const line = theLine(project.slug)
  return (
    <Dialog title={t('Nothing to read in yet')} onClose={onClose}>
      <div className="grid grid-cols-1 gap-3 text-body">
        <p className="text-default">
          {t(
            'Factory can read {repo}, and found no written features or changes on its main branch. That is normal for a project that never used OpenSpec: nothing is broken. Choose how to go on:',
            { repo: project.repo },
          )}
        </p>
        <section className={row}>
          <h3 className="text-h3 text-strong">{t('Have an agent write it down')}</h3>
          <p className="text-muted">
            {t(
              'The easiest for a product that exists. An agent reads the code and writes the features and what they do here. You read them, and correct what is wrong.',
            )}
          </p>
          {queued ? (
            <>
              <p className="flex items-center gap-2 font-medium text-strong">
                <Icon name="circle-check" className="text-success" />
                {t('It is in line for an agent.')}
              </p>
              <p className="text-meta text-muted">
                <LastCheck />
              </p>
              <p className="text-muted">
                {t('To begin right away, say this to Claude where it is connected to Factory:')}
              </p>
              <p className="rounded-control bg-sunken p-3 text-meta select-all">{line}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void copy(line, t('Copied. Paste it to Claude.'))}>
                  <Icon name="copy" />
                  {t('Copy')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => go(`/${project.slug}/inbox/${queued}`)}>
                  {t('Open it')}
                </Button>
              </div>
            </>
          ) : (
            <Button data-focus variant="primary" className="justify-self-start" disabled={busy} onClick={hand}>
              <Icon name="bot" />
              {t('Hand to an agent')}
            </Button>
          )}
        </section>
        <section className={row}>
          <h3 className="text-h3 text-strong">{t('Begin with an idea')}</h3>
          <p className="text-muted">
            {t(
              'Best for something new. Features are added here as changes are built, with no files in the repository.',
            )}
          </p>
          <Button className="justify-self-start" onClick={() => setAdding(true)}>
            <Icon name="lightbulb" />
            {t('Write an idea')}
          </Button>
        </section>
        <details className={row + ' group'}>
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <Icon name="chevron-right" className="text-muted transition-transform group-open:rotate-90" />
            <h3 className="text-h3 text-strong">{t('Bring your own files')}</h3>
          </summary>
          <div className="mt-2 grid grid-cols-1 gap-3">
            <p className="text-muted">
              {t('If you have them written already. Put them on the main branch in these folders, then read again.')}
            </p>
            <dl className="grid gap-1.5">
              {[
                ['openspec/specs/reminders/spec.md', t('What a feature does today, one folder for each')],
                ['openspec/changes/…/proposal.md', t('What is still to be built')],
                ['docs/….md', t('Pages of documentation')],
              ].map(([path, what]) => (
                <div key={path}>
                  <dt className="font-mono text-meta text-strong wrap-anywhere">{path}</dt>
                  <dd className="text-meta text-muted">{what}</dd>
                </div>
              ))}
            </dl>
            <p>{t('An example of the first:')}</p>
            <pre className="overflow-x-auto rounded-control bg-sunken p-3 font-mono text-meta whitespace-pre-wrap">
              {SAMPLE}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void copy(SAMPLE)}>
                <Icon name="copy" />
                {t('Copy the example')}
              </Button>
              <Button size="sm" onClick={again}>
                <Icon name="rotate-cw" />
                {t('Read again')}
              </Button>
            </div>
          </div>
        </details>
      </div>
    </Dialog>
  )
}
