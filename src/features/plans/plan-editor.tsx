import { useId, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { manipulations } from '../simulation/simulation'
import type { Manipulation } from '../simulation/simulation'
import { NeedleFields, fromNeedleFields, toNeedleFields } from './needle-fields'
import { duplicateRows, readEntry, reviewLabels, sideModes, validEntry } from './plan-data'
import type { DraftEntry, PlanCatalog, PlanDraft, PlanEntry, ReviewIssue, SideMode } from './plan-data'

function EntryOptions({ entry, onChange }: { entry: PlanEntry; onChange: (entry: PlanEntry) => void }) {
  const [value, setValue] = useState(() => toNeedleFields(entry.needle, entry.retentionMs))
  const [motion, setMotion] = useState<Manipulation | ''>(entry.manipulation ?? '')
  const parsed = fromNeedleFields(value)
  return <details className="entry-options">
    <summary>针具与手法{entry.needle || entry.retentionMs || entry.manipulation ? ' · 已配置' : ''}</summary>
    <NeedleFields value={value} onChange={setValue} />
    <label>手法<select value={motion} onChange={(e) => setMotion(e.target.value as Manipulation | '')}>
      <option value="">无</option>
      {Object.entries(manipulations).map(([method, name]) => <option key={method} value={method}>{name}</option>)}
    </select></label>
    <Button disabled={Boolean(value.depth && !parsed.needle) || !parsed.validDuration} onClick={() => {
      onChange({ ...entry, needle: parsed.needle, retentionMs: parsed.retentionMs, manipulation: motion || undefined })
    }}>应用条目参数</Button>
  </details>
}

export function PlanEditor({ draft, index, catalog, onChange, onRemove }: {
  draft: PlanDraft
  index: number
  catalog: PlanCatalog
  onChange: (draft: PlanDraft) => void
  onRemove?: () => void
}) {
  const listId = useId()
  const [input, setInput] = useState('')
  const [replacements, setReplacements] = useState<Record<number, string>>({})
  const duplicates = duplicateRows(draft.rows, catalog)
  const pending = draft.rows.filter((row, i) => !row.confirmed && (row.issues.length > 0 || duplicates.has(i))).length

  function replace(index: number, row: DraftEntry) {
    onChange({ ...draft, rows: draft.rows.map((item, i) => i === index ? row : item) })
  }

  function move(index: number, delta: number) {
    const next = draft.rows.slice()
    const target = next.splice(index, 1)[0]
    next.splice(index + delta, 0, target)
    setReplacements({})
    onChange({ ...draft, rows: next })
  }

  return <section className="plan-editor" aria-label={`方案 ${index + 1} 复核`}>
    <div className="plan-section-heading">
      <h3>{draft.name || '未命名方案'}</h3>
      <span className="plan-note">{pending ? `${pending} 项待复核` : `${draft.rows.length} 项`}</span>
      {onRemove && <Button onClick={onRemove}>移除此方案</Button>}
    </div>
    <div className="plan-fields">
      <label>方案名称<input value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} /></label>
      <label>功效标签<input value={draft.tags.join('、')} onChange={(e) =>
        onChange({ ...draft, tags: e.target.value.split(/[、,，]/) })} placeholder="用顿号分隔" /></label>
    </div>
    <datalist id={listId}>
      {Array.from(catalog.points.values(), ({ id, name }) => <option key={id} value={id}>{name}</option>)}
      {Array.from(catalog.sets.values(), ({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </datalist>
    <ol className="plan-entries">
      {draft.rows.map((row, i) => {
        const entry = row.entry
        const issues: ReviewIssue[] = [...row.issues, ...(duplicates.has(i) ? ['duplicate'] as const : [])]
        const needsReview = !row.confirmed && issues.length > 0
        return <li key={i} className={needsReview ? 'plan-row needs-review' : 'plan-row'}>
          <div className="plan-entry-top">
            <span><strong>{entry ? catalog.name(entry.ref) : row.raw}</strong>{entry && <small>{entry.ref}</small>}</span>
            {entry && <select value={entry.sideMode} aria-label={`侧别 · ${i + 1}`} onChange={(e) =>
              replace(i, { ...row, entry: { ...entry, sideMode: e.target.value as SideMode }, confirmed: false })}>
              {Object.entries(sideModes).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>}
            <Button className="reorder-entry" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`上移第 ${i + 1} 项`}><ArrowUp size={14} aria-hidden="true" /></Button>
            <Button className="reorder-entry" disabled={i === draft.rows.length - 1} onClick={() => move(i, 1)} aria-label={`下移第 ${i + 1} 项`}><ArrowDown size={14} aria-hidden="true" /></Button>
            <Button onClick={() => {
              onChange({ ...draft, rows: draft.rows.filter((_, rowIndex) => rowIndex !== i) })
              setReplacements({})
            }} aria-label={`移除条目 · ${row.raw}`}>移除</Button>
          </div>
          {entry && catalog.sets.has(entry.ref) && <p className="plan-note">
            {catalog.sets.get(entry.ref)?.entries.map(({ pointId, side }) =>
              `${side === 'L' ? '左' : side === 'R' ? '右' : ''}${catalog.name(pointId)}`).join('、')}
          </p>}
          {issues.length > 0 && <p className="review-note">{needsReview ? issues.map((issue) => reviewLabels[issue]).join(' · ') : '已确认'}
            {row.raw !== entry?.ref && row.raw !== (entry && catalog.name(entry.ref)) && ` · 原文 ${row.raw}`}
          </p>}
          {needsReview && !entry && <div className="plan-row-actions">
            {row.candidates.map((id) => <Button key={id} onClick={() =>
              replace(i, { ...row, entry: { ref: id, sideMode: 'auto' }, confirmed: false })}>{catalog.name(id)} {id}</Button>)}
            <input list={listId} aria-label={`替换条目 · ${row.raw}`} placeholder="输入穴名或编号" value={replacements[i] ?? ''}
              onChange={(e) => setReplacements({ ...replacements, [i]: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
            <Button disabled={catalog.matches(replacements[i] ?? '').length !== 1} onClick={() => {
              const [ref] = catalog.matches(replacements[i] ?? '')
              replace(i, { ...row, entry: { ref, sideMode: 'auto' }, confirmed: false })
            }}>替换</Button>
          </div>}
          {needsReview && entry && <Button className="review-confirm" disabled={!validEntry(entry, catalog)}
            onClick={() => replace(i, { ...row, confirmed: true })}>确认保留</Button>}
          {entry && !validEntry(entry, catalog) && <p className="review-note">请调整条目侧别或参数。</p>}
          {entry && <EntryOptions key={JSON.stringify([entry.ref, entry.needle, entry.retentionMs, entry.manipulation])} entry={entry} onChange={(value) => replace(i, { ...row, entry: value })} />}
        </li>
      })}
    </ol>
    <form className="plan-row-actions" onSubmit={(event) => {
      event.preventDefault()
      if (!input.trim()) return
      onChange({ ...draft, rows: [...draft.rows, readEntry(input, catalog)] })
      setInput('')
    }}>
      <input aria-label="添加穴位或组合穴" list={listId} value={input} onChange={(e) => setInput(e.target.value)} placeholder="穴名、编号或组合穴" />
      <Button type="submit" disabled={!input.trim()}>添加条目</Button>
    </form>
  </section>
}
