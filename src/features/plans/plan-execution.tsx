import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { AlertTriangle, Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { sides } from '../atlas/data'
import type { Side } from '../atlas/data'
import { insertionMs, manipulationMs, pointWarnings } from '../simulation/simulation'
import type { NeedleSpec, NeedleTarget } from '../simulation/simulation'
import type { PlanCatalog } from './plan-data'
import { moveCursor, updateRunStep } from './plan-run'
import type { PlanRun } from './plan-run'
import { overrideStep } from './side-rule'
import type { PatientSex, PlanStep } from './side-rule'

interface ExecutionProps {
  run: PlanRun
  setRun: Dispatch<SetStateAction<PlanRun | null>>
  catalog: PlanCatalog
  active: boolean
  startWithSingleStep: boolean
  getTarget: (pointId: string, side: Side, body: PatientSex) => NeedleTarget | null
  onFocus: (target: NeedleTarget, scroll?: boolean) => void
  onPlace: (id: string, target: NeedleTarget, needle: NeedleSpec, step: PlanStep, durationMs: number | null, time: number) => string
  onExit: () => void
  onRecord: () => void
}

const statusLabels = { pending: '待执行', placed: '已进针', skipped: '已跳过' } as const
const previewMs = 850

export function PlanExecution({ run, setRun, catalog, active, startWithSingleStep, getTarget, onFocus, onPlace, onExit, onRecord }: ExecutionProps) {
  const [error, setError] = useState('')
  const [singleStep, setSingleStep] = useState(startWithSingleStep)
  const placedCursor = useRef(-1)
  const current = run.steps[run.cursor]
  const target = useMemo(() => current ? getTarget(current.pointId, current.side, run.sex) : null,
    [current?.pointId, current?.side, run.sex, getTarget])
  const ended = run.status === 'done' || run.status === 'cancelled'
  const config = current?.entry.needle ?? run.needle
  const point = current && catalog.points.get(current.pointId)
  const warnings = point ? pointWarnings(point) : []
  const completed = run.steps.filter((step) => step.status !== 'pending').length
  const focus = useEffectEvent((aim: NeedleTarget) => onFocus(aim, false))

  useEffect(() => {
    if (active && target && current?.status === 'pending' && !ended) focus(target)
  }, [active, current?.status, run.cursor, target, ended])

  function edit(change: (latest: PlanRun) => PlanRun) {
    setRun((latest) => latest?.id === run.id ? change(latest) : latest)
  }

  function placeCurrent() {
    if (!current || current.status !== 'pending' || !config || !target || ended || placedCursor.current === run.cursor) return
    placedCursor.current = run.cursor
    const now = Date.now()
    const result = onPlace(`plan:${run.id}:${run.cursor}`, target, config, current, current.entry.retentionMs ?? run.retentionMs ?? null, now)
    if (result) {
      placedCursor.current = -1
      edit((latest) => ({ ...latest, status: 'paused' }))
      setError(result)
      return
    }
    setError('')
    const cursor = run.cursor
    edit((latest) => latest.cursor === cursor
      ? updateRunStep({ ...latest, status: singleStep ? 'paused' : latest.status },
        { ...current, status: 'placed', completedAt: now }) : latest)
    setSingleStep(false)
  }

  const placeFromTimer = useEffectEvent(placeCurrent)
  const advance = useEffectEvent((cursor: number) => edit((latest) =>
    latest.cursor === cursor && latest.status !== 'cancelled' ? moveCursor(latest, Date.now()) : latest))

  useEffect(() => {
    if (!active || !target || run.status !== 'playing' || current?.status !== 'pending') return
    const timer = window.setTimeout(() => placeFromTimer(), previewMs)
    return () => window.clearTimeout(timer)
  }, [active, run.status, run.cursor, current?.status, target])

  useEffect(() => {
    if (ended || current?.status !== 'placed' || current.completedAt === undefined) return
    const duration = insertionMs + (current.entry.manipulation ? manipulationMs : 140)
    const timer = window.setTimeout(() => advance(run.cursor), Math.max(0, current.completedAt + duration - Date.now()))
    return () => window.clearTimeout(timer)
  }, [current, ended, run.cursor])

  return <section className="plan-execution" aria-label="方案执行进度">
    <div className="plan-section-heading">
      <h3>{run.plan.name}</h3>
      <strong>{completed} / {run.steps.length}</strong>
    </div>
    <progress value={completed} max={run.steps.length} aria-label="方案进度" />
    {!ended && current && <>
      <div className="execution-current">
        <span>{current.status === 'placed' ? '正在模拟' : '当前穴位'}</span>
        <strong>{current.name} · {sides[current.side]}</strong>
        {config && <p className="plan-note">{config.diameterMm.toFixed(2)} × {config.lengthMm} mm · 进深 {config.depthMm} mm</p>}
        {current.changes.length > 0 && <p className="review-note">已记录临时改侧 · 原定{sides[current.originalSide]}</p>}
      </div>
      {current.status === 'pending' && <>
        <div className="plan-fields">
          {current.side !== 'M' && <label>临时侧别<select value={current.side} onChange={(event) => {
            const next = event.target.value as 'L' | 'R'
            const at = Date.now()
            if (placedCursor.current === run.cursor) return
            edit((latest) => latest.cursor === run.cursor
              ? updateRunStep(latest, overrideStep(latest.steps[latest.cursor], next, at)) : latest)
            setError('')
          }}><option value="L">{sides.L}</option><option value="R">{sides.R}</option></select></label>}
          <Button disabled={!target} onClick={() => { if (target) onFocus(target, true) }}><Crosshair size={15} />定位当前穴位</Button>
        </div>
        {warnings.length > 0 && <div className="caution"><AlertTriangle size={15} aria-hidden="true" /><div>
          <strong>模拟提示</strong><ul>{warnings.map((item, i) => <li key={i}>{item}</li>)}</ul>
        </div></div>}
        {error && <p className="plan-error" role="alert">{error}</p>}
      </>}
      <div className="plan-row-actions execution-actions">
        {run.status === 'playing' ? <Button onClick={() => {
          setSingleStep(false)
          edit((latest) => ({ ...latest, status: 'paused' }))
        }}>暂停播放</Button>
          : <Button className="plan-primary" onClick={() => {
            setError('')
            setSingleStep(false)
            edit((latest) => ({ ...latest, status: 'playing' }))
          }}>播放方案</Button>}
        <Button disabled={!target || current.status !== 'pending' || run.status === 'playing'} onClick={placeCurrent}>单步进针</Button>
        <Button disabled={current.status !== 'pending'} onClick={() => {
          if (placedCursor.current === run.cursor) return
          const now = Date.now()
          setError('')
          edit((latest) => latest.cursor === run.cursor && latest.steps[latest.cursor].status === 'pending'
            ? moveCursor(updateRunStep(latest, { ...latest.steps[latest.cursor], status: 'skipped', completedAt: now }), now) : latest)
        }}>跳过当前穴位</Button>
        <Button onClick={() => {
          const now = Date.now()
          edit((latest) => ({ ...latest, status: 'cancelled', finishedAt: now }))
        }}>结束执行</Button>
      </div>
      {!target && current.status === 'pending' && <div className="plan-row-actions">
        <p className="plan-note">等待对应模型和穴位坐标。</p>
      </div>}
    </>}
    {ended && <p className="plan-feedback" role="status">{run.status === 'done' ? '方案执行完成。' : '方案已结束。'}</p>}
    <ol className="execution-steps">
      {run.steps.map((step, index) => <li key={index} aria-current={!ended && index === run.cursor ? 'step' : undefined}>
        <span>{index + 1}. {step.name} · {sides[step.side]}
          {step.changes.length > 0 && <small>改自{sides[step.originalSide]}</small>}
        </span><span>{statusLabels[step.status]}</span>
      </li>)}
    </ol>
    {ended && <div className="plan-row-actions">
      <Button onClick={onExit}>查看留针与起针</Button>
      {run.steps.some((step) => step.status === 'placed') && <Button className="plan-primary" onClick={onRecord}>生成治疗记录</Button>}
    </div>}
  </section>
}
