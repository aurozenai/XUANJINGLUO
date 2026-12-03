import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ClipboardList, Download } from 'lucide-react'
import { AppDialog } from '@/components/ui/app-dialog'
import { Button } from '@/components/ui/button'
import { sides } from '../atlas/data'
import { useSettings } from '../atlas/settings'
import type { PlanRun } from '../plans/plan-run'
import { downloadLocalFile, planDb } from '../plans/plan-storage'
import { patientLabels, periodLabels } from '../plans/side-rule'
import { clearLocalData, exportLocalBackup, saveTreatment } from './records-storage'
import { displayRetention, filterTreatments, isRecordableRun, localDateTime, measuredRetention, usedPoints } from './treatment-data'
import type { NeedleWithdrawal, TreatmentRecord, UsedPoint } from './treatment-data'

const dateLabel = (epoch: number) => new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(epoch)

function TakenPoints({ points }: { points: UsedPoint[] }) {
  return <ul className="treatment-points" aria-label="实际取穴">{points.map(({ pointId, name, side, retentionMs }, index) =>
    <li key={`${pointId}-${side}-${index}`}><span>{name} · {sides[side]}</span>
      <span>{retentionMs === null ? '起针时间未记录' : displayRetention(retentionMs)}</span></li>)}</ul>
}

