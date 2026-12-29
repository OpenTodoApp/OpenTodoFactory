import { useState } from 'react'
import { ask } from './api'
import { t } from './i18n'
import { run, useHere } from './parts'
import { go } from './router'
import { Button } from './ui/Button'

/** Where an idea begins: one field, always there. It opens the idea, to go on from there. */
export function Compose({ large }: { large?: boolean }) {
  const { project } = useHere()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    const got = await run(() =>
      ask<{ ref: string }>('POST', `/projects/${project.slug}/inputs`, { kind: 'idea', feature: '', text }),
    )
    setBusy(false)
    if (got) go(`/${project.slug}/inbox/${got.ref}`)
  }
  return (
    <form
      className="rounded-popover border border-default bg-surface p-2 shadow-2 focus-within:border-accent"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <textarea
        rows={large ? 3 : 1}
        value={text}
        aria-label={t('What would make the product better?')}
        placeholder={t('What would make the product better?')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
        }}
        className="field-sizing-content max-h-[40dvh] w-full resize-none bg-transparent px-3 py-2 text-prose text-default placeholder:text-muted focus:outline-none"
      />
      {(large || text) && (
        <div className="flex items-center gap-3 px-3 pb-1">
          <span className="min-w-0 flex-1 text-meta text-muted">
            {t('A rough thought is enough. You shape it in the next step.')}
          </span>
          <Button type="submit" variant="primary" size="sm" disabled={!text.trim() || busy}>
            {t('Start')}
          </Button>
        </div>
      )}
    </form>
  )
}
