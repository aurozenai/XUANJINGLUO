import { useEffect, useId, useRef, useState } from 'react'
import type { Dispatch, FormEvent } from 'react'
import { AlertTriangle, Crosshair, Timer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { bodyLabels, sides } from '../atlas/data'
import type { Acupoint } from '../atlas/data'
import { fromNeedleFields, NeedleFields, toNeedleFields } from '../plans/needle-fields'
import {
  formatCountdown, manipulations, methods, parseMinutes, pointWarnings, remainingSeconds,
} from './simulation'
import type {
  Manipulation, NeedleDefaults, NeedleTarget, SimulationAction, SimulationState,
} from './simulation'

function useClock(state: SimulationState) {
  const [now, setNow] = useState(Date.now)
  const latest = state.needles.reduce((deadline, needle) => needle.withdrawnAt === null
    ? Math.max(deadline, needle.deadline ?? 0) : deadline, state.globalDeadline ?? 0)
  useEffect(() => {
    if (!latest) return
    const tick = () => {
      const time = Date.now()
      setNow(time)
      if (time >= latest) window.clearInterval(id)
    }
    const id = window.setInterval(tick, 250)
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [latest])
  return now
}

function timerText(deadline: number | null, now: number) {
  if (deadline === null) return '未计时'
  const seconds = remainingSeconds(deadline, now)
  return seconds ? formatCountdown(seconds) : '已到时'
}

export function SimulationSummary({ state, onOpen }: { state: SimulationState; onOpen: () => void }) {
  const now = useClock(state)
  const active = state.needles.filter(({ withdrawnAt }) => withdrawnAt === null)
  const elapsed = active.filter(({ deadline }) => deadline !== null && deadline <= now)
  const globalElapsed = state.globalDeadline !== null && state.globalDeadline <= now
  const reminders = [globalElapsed && '全局留针已到时', ...elapsed.map((needle) =>
    `${needle.name} · ${bodyLabels[needle.body]} · ${sides[needle.side]}留针已到时`)].filter(Boolean)
  return <div className="simulation-summary" hidden={!active.length && !reminders.length && state.globalDeadline === null}>
    <div className="simulation-summary-row">
      <Button className="simulation-count" onClick={onOpen}><Timer size={15} aria-hidden="true" />模拟留针 {active.length} 枚</Button>
      {state.globalDeadline !== null && !globalElapsed && <span className="simulation-global" role="timer">全局 {timerText(state.globalDeadline, now)}</span>}
    </div>
    <span className="timer-reminders" role="status">{reminders.join('。')}</span>
  </div>
}

export function SingleNeedleForm({ point, target, ready, lockedReason, defaults, state, dispatch, onPlace }: {
  point: Acupoint
  target: NeedleTarget | null
  ready: boolean
  lockedReason: string
  defaults: NeedleDefaults
  state: SimulationState
  dispatch: Dispatch<SimulationAction>
  onPlace: (target: NeedleTarget) => void
}) {
  const needleId = useId()
  const needleSequence = useRef(0)
  const [fields, setFields] = useState(() => toNeedleFields(defaults.needle, defaults.retentionMs))
  const { needle, retentionMs, validDuration } = fromNeedleFields(fields)
  const beyondLength = Number(fields.depth) > fields.lengthMm
  const warnings = pointWarnings(point)
  const occupied = target && state.needles.some((item) =>
    item.body === target.body && item.pointId === target.pointId && item.side === target.side)
  const canPlace = ready && target && !lockedReason && !occupied && needle && validDuration

  function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canPlace) return
    dispatch({
      type: 'place', id: `manual:${needleId}:${++needleSequence.current}`, time: Date.now(),
      durationMs: retentionMs ?? null, input: { ...target, ...needle },
    })
    onPlace(target)
  }

  return <form className="simulation-settings single-needle-form" aria-label="单穴下针" onSubmit={place}>
    <div className="single-needle-actions">
      <Button className="simulation-primary" type="submit" disabled={!canPlace}>模拟进针</Button>
      {needle && <span className="simulation-help">{needle.diameterMm.toFixed(2)} × {needle.lengthMm} mm · 进深 {needle.depthMm} mm</span>}
    </div>
    <details className="single-needle-fields entry-options">
      <summary>本针参数</summary>
      <NeedleFields value={fields} onChange={setFields} />
    </details>
    {(warnings.length > 0 || beyondLength) && <div className="caution" aria-live="polite">
      <AlertTriangle size={15} aria-hidden="true" />
      <div><strong>模拟提示</strong><ul>
        {beyondLength && <li>模拟深度超过当前针长。</li>}
        {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
      </ul></div>
    </div>}
    {lockedReason && <p className="simulation-help">{lockedReason}</p>}
    {ready && !target && <p className="simulation-help">缺少此穴的皮面方向数据。可运行 npm run data:build 后刷新。</p>}
    {occupied && <p className="simulation-help">当前体侧已有模拟针。</p>}
  </form>
}

export function NeedleManagement({ state, dispatch, onLocate }: {
  state: SimulationState
  dispatch: Dispatch<SimulationAction>
  onLocate: (target: NeedleTarget) => void
}) {
  const [globalMinutes, setGlobalMinutes] = useState('')
  const now = useClock(state)
  const globalDurationMs = parseMinutes(globalMinutes)
  const hasActive = state.needles.some(({ withdrawnAt }) => withdrawnAt === null)

  return (
    <div className="simulation-panel">
      <section className="simulation-section" aria-label="全局留针计时">
        <div className="simulation-section-title">
          <h3><Timer size={15} aria-hidden="true" />全局计时</h3>
          <strong className="simulation-time" data-due={state.globalDeadline !== null && state.globalDeadline <= now}>
            {timerText(state.globalDeadline, now)}
          </strong>
        </div>
        <form className="global-timer-form" onSubmit={(event) => {
          event.preventDefault()
          if (globalDurationMs !== null && Number.isFinite(globalDurationMs)) {
            dispatch({ type: 'global', deadline: Date.now() + globalDurationMs })
          }
        }}>
          <input type="number" min="0" step="any" aria-label="全局留针（分钟）" placeholder="分钟"
            value={globalMinutes} onChange={(e) => setGlobalMinutes(e.target.value)} />
          <Button type="submit" disabled={!globalDurationMs}>{state.globalDeadline === null ? '开始' : '重计'}</Button>
          {state.globalDeadline !== null && <Button onClick={() => dispatch({ type: 'global', deadline: null })}>停止</Button>}
        </form>
      </section>

      <section id="simulation-needle-list" className="simulation-section" aria-label="模拟针列表">
        <div className="simulation-section-title">
          <h3>模拟针</h3>
          <Button disabled={!hasActive} onClick={() => dispatch({ type: 'withdraw', time: Date.now() })}>全部起针</Button>
        </div>
        {state.needles.length === 0 && <p className="simulation-help">暂无留针</p>}
        <ul className="simulation-needles">
          {state.needles.map((needle) => {
            const removing = needle.withdrawnAt !== null
            const label = `${needle.name} · ${bodyLabels[needle.body]} · ${sides[needle.side]}`
            return <li key={needle.id} aria-label={label}>
              <div className="simulation-needle-title">
                <strong>{needle.name}</strong>
                <span className="simulation-time" data-due={!removing && needle.deadline !== null && needle.deadline <= now}>
                  {removing ? '起针中' : timerText(needle.deadline, now)}
                </span>
              </div>
              <p>{bodyLabels[needle.body]} · {sides[needle.side]} · {methods[needle.method].name} · {needle.depthMm} mm</p>
              <div className="simulation-needle-actions">
                <select aria-label={`施行手法 · ${label}`} value="" disabled={removing} onChange={(event) => dispatch({
                  type: 'manipulate', id: needle.id, motion: event.target.value as Manipulation, time: Date.now(),
                })}>
                  <option value="" disabled>{needle.motion ? manipulations[needle.motion.type] : '施行手法'}</option>
                  {Object.entries(manipulations).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
                <Button disabled={removing} onClick={() => onLocate(needle)} aria-label={`定位模拟针 · ${label}`}><Crosshair size={15} aria-hidden="true" /></Button>
                <Button disabled={removing} onClick={() => dispatch({ type: 'withdraw', id: needle.id, time: Date.now() })}>起针</Button>
              </div>
            </li>
          })}
        </ul>
      </section>
    </div>
  )
}