function TreatmentForm({ run, existing, withdrawals, generation, onSaved }: {
  run: PlanRun
  existing: TreatmentRecord | undefined
  withdrawals: NeedleWithdrawal[]
  generation: number
  onSaved: () => void
}) {
  const [patient, setPatient] = useState(existing?.patient ?? '')
  const [occurredAt, setOccurredAt] = useState(localDateTime(existing?.occurredAt ?? run.startedAt))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [seconds, setSeconds] = useState<string | null>(existing?.retentionSource === 'entered' ? String(existing.retentionMs / 1000) : null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const points = usedPoints(run, withdrawals)
  const measured = measuredRetention(points)
  const shownSeconds = seconds ?? (measured === null ? '' : String(measured / 1000))
  const canSave = patient.trim() && occurredAt && shownSeconds !== '' && Number(shownSeconds) >= 0 && Number.isSafeInteger(Math.round(Number(shownSeconds) * 1000))

  return <form className="record-form" onSubmit={async (event) => {
    event.preventDefault()
    if (!canSave || busy) return
    setError('')
    setBusy(true)
    try {
      await saveTreatment(run.id, {
        patient, occurredAt: new Date(occurredAt).getTime(), notes,
        retentionMs: seconds === null ? null : Math.round(Number(seconds) * 1000),
      }, generation)
      onSaved()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }}>
    <div className="plan-section-heading"><h3>{run.plan.name}</h3><span>{patientLabels[run.sex]} · {periodLabels[run.period]}</span></div>
    <div className="plan-fields">
      <label>患者代号或姓名<input value={patient} onChange={(e) => setPatient(e.target.value)} required autoComplete="off" /></label>
      <label>治疗日期和时间<input type="datetime-local" step="1" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} required /></label>
      <label>留针时长（秒）<input type="number" min="0" step="any" value={shownSeconds} onChange={(e) => setSeconds(e.target.value)} required /></label>
    </div>
    <p className="plan-note">{measured === null ? '部分穴位缺少起针时间时，请填写整体留针时长。' : '默认取本次模拟各针中最长的实测时长。'}</p>
    {seconds !== null && measured !== null && <Button onClick={() => setSeconds(null)}>使用实测时长</Button>}
    <TakenPoints points={points} />
    <label>备注<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
    {error && <p className="plan-error" role="alert">{error}</p>}
    <Button className="plan-primary" type="submit" disabled={!canSave || busy}>保存治疗记录</Button>
  </form>
}

export function TreatmentLibrary({ initialRunId, generation, onClose }: {
  initialRunId: string | null
  generation: number
  onClose: () => void
}) {
  const [runId, setRunId] = useState(initialRunId)
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const data = useLiveQuery(async () => {
    try {
      const [records, runs] = await Promise.all([
        planDb.treatments.orderBy('occurredAt').reverse().toArray(), planDb.runs.orderBy('startedAt').reverse().toArray(),
      ])
      return { records, runs: runs.filter(isRecordableRun), error: '' }
    } catch {
      return { records: [], runs: [], error: '无法读取记录，请检查浏览器的站点存储权限。' }
    }
  }, [generation])
  const history = useLiveQuery(async () => {
    if (!runId) return { runId, items: [], error: '' }
    try {
      return { runId, items: await planDb.withdrawals.where('runId').equals(runId).toArray(), error: '' }
    } catch {
      return { runId, items: [], error: '无法读取起针时间。' }
    }
  }, [runId, generation])
  const records = data?.records ?? []
  const runs = data?.runs ?? []
  const active = runs.find(({ id }) => id === runId)
  const filtered = filterTreatments(records, query, from, through)
  const recordedIds = new Set(records.map(({ runId }) => runId))
  const pending = runs.filter(({ id }) => !recordedIds.has(id))
  const previousGeneration = useRef(generation)
  useEffect(() => {
    if (generation === previousGeneration.current) return
    previousGeneration.current = generation
    setRunId(null)
    setQuery('')
    setFrom('')
    setThrough('')
    setConfirmClear(false)
  }, [generation])

  function open(run: string | null) {
    setRunId(run)
    setError('')
    setNotice('')
    setConfirmClear(false)
  }

  async function exportBackup() {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const { dark, sideRule } = useSettings.getState()
      const backup = await exportLocalBackup({ dark, sideRule })
      downloadLocalFile(`玄经络本地备份-${localDateTime(backup.exportedAt).slice(0, 10)}`, JSON.stringify(backup, null, 2), 'json')
      setNotice('备份已生成。')
    } catch {
      setError('导出备份失败。')
    } finally { setBusy(false) }
  }

  async function clear() {
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await clearLocalData()
      setConfirmClear(false)
      setNotice('全部本地数据已清空。')
    } catch {
      setError('清空本地数据失败。')
    } finally { setBusy(false) }
  }

  return <AppDialog title={runId ? '保存治疗记录' : '治疗记录'} icon={<ClipboardList size={19} aria-hidden="true" />}
    closeLabel="关闭治疗记录" onClose={onClose}
    actions={runId && <Button onClick={() => open(null)}>返回治疗记录</Button>}>
    {notice && <p className="plan-feedback" role="status">{notice}</p>}
    {(error || data?.error || history?.error) && <p className="plan-error" role="alert">{error || data?.error || history?.error}</p>}
    {runId ? <>
      {active && history?.runId === runId && <TreatmentForm key={runId} run={active} withdrawals={history.items}
        existing={records.find((record) => record.runId === runId)} generation={generation}
        onSaved={() => { open(null); setNotice('治疗记录已保存。') }} />}
      {data && !active && <p className="plan-note">此执行当前无法生成记录。</p>}
    </> : <>
      <div className="record-filters">
        <label>查询患者<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="代号或姓名" /></label>
        <label>起始日期<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>截止日期<input type="date" value={through} onChange={(e) => setThrough(e.target.value)} /></label>
      </div>
      {from && through && from > through && <p className="plan-error" role="status">起始日期晚于截止日期。</p>}
      <p className="plan-note" role="status">{data ? `显示 ${filtered.length} 条治疗记录` : '正在读取治疗记录…'}</p>
      <div className="record-list">
        {filtered.map((record) => <details key={record.id} className="record-card">
          <summary><strong>{record.patient}</strong> · {record.plan.name} <time dateTime={new Date(record.occurredAt).toISOString()}>{dateLabel(record.occurredAt)}</time></summary>
          <p>{patientLabels[record.sex]} · 留针 {displayRetention(record.retentionMs)} · {record.retentionSource === 'entered' ? '手动填写' : '计时生成'}</p>
          <TakenPoints points={record.points} />
          {record.notes && <p className="treatment-notes">{record.notes}</p>}
          <Button onClick={() => open(record.runId)}>编辑记录</Button>
        </details>)}
      </div>
      {pending.length > 0 && <section className="record-section" aria-label="可生成治疗记录的执行">
        <h3>待登记的执行</h3>
        <ul>{pending.map((run) => <li key={run.id}>
          <span>{run.plan.name} · {patientLabels[run.sex]} · {dateLabel(run.startedAt)}</span>
          <Button onClick={() => open(run.id)}>生成治疗记录</Button>
        </li>)}</ul>
      </section>}
      <section className="record-section" aria-label="备份与清空">
        <h3>备份与清空</h3>
        <p className="plan-note">记录保存在当前浏览器。备份为明文 JSON，可能包含患者姓名。</p>
        <div className="plan-row-actions">
          <Button disabled={busy} onClick={() => void exportBackup()}><Download size={15} aria-hidden="true" />导出本地备份</Button>
          <Button disabled={busy} onClick={() => { setConfirmClear(true); setNotice('') }}>清空全部本地数据</Button>
        </div>
        {confirmClear && <div className="record-clear">
          <p>这会删除治疗记录、执行快照、针具计时和本地方案，并恢复默认设置。</p>
          <div className="plan-row-actions">
            <Button className="plan-primary" disabled={busy} onClick={() => void clear()}>确认清空</Button>
            <Button disabled={busy} onClick={() => setConfirmClear(false)}>取消</Button>
          </div>
        </div>}
      </section>
    </>}
  </AppDialog>
}
