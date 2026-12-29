import { useState } from 'react'
import { ask } from './api'
import { t } from './i18n'
import { run, useHere } from './parts'
import { go } from './router'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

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
      className={`panel panel--up flex w-full gap-2.5 p-1.5 ps-4 focus-within:outline-2 focus-within:outline-(--ot-accent-text) ${large ? 'items-end rounded-[1.375rem] p-3 ps-5' : 'items-end rounded-card'}`}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Icon name="lightbulb" className={`self-start text-accent ${large ? 'mt-3' : 'mt-2.5'}`} />
      <textarea
        rows={large ? 3 : 1}
        value={text}
        aria-label={t('An idea, a problem, a wish')}
        placeholder={
          large ? t('An idea, a problem, a wish. A rough thought is enough.') : t('An idea, a problem, a wish')
        }
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (!large && !e.shiftKey))) {
            e.preventDefault()
            void save()
          }
        }}
        className={`field-sizing-content max-h-[40dvh] min-w-0 flex-1 resize-none bg-transparent text-default placeholder:text-muted focus:outline-none ${large ? 'py-2 text-title font-normal' : 'py-2 text-prose'}`}
      />
      <Button type="submit" variant={large || text.trim() ? 'primary' : 'secondary'} disabled={!text.trim() || busy}>
        {large ? t('Shape it') : t('Add')}
      </Button>
    </form>
  )
}
