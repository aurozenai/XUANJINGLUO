import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { FileText, Plus } from 'lucide-react'
import { AppDialog } from '@/components/ui/app-dialog'
import { Button } from '@/components/ui/button'
import { useSettings } from '../atlas/settings'
import { dataGeneration } from '../records/records-storage'
import { NeedleFields, fromNeedleFields, toNeedleFields } from './needle-fields'
import { PlanEditor } from './plan-editor'
import { canSaveDraft, draftFromPlan, examplePlans, importPlanJson, parsePlanText, planText, validEntry } from './plan-data'
import type { Plan, PlanCatalog, PlanDraft } from './plan-data'
import type { RunSetup } from './plan-run'
import { downloadLocalFile, localId, planDb } from './plan-storage'
import { patientLabels, periodAt, periodLabels, resolvePlan } from './side-rule'
import type { PatientSex, Period, SideRule } from './side-rule'
import { SideRuleSettings } from './side-rule-settings'

type Mode = 'library' | 'import' | 'review' | 'rules' | 'prepare'

function PrepareRun({ plan, catalog, rule, onStart }: {
  plan: Plan; catalog: PlanCatalog; rule: SideRule; onStart: (setup: RunSetup) => void
}) {
  const [sex, setSex] = useState<PatientSex | ''>('')
  const [period, setPeriod] = useState(() => periodAt(new Date(), rule.cutoff))
  const [fields, setFields] = useState(toNeedleFields)
  const [error, setError] = useState('')
  const { needle, retentionMs, validDuration } = fromNeedleFields(fields)
  const needsNeedle = plan.entries.some((entry) => !entry.needle)
  const valid = plan.entries.length > 0 && plan.entries.every((entry) => validEntry(entry, catalog))
  const steps = sex && valid && resolvePlan(plan, catalog, rule, sex, period)
  return <form className="prepare-plan" onSubmit={(event) => {
    event.preventDefault()
    if (!valid) return
    if (!sex || (needsNeedle && !needle) || !validDuration || (fields.depth && !needle)) {
      setError('请选择患者性别，并填入有效的模拟针具参数。')
      return
    }
    onStart({ sex, period, needle, retentionMs })
  }}>
    <h3>{plan.name}</h3>
    {!valid && <p className="plan-error" role="alert">方案中有当前穴位库无法使用的条目。请先编辑方案。</p>}
    <div className="plan-fields">
      <label>患者性别<select value={sex} onChange={(e) => setSex(e.target.value as PatientSex | '')}>
        <option value="">请选择</option>
        {Object.entries(patientLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>执行时段<select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
        {Object.entries(periodLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    {steps && <p className="plan-note">按当前侧别规则展开为 {steps.length} 步。</p>}
    <fieldset>
      <legend>本次默认模拟参数</legend>
      <NeedleFields value={fields} onChange={setFields} />
    </fieldset>
    {error && <p className="plan-error" role="alert">{error}</p>}
    <Button type="submit" className="plan-primary" disabled={!valid}>进入执行</Button>
  </form>
}

export function PlanLibrary({ catalog, generation, onClose, onRun }: {
  catalog: PlanCatalog
  generation: number
  onClose: () => void
  onRun: (plan: Plan, setup: RunSetup, rule: SideRule) => void
}) {
  const rule = useSettings((state) => state.sideRule)
  const setRule = useSettings((state) => state.setSideRule)
  const [mode, setMode] = useState<Mode>('library')
  const [format, setFormat] = useState<'text' | 'json'>('text')
  const [source, setSource] = useState('')
  const [drafts, setDrafts] = useState<PlanDraft[]>([])
  const [editing, setEditing] = useState<Plan>()
  const [preparing, setPreparing] = useState<Plan>()
  const [deleting, setDeleting] = useState<string>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const examples = useMemo(() => parsePlanText(examplePlans, catalog), [catalog])
  const results = useLiveQuery(async () => {
    try {
      return { plans: await planDb.plans.orderBy('updatedAt').reverse().toArray(), error: '' }
    } catch {
      return { plans: [], error: '本地方案库无法打开。请检查浏览器的站点存储权限。' }
    }
  }, [])
  const plans = results?.plans ?? []
  const valid = drafts.length > 0 && drafts.every((draft) => canSaveDraft(draft, catalog))

  function show(next: Mode) {
    setMessage('')
    setError('')
    setDeleting(undefined)
    setMode(next)
  }

  function review(next: PlanDraft[], existing?: Plan) {
    setEditing(existing)
    setDrafts(next)
    show('review')
  }

  function readImport(input: string, kind: typeof format) {
    try {
      const clean = input.replace(/^\uFEFF/, '')
      const next = kind === 'json' ? importPlanJson(clean, catalog) : parsePlanText(clean, catalog)
      if (!next.length) { setError('请粘贴或选择一份方案文件。'); return }
      review(next)
    } catch (problem) {
      setError(problem instanceof SyntaxError ? 'JSON 无法解析，请检查文件内容。' : (problem as Error).message)
    }
  }

  async function perform(operation: () => Promise<unknown>, notice: string) {
    setBusy(true)
    setError('')
    try {
      await planDb.transaction('rw', planDb.plans, planDb.appMeta, async () => {
        if (await dataGeneration() !== generation) throw new Error('本地数据已清空，请重新打开方案库。')
        await operation()
      })
      show('library')
      setMessage(notice)
    } catch (problem) {
      setError(problem instanceof Error ? `方案库操作失败。 ${problem.message}` : '方案库操作失败。')
    } finally {
      setBusy(false)
    }
  }

  function saveDrafts() {
    if (!valid || busy) return
    void perform(async () => {
      const now = Date.now()
      const records = drafts.map((draft): Plan => ({
        id: editing?.id ?? localId(), schemaVersion: 1, name: draft.name.trim(),
        tags: [...new Set(draft.tags.map((tag) => tag.trim()).filter(Boolean))],
        entries: draft.rows.flatMap(({ entry }) => entry ? [entry] : []),
        sourceText: draft.sourceText, createdAt: editing?.createdAt ?? now, updatedAt: now,
      }))
      if (editing) {
        const updated = await planDb.plans.update(editing.id, (record) => {
          if (record.updatedAt !== editing.updatedAt) throw new Error('方案已在其他页面修改，请重新打开。')
          Object.assign(record, records[0])
        })
        if (updated === 0) throw new Error('方案已在其他页面删除。')
      } else {
        await planDb.plans.bulkAdd(records)
      }
    }, editing ? '已保存修改。' : `已保存 ${drafts.length} 份方案。`)
  }

  function exportPlans(selected: Plan[], type: 'json' | 'txt') {
    const content = type === 'json' ? JSON.stringify({ plans: selected }, null, 2) : planText(selected, catalog)
    downloadLocalFile(selected.length === 1 ? selected[0].name : '玄经络方案', content, type)
  }

  return <AppDialog title={{ library: '方案库', import: '导入方案', review: '编辑与复核', prepare: '准备执行', rules: '单侧规则设置' }[mode]}
    icon={<FileText size={19} aria-hidden="true" />} closeLabel="关闭方案库" onClose={onClose}
    actions={mode !== 'library' && <Button onClick={() => show('library')}>返回方案库</Button>}>
    {message && <p className="plan-feedback" role="status">{message}</p>}
    {(error || results?.error) && <p className="plan-error" role="alert">{error || results?.error}</p>}
    {mode === 'library' && <>
      <div className="plan-toolbar">
        <Button className="plan-primary" onClick={() => review([{ name: '', tags: [], rows: [], sourceText: '' }])}><Plus size={15} />新建方案</Button>
        <Button onClick={() => { setSource(''); setFormat('text'); show('import') }}>导入方案</Button>
        <Button onClick={() => show('rules')}>单侧规则设置</Button>
        {plans.length > 0 && <Button onClick={() => exportPlans(plans, 'json')}>导出全部 JSON</Button>}
      </div>
      <section className="plan-library-section" aria-label="本地方案">
        <div className="plan-section-heading"><h3>本地方案</h3><span>{plans.length} 份</span></div>
        {!results && <p className="plan-note" role="status">正在读取方案…</p>}
        {results && !plans.length && <p className="plan-note">暂无已保存方案。</p>}
        <div className="saved-plan-grid">
          {plans.map((plan) => <article className="saved-plan" key={plan.id} aria-label={plan.name}>
            <h4>{plan.name}</h4>
            <p className="plan-note">{plan.entries.length} 项{plan.tags.length > 0 && ` · ${plan.tags.join('、')}`}</p>
            <div className="plan-row-actions">
              <Button className="plan-primary" onClick={() => { setPreparing(plan); show('prepare') }}>准备执行</Button>
              <Button disabled={busy} onClick={() => review([draftFromPlan(plan, catalog)], plan)}>编辑</Button>
              <Button disabled={busy} onClick={() => void perform(() => {
                const time = Date.now()
                return planDb.plans.add({ ...plan, id: localId(), name: `${plan.name} 副本`, createdAt: time, updatedAt: time })
              }, '已复制方案。')}>复制</Button>
              <Button onClick={() => exportPlans([plan], 'json')}>JSON</Button>
              <Button onClick={() => exportPlans([plan], 'txt')}>纯文本</Button>
              <Button disabled={busy} onClick={() => setDeleting(plan.id)}>删除</Button>
            </div>
            {deleting === plan.id && <div className="plan-row-actions">
              <Button disabled={busy} onClick={() => void perform(() => planDb.plans.delete(plan.id), '已删除方案。')}>确认删除</Button>
              <Button onClick={() => setDeleting(undefined)}>取消</Button>
            </div>}
          </article>)}
        </div>
      </section>
      <section className="plan-library-section" aria-label="内置示例">
        <div className="plan-section-heading"><h3>内置示例</h3><Button onClick={() => review(examples)}>载入全部示例</Button></div>
        <div className="plan-row-actions">{examples.map((draft) =>
          <Button key={draft.name} onClick={() => review([draft])}>{draft.name}</Button>)}</div>
      </section>
    </>}
    {mode === 'import' && <div className="plan-import">
      <div className="plan-row-actions" role="group" aria-label="导入格式">
        <Button aria-pressed={format === 'text'} onClick={() => setFormat('text')}>纯文本</Button>
        <Button aria-pressed={format === 'json'} onClick={() => setFormat('json')}>JSON</Button>
        <label className="file-picker">选择文件<input type="file" accept={format === 'json' ? '.json,application/json' : '.txt,text/plain'}
          onChange={async (event) => {
            const file = event.target.files?.[0]
            if (!file) return
            try { const input = await file.text(); setSource(input); readImport(input, format) }
            catch { setError('无法读取该文件。') }
          }} /></label>
      </div>
      <label>方案内容<textarea value={source} rows={8} onChange={(e) => setSource(e.target.value)}
        placeholder={format === 'text' ? '1、方案名称\n穴位、穴位（单侧）' : '粘贴导出的 JSON'} /></label>
      <Button className="plan-primary" onClick={() => readImport(source, format)}>解析并复核</Button>
    </div>}
    {mode === 'review' && <>
      {drafts.map((draft, index) => <PlanEditor key={index} draft={draft} index={index} catalog={catalog}
        onChange={(next) => setDrafts(drafts.map((item, i) => i === index ? next : item))}
        onRemove={drafts.length > 1 ? () => setDrafts(drafts.filter((_, i) => i !== index)) : undefined} />)}
      <div className="plan-row-actions plan-save-bar">
        <Button className="plan-primary" disabled={!valid || busy} onClick={saveDrafts}>{editing ? '保存修改' : '保存到方案库'}</Button>
        {!valid && <span className="plan-note">请填写方案名称、保留至少一项，并完成复核。</span>}
      </div>
    </>}
    {mode === 'rules' && <SideRuleSettings rule={rule} catalog={catalog} onSave={(next) => {
      setRule(next); show('library'); setMessage('已保存单侧规则。')
    }} />}
    {mode === 'prepare' && preparing && <PrepareRun plan={preparing} catalog={catalog} rule={rule} onStart={(setup) => {
      try { onRun(preparing, setup, rule); onClose() }
      catch (problem) { setError((problem as Error).message) }
    }} />}
  </AppDialog>
}
