// A correction of words: how each requirement reads now beside how it will read, with what differs marked in both.
import type { FeatureDelta, FullChange } from './api'
import { alike, Marked } from './Behaviour'
import { t } from './i18n'
import { inline } from './md'
import { Num, useHere } from './parts'
import { Link } from './router'

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** One side of it. Without the other side it is only the text. */
function Side({ text, other, gone }: { text: string; other?: string; gone?: boolean }) {
  const theirs = other === undefined ? undefined : lines(other)
  return (
    <div className="grid gap-1.5 text-body text-default wrap-anywhere">
      {lines(text).map((line, n) => {
        const near = theirs?.includes(line) ? line : theirs?.toSorted((a, b) => alike(b, line) - alike(a, line))[0]
        const clean = (s: string) => s.replace(/^#+\s+(Scenario:\s*)?/, '').replace(/^[-*]\s+/, '')
        const said =
          theirs && near !== line ? (
            <Marked before={near && alike(near, line) >= 0.4 ? clean(near) : ''} after={clean(line)} gone={gone} />
          ) : (
            inline(clean(line), true)
          )
        if (line.startsWith('#'))
          return (
            <h4 key={n} className="mt-2 font-semibold text-strong">
              {said}
            </h4>
          )
        return (
          <p key={n} className={/^[-*]\s/.test(line) ? 'ps-3' : ''}>
            {said}
          </p>
        )
      })}
    </div>
  )
}

function One({ of: d, over }: { of: FeatureDelta; over: boolean }) {
  const { project } = useHere()
  const text = d.op === 'rename' ? '' : (d.text ?? '')
  const side = (title: string, name: string, other: string | undefined, body: string, was?: string, gone?: boolean) => (
    <div className="min-w-0 px-4 py-3.5">
      <p className="mb-2 text-meta font-semibold text-muted">{title}</p>
      <h3 className="mb-2 text-body font-semibold text-strong wrap-anywhere">
        {other !== undefined && other !== name ? <Marked before={other} after={name} gone={gone} /> : name}
      </h3>
      {body && <Side text={body} other={was} gone={gone} />}
    </div>
  )
  const name = d.newName || d.name
  return (
    <li className="border-t border-soft first:border-0">
      <p className="px-4 pt-3 text-meta">
        <Link href={`/${project.slug}/features/${d.feature}`} className="text-accent hover:underline">
          {d.feature}
        </Link>
      </p>
      {over ? (
        side(t('What was put in place'), name, undefined, text)
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-soft">
          {side(t('As it reads now'), d.name, name, text && (d.before ?? ''), text, true)}
          {side(t('As it will read'), name, d.name, text, d.before ?? '')}
        </div>
      )}
    </li>
  )
}

export function Words({ c }: { c: FullChange }) {
  return (
    <section className="panel overflow-hidden">
      <header className="panel-head">
        <h2 className="font-semibold text-strong">{t('The words')}</h2>
        <Num n={c.requirements.length} />
        {c.stage === 'proposed' && (
          <span className="text-muted">{t('The product stays as it is: only its description is corrected.')}</span>
        )}
      </header>
      <ul>
        {c.requirements.map((d) => (
          <One key={d.feature + d.op + d.name} of={d} over={c.stage === 'shipped'} />
        ))}
      </ul>
    </section>
  )
}
