import { useState, type FormEvent } from 'react'
import { ask, type Project, type Status } from '../api'
import { t } from '../i18n'
import { run } from '../parts'
import { go } from '../router'
import { AppMark } from '../ui/AppMark'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'

export function FirstProject({ status, done }: { status: Status; done: () => void }) {
  const [key, setKey] = useState('')
  const [typed, setTyped] = useState(false)
  if (status.me!.role !== 'owner')
    return (
      <main className="mx-auto max-w-sm p-8 text-center">
        <h1 className="mb-2 text-h2 text-strong">{t('You are in no project')}</h1>
        <p className="text-body text-muted">{t('Ask for an invitation from someone who runs one.')}</p>
      </main>
    )
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form
        className="flex w-full max-w-md flex-col gap-4 rounded-surface border border-default bg-surface p-6 shadow-2"
        onSubmit={async (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault()
          const p = await run(() =>
            ask<Project>('POST', '/projects', Object.fromEntries(new FormData(e.currentTarget))),
          )
          if (!p) return
          done()
          go('/' + p.slug + '/settings/project')
        }}
      >
        <AppMark className="size-10 text-strong" />
        <h1 className="text-h2 text-strong">{t('New project')}</h1>
        <Field
          label={t('Name')}
          name="name"
          required
          autoFocus
          onChange={(e) => {
            const words = e.target.value.toUpperCase().match(/[A-Z0-9]+/g) ?? []
            if (!typed)
              setKey(
                words.length > 1
                  ? words
                      .map((w) => w[0])
                      .join('')
                      .slice(0, 4)
                  : (words[0] ?? '').slice(0, 3),
              )
          }}
        />
        <Field
          label={t('Key')}
          name="key"
          required
          value={key}
          maxLength={6}
          onChange={(e) => (setTyped(true), setKey(e.target.value.toUpperCase()))}
          hint={t('It starts the number of everything here, and links pull requests: {ref}.', {
            ref: (key || 'OT') + '-12',
          })}
        />
        <Field
          label={t('GitHub repository')}
          name="repo"
          placeholder="owner/name"
          hint={t('Optional. Its openspec and docs folders can be read in, and its pull requests are followed.')}
        />
        <div className="flex justify-end gap-2">
          {!!status.projects?.length && <Button onClick={() => go('/')}>{t('Cancel')}</Button>}
          <Button type="submit" variant="primary">
            {t('Make the project')}
          </Button>
        </div>
      </form>
    </main>
  )
}
