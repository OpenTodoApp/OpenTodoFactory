// What is before the app: the first account, signing in, taking an invitation, and letting an agent connect.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ask, Refused, type Status } from './api'
import { t } from './i18n'
import { go, usePlace } from './router'
import { AppMark } from './ui/AppMark'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Notice } from './ui/Notice'
import { Switch } from './ui/Switch'

export function Gate({ status, done }: { status: Status; done: () => void }) {
  const { parts } = usePlace()
  if (status.setup) return <Account title={t('Make the owner’s account')} setup done={done} />
  if (parts[0] === 'invite') return <Invited status={status} done={done} />
  if (!status.me) return <SignIn done={done} />
  return <Consent status={status} />
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title + ' · Factory'
  }, [title])
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm rounded-surface border border-default bg-surface p-6 shadow-2">
        <div className="mb-5 flex items-center gap-2 text-strong">
          <AppMark className="size-8" />
          <span className="text-title">OpenTodo Factory</span>
        </div>
        <h1 className="mb-4 text-h2 text-strong">{title}</h1>
        {children}
      </div>
    </main>
  )
}

function useSend(done: () => void) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return {
    error,
    busy,
    send: async (path: string, body: unknown) => {
      setBusy(true)
      setError('')
      try {
        await ask('POST', path, body)
        done()
      } catch (e) {
        setError(e instanceof Refused ? t(e.message) : String(e))
      }
      setBusy(false)
    },
  }
}

function SignIn({ done }: { done: () => void }) {
  const { error, busy, send } = useSend(done)
  return (
    <Frame title={t('Sign in')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault()
          void send('/signin', Object.fromEntries(new FormData(e.currentTarget)))
        }}
      >
        <Field label={t('Email')} name="email" type="email" autoComplete="username" required autoFocus />
        <Field label={t('Password')} name="password" type="password" autoComplete="current-password" required />
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {t('Sign in')}
        </Button>
      </form>
    </Frame>
  )
}

function Account({
  title,
  setup,
  invite,
  done,
}: {
  title: string
  setup?: boolean
  invite?: string
  done: () => void
}) {
  const { error, busy, send } = useSend(done)
  return (
    <Frame title={title}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault()
          void send(setup ? '/setup' : '/accept', { ...Object.fromEntries(new FormData(e.currentTarget)), invite })
        }}
      >
        {setup && (
          <Field
            label={t('Setup code')}
            name="code"
            autoComplete="off"
            required
            autoFocus
            hint={t('It is in the server’s settings (OTFACTORY_SETUP_CODE) or in its log.')}
          />
        )}
        <Field label={t('Your name')} name="name" autoComplete="name" required autoFocus={!setup} />
        <Field label={t('Email')} name="email" type="email" autoComplete="username" required />
        <Field
          label={t('Password')}
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          hint={t('At least 10 characters.')}
        />
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {t('Make the account')}
        </Button>
      </form>
    </Frame>
  )
}

function Invited({ status, done }: { status: Status; done: () => void }) {
  const [invite] = useState(() => location.hash.slice(1))
  const inside = () => {
    go('/', true)
    done()
  }
  const { error, busy, send } = useSend(inside)
  if (!status.me) return <Account title={t('You are invited')} invite={invite} done={inside} />
  return (
    <Frame title={t('You are invited')}>
      <p className="mb-4 text-body">{t('Join the project as {name}?', { name: status.me.name })}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button
        variant="primary"
        size="lg"
        className="mt-3 w-full"
        disabled={busy}
        onClick={() => send('/accept', { invite })}
      >
        {t('Join')}
      </Button>
    </Frame>
  )
}

function Consent({ status }: { status: Status }) {
  const query = location.search.slice(1)
  const [app, setApp] = useState<{ name: string; host: string }>()
  const [error, setError] = useState('')
  const [write, setWrite] = useState(true)
  useEffect(() => {
    ask<{ name: string; host: string }>('GET', '/consent?' + query).then(setApp, (e: Refused) => setError(e.message))
  }, [query])
  const answer = async (allow: boolean) => {
    try {
      const { redirect } = await ask<{ redirect: string }>('POST', '/consent', { query, allow, readOnly: !write })
      location.assign(redirect)
    } catch (e) {
      setError((e as Refused).message)
    }
  }
  return (
    <Frame title={t('Connect an agent')}>
      {error && <Notice tone="danger">{error}</Notice>}
      {app && (
        <div className="flex flex-col gap-4 text-body">
          <p>
            {t('“{app}” wants to work in your projects as {name}. It will send you back to {host}.', {
              app: app.name,
              name: status.me!.name,
              host: app.host,
            })}
          </p>
          <Switch
            checked={write}
            onChange={setWrite}
            label={t('It may write')}
            description={t(
              'It proposes changes, reports its work and tests, and keeps ideas. New changes still wait for your yes, unless a project says otherwise.',
            )}
          />
          <div className="flex justify-end gap-2">
            <Button onClick={() => answer(false)}>{t('No')}</Button>
            <Button variant="primary" onClick={() => answer(true)}>
              {t('Connect')}
            </Button>
          </div>
        </div>
      )}
    </Frame>
  )
}
