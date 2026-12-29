import { useData, type Input, type Queue } from './api'
import { t } from './i18n'
import { useHere } from './parts'

/** What waits for the agents, and where in the line something is, counted from 1. */
export function useQueue() {
  const { project } = useHere()
  const { data } = useData<Queue>(`/projects/${project.slug}/queue`)
  return {
    queue: data,
    find: (ref: string) => {
      const at = data?.items.findIndex((i) => i.ref === ref) ?? -1
      return at < 0 ? undefined : { ...data!.items[at], place: at + 1 }
    },
  }
}

export const place = (n: number) => (n === 1 ? t('first in line') : t('number {n} in line', { n }))

/** Written by an automation of the repository, not by a person. */
export const isAlert = (i: Pick<Input, 'by'>) => i.by.endsWith('[bot]')

/** What to say to an agent that is connected; it finds the rest in Factory. */
export const theLine = (project: string) =>
  t('Check OpenTodo Factory (project “{project}”) and do what is waiting.', { project })

/** “Claude (Ada)” and “Claude, thread Reminders” are Claude here; the whole name shows when one points at it. */
export const short = (name: string) => name.replace(/( \(|, ).*$/, '')
