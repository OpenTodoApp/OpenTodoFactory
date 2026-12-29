// "Now build this": the same work given to an agent that is connected, to one that is not, or to GitHub.
import { useState } from 'react'
import { ask } from './api'
import { t } from './i18n'
import { copy, Dialog, run, useHere } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

export function HandOff({ refs, onClose }: { refs: string[]; onClose: () => void }) {
  const { project, status } = useHere()
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ ref: string; url: string }[]>()
  const prompt = t(
    'Build these changes of the project “{project}” with the OpenTodo Factory tools: {refs}. Call start_work with them to say you begin and to get everything you need; report with report_work as you go (tasks, pull request, tests), and put each number in the title of its pull request.',
    { project: project.slug, refs: refs.join(', ') },
  )
  const github = status.github && project.repo
  const row = 'flex flex-col gap-2 rounded-card border border-default p-4'
  return (
    <Dialog
      title={t('Hand {refs} to an agent', { refs: refs.length > 3 ? refs.length : refs.join(', ') })}
      onClose={onClose}
    >
      <div className="grid grid-cols-1 gap-3 text-body">
        <section className={row}>
          <h3 className="text-h3 text-strong">{t('An agent that is connected')}</h3>
          <p className="text-muted">
            {t('Claude Projects, Claude Code or Codex. It fetches everything by itself and reports back here, live.')}
          </p>
          <p className="rounded-control bg-sunken p-3 text-meta select-all">{prompt}</p>
          <div className="flex flex-wrap gap-2">
            <Button data-focus variant="primary" size="sm" onClick={() => copy(prompt)}>
              <Icon name="copy" />
              {t('Copy the prompt')}
            </Button>
            <Link href={`/${project.slug}/settings/connect`} className="ui-btn ui-btn--ghost ui-btn--sm">
              {t('How to connect one')}
            </Link>
          </div>
        </section>
        <section className={row}>
          <h3 className="text-h3 text-strong">{t('GitHub issues')}</h3>
          <p className="text-muted">
            {github
              ? t(
                  'One issue for each change in {repo}, with its whole brief. Pull requests that name the number move the change by themselves.',
                  { repo: project.repo },
                )
              : t(
                  'Name the repository in the project’s settings and give the server a GitHub token to make issues from here.',
                )}
          </p>
          {made?.map((m) => (
            <a
              key={m.ref}
              href={m.url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent hover:underline"
            >
              {m.ref}: {m.url.replace('https://github.com/', '')}
            </a>
          ))}
          {github && !made && (
            <Button
              size="sm"
              className="self-start"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setMade(
                  await run(() =>
                    ask<{ ref: string; url: string }[]>('POST', `/projects/${project.slug}/issues`, { refs }),
                  ),
                )
                setBusy(false)
              }}
            >
              {t('Create the issues')}
            </Button>
          )}
        </section>
        <section className={row}>
          <h3 className="text-h3 text-strong">{t('Any other agent')}</h3>
          <p className="text-muted">
            {t('The whole brief as one Markdown text: why, requirements, scenarios, design, tasks.')}
          </p>
          <Button
            size="sm"
            className="self-start"
            onClick={() =>
              run(async () =>
                copy(
                  await ask<string>('GET', `/projects/${project.slug}/brief?${refs.map((r) => 'ref=' + r).join('&')}`),
                  t('The brief is copied.'),
                ),
              )
            }
          >
            <Icon name="file-text" />
            {t('Copy the brief')}
          </Button>
        </section>
      </div>
    </Dialog>
  )
}
