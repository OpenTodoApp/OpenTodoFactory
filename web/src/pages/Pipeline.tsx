import { useState } from 'react'
import { ask, useData, type Change, type Priority, type Ready, type Stage } from '../api'
import { ChangeEditor } from '../ChangeEditor'
import { HandOff } from '../HandOff'
import { t } from '../i18n'
import {
  ChangeRow,
  Empty,
  Menu,
  Page,
  PRIORITIES,
  PRIORITY,
  run,
  STAGE,
  StageMark,
  Tabs,
  useHere,
  Waiting,
} from '../parts'
import { go, usePlace } from '../router'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const OPEN: Stage[] = ['building', 'review', 'next', 'proposed', 'backlog']

export default function PipelinePage() {
  const { project, edit } = useHere()
  const { query } = usePlace()
  const only = query.get('stage') as Stage | null
  const past = only === 'shipped' || only === 'dropped'
  const base = `/projects/${project.slug}`
  const { data, error } = useData<Change[]>(`${base}/changes${past ? '?stage=' + only : ''}`)
  const { data: ready } = useData<Ready>(base + '/ready')
  const [picked, setPicked] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [handing, setHanding] = useState<string[]>()
  const [adding, setAdding] = useState(false)
  const [drag, setDrag] = useState<string>()
  const [over, setOver] = useState<string>()
  const blocked = new Map(ready?.blocked.map((b) => [b.ref, b.on]))
  const words = filter.toLowerCase()
  const all = (data ?? []).filter(
    (c) => !words || (c.ref + ' ' + c.title + ' ' + c.features.join(' ')).toLowerCase().includes(words),
  )
  const stages = past ? [only!] : only ? [only] : OPEN
  const move = (refs: string[], stage: Stage | '', before = '') =>
    run(() => ask('POST', base + '/move', { refs, stage, before })).then(() => setPicked([]))
  const rank = async (refs: string[], priority: Priority) => {
    await run(() => Promise.all(refs.map((r) => ask('PUT', `${base}/changes/${r}`, { priority }))))
    setPicked([])
  }
  const count = (s: Stage) => data?.filter((c) => c.stage === s).length
  const tab = (id: string, name: string, n?: number) => ({
    id,
    name: t(name),
    count: n,
    href: `/${project.slug}/pipeline${id ? '?stage=' + id : ''}`,
  })
  return (
    <Page
      title={t('Pipeline')}
      actions={
        <>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('Filter')}
            aria-label={t('Filter')}
            className="ui-input h-8 w-36 py-1"
          />
          {edit && (
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
              <Icon name="plus" />
              {t('New change')}
            </Button>
          )}
        </>
      }
      wide
    >
      <Tabs
        at={only ?? ''}
        tabs={[
          tab('', 'Open', past ? undefined : data?.length),
          ...(past ? [] : OPEN.filter((s) => count(s)).map((s) => tab(s, STAGE[s].name, count(s)))),
          tab('shipped', 'Shipped'),
          tab('dropped', 'Dropped'),
        ]}
      />
      {picked.length > 0 && (
        <div className="sticky top-0 z-sticky mb-3 flex flex-wrap items-center gap-2 rounded-control border border-strong bg-pop px-3 py-2 shadow-2">
          <span className="me-auto text-body">{t('{n} chosen', { n: picked.length })}</span>
          <Button size="sm" variant="primary" onClick={() => setHanding(picked)}>
            <Icon name="bot" />
            {t('Hand to an agent')}
          </Button>
          <Menu
            label={t('Move to')}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            items={(['next', 'backlog', 'dropped'] as Stage[]).map((s) => ({
              name: t(STAGE[s].name),
              icon: STAGE[s].icon,
              do: () => void move(picked, s),
            }))}
          >
            {t('Move to')}
            <Icon name="chevron-down" size="xs" />
          </Menu>
          <Menu
            label={t('Priority')}
            className="ui-btn ui-btn--secondary ui-btn--sm"
            items={PRIORITIES.map((p) => ({ name: t(PRIORITY[p].name), do: () => void rank(picked, p) }))}
          >
            {t('Priority')}
            <Icon name="chevron-down" size="xs" />
          </Menu>
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
            {t('Clear')}
          </Button>
        </div>
      )}
      {!data && <Waiting error={error} />}
      {data && !all.length && (
        <Empty icon="list-checks" title={filter ? t('Nothing fits the filter') : t('Nothing here now')}>
          {!filter &&
            !past &&
            t(
              'A change says exactly what will be different: which requirements it adds, alters or removes, with their scenarios and tests.',
            )}
        </Empty>
      )}
      <div className="grid grid-cols-1 gap-6">
        {stages.map((stage) => {
          const rows = all.filter((c) => c.stage === stage)
          if (!rows.length) return null
          return (
            <section key={stage} aria-label={t(STAGE[stage].name)}>
              <div className="mb-1 flex items-center gap-2 px-2">
                {edit && !past && (
                  <input
                    type="checkbox"
                    className="size-4 accent-(--ot-accent)"
                    aria-label={t('Choose all in {stage}', { stage: t(STAGE[stage].name) })}
                    checked={rows.every((c) => picked.includes(c.ref))}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked
                          ? [...new Set([...picked, ...rows.map((c) => c.ref)])]
                          : picked.filter((r) => !rows.some((c) => c.ref === r)),
                      )
                    }
                  />
                )}
                <h2>
                  <StageMark stage={stage} />
                </h2>
                <span className="text-meta text-muted tabular-nums">{rows.length}</span>
              </div>
              <div
                className="rounded-card border border-default bg-surface"
                onDragOver={(e) => drag && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  if (drag) void move([drag], stage, over && over !== drag ? over : 'end')
                  setDrag(undefined)
                  setOver(undefined)
                }}
              >
                {rows.map((c) => (
                  <div
                    key={c.ref}
                    draggable={edit && !past && !filter}
                    onDragStart={(e) => (e.dataTransfer.setData('text/plain', c.ref), setDrag(c.ref))}
                    onDragEnd={() => (setDrag(undefined), setOver(undefined))}
                    onDragOver={() => drag && setOver(c.ref)}
                    className={`${drag && over === c.ref && drag !== c.ref ? 'border-t-2 border-accent' : ''} ${drag === c.ref ? 'opacity-50' : ''}`}
                  >
                    <ChangeRow
                      change={c}
                      stage={false}
                      lead={
                        edit &&
                        !past && (
                          <input
                            type="checkbox"
                            className="size-4 shrink-0 accent-(--ot-accent)"
                            aria-label={t('Choose {ref}', { ref: c.ref })}
                            checked={picked.includes(c.ref)}
                            onChange={() =>
                              setPicked(picked.includes(c.ref) ? picked.filter((r) => r !== c.ref) : [...picked, c.ref])
                            }
                          />
                        )
                      }
                    >
                      {(stage === 'next' || stage === 'backlog') && blocked.has(c.ref) && !c.waits.length && (
                        <span
                          className="text-hint text-warning"
                          data-tip={t('Waits for {refs}', { refs: blocked.get(c.ref)!.join(', ') })}
                        >
                          <Icon name="clock" size="xs" label={t('Waits')} />
                        </span>
                      )}
                      {edit && stage === 'proposed' && (
                        <Button size="sm" onClick={() => move([c.ref], 'next')}>
                          {t('Accept')}
                        </Button>
                      )}
                      {edit && !past && (
                        <Menu
                          label={t('More for {ref}', { ref: c.ref })}
                          items={[
                            { name: t('Hand to an agent'), icon: 'bot', do: () => setHanding([c.ref]) },
                            { name: t('To the top'), icon: 'arrow-up', do: () => void move([c.ref], stage, 'start') },
                            {
                              name: t('To the bottom'),
                              icon: 'arrow-down',
                              do: () => void move([c.ref], stage, 'end'),
                            },
                            ...(['next', 'backlog', 'dropped'] as Stage[])
                              .filter((s) => s !== stage)
                              .map((s) => ({
                                name: t(STAGE[s].name),
                                icon: STAGE[s].icon,
                                do: () => void move([c.ref], s),
                              })),
                          ]}
                        >
                          <Icon name="ellipsis" />
                        </Menu>
                      )}
                    </ChangeRow>
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
      {handing && <HandOff refs={handing} onClose={() => setHanding(undefined)} />}
      {adding && (
        <ChangeEditor onClose={() => setAdding(false)} onSaved={(ref) => go(`/${project.slug}/changes/${ref}`)} />
      )}
    </Page>
  )
}
