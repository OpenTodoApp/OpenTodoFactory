// Agents did not look when they usually do, while something waits for them: what a person can do about it.
import { ago, hour, t } from './i18n'
import { copy, useHere } from './parts'
import { short, theLine, useQueue } from './queue'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

export function Late({ due }: { due: number }) {
  const { project } = useHere()
  const { queue } = useQueue()
  if (!queue) return null
  const line = theLine(project.slug)
  const today = new Date(due * 1000).toDateString() === new Date().toDateString()
  return (
    <section className="panel mx-auto mb-8 grid w-full max-w-4xl grid-cols-1 gap-3 p-4">
      <div>
        <h2 className="text-h3 text-strong">
          {today ? t('No agent looked at {time}.', { time: hour(due) }) : t('No agent has looked for a while.')}
        </h2>
        <p className="mt-1 text-body text-muted">
          {t('{name} looked {time}', { name: short(queue.checkedBy), time: ago(queue.checked) })}.{' '}
          {t('What waits is safe, in line. To start one, paste this to Claude:')}
        </p>
      </div>
      <div className="flex items-center gap-3 rounded-control border border-default py-1.5 ps-3 pe-1.5">
        <p className="min-w-0 flex-1 text-body text-strong wrap-anywhere select-all">{line}</p>
        <Button onClick={() => void copy(line, t('Copied. Paste it to Claude.'))}>
          <Icon name="copy" />
          {t('Copy')}
        </Button>
      </div>
      <details className="group text-body text-muted">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 hover:text-strong">
          {t('Why it can happen')}
          <Icon name="chevron-right" size="xs" className="group-open:rotate-90" />
        </summary>
        <ul className="mt-1 grid gap-1.5 border-s-2 border-default ps-4 text-default">
          <li>{t('The limit of your subscription is reached. It starts again by itself.')}</li>
          <li>{t('The scheduled check is switched off in Claude.')}</li>
          <li>{t('The connection with Factory has expired.')}</li>
        </ul>
        <p className="mt-2 text-meta">{t('Factory cannot see which one it is.')}</p>
      </details>
    </section>
  )
}
