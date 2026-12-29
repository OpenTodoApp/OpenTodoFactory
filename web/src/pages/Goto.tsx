// The address of an entry by its number alone, which a text links to: it leads on to the page the entry has.
import { useEffect } from 'react'
import { useData, type Decision, type Finding, type Input } from '../api'
import { useHere, Waiting } from '../parts'
import { go } from '../router'

export default function Goto({ name }: { name: string }) {
  const { project } = useHere()
  const base = `/projects/${project.slug}`
  const inputs = useData<Input[]>(base + '/inputs')
  const decisions = useData<Decision[]>(base + '/decisions')
  const findings = useData<Finding[]>(base + '/findings')
  const error = inputs.error ?? decisions.error ?? findings.error
  const read = inputs.data && decisions.data && findings.data
  const has = (all?: { ref: string }[]) => all?.some((x) => x.ref === name)
  const to = has(inputs.data)
    ? 'inbox/' + name
    : has(decisions.data)
      ? 'decisions/' + name
      : has(findings.data)
        ? 'findings?at=' + name
        : read
          ? 'changes/' + name
          : ''
  useEffect(() => {
    if (to) go(`/${project.slug}/${to}`, true)
  }, [to, project.slug])
  return <Waiting error={error} />
}
