// "Now build this": the same work given to an agent that is connected, to one that is not, or to GitHub.
import { useState } from 'react'
import { ask } from './api'
import { HandOver, LastCheck } from './Hand'
import { t } from './i18n'
import { copy, Dialog, run, useHere } from './parts'
import { Link } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

export function HandOff({ refs, inputs, onClose }: { refs: string[]; inputs?: boolean; onClose: () => void }) {
  const { project, status } = useHere()
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ ref: string; url: string; why?: string }[]>()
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
        <p className="text-muted">
          {inputs
            ? t('It goes in line. Agents that are connected see it when they next look for work.')
            : t(
                '“Build it” is your yes, and puts it before what was only accepted. Agents that are connected see it when they next look.',
              )}
        </p>
        <HandOver refs={refs} done={onClose} />
        <p className="text-meta text-muted">
          <LastCheck wait />
        </p>
        {!inputs && (
          <details className="group border-t border-soft pt-2">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-muted hover:text-default">
              <Icon name="chevron-right" size="xs" className="transition-transform group-open:rotate-90" />
              {t('Other ways to hand it over')}
            </summary>
            <div className="mt-2 grid gap-3">
              <section className={row}>
                <h3 className="text-h3 text-strong">{t('A message for one agent')}</h3>
                <p className="text-muted">
                  {t(
                    'Claude Projects, Claude Code or Codex. It fetches everything by itself and reports back here, live.',
                  )}
                </p>
                <p className="rounded-control bg-sunken p-3 text-meta select-all">{prompt}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => copy(prompt)}>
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
                {made?.map((m) =>
                  m.why ? (
                    <p key={m.ref} className="text-warning">
                      {m.why}
                    </p>
                  ) : (
                    <a
                      key={m.ref}
                      href={m.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-accent hover:underline"
                    >
                      {m.ref}: {m.url.replace('https://github.com/', '')}
                    </a>
                  ),
                )}
                {github && !made && (
                  <Button
                    size="sm"
                    className="self-start"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true)
                      setMade(
                        await run(() =>
                          ask<{ ref: string; url: string; why?: string }[]>(
                            'POST',
                            `/projects/${project.slug}/issues`,
                            { refs },
                          ),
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
                        await ask<string>(
                          'GET',
                          `/projects/${project.slug}/brief?${refs.map((r) => 'ref=' + r).join('&')}`,
                        ),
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
          </details>
        )}
      </div>
    </Dialog>
  )
}
